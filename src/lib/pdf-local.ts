import { loadServerPdf } from "./pdf-parse";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { PDFPageProxy } from "pdfjs-dist";
import type { PaperBlock, ParsedPaper } from "./paper-structure";
import {
  readLayout,
  paragraphsForPages,
  figureLegend,
  tableLegend,
  type Paragraph,
  type ReadingPage,
} from "./reader-layout";

type Box = NonNullable<PaperBlock["bbox"]>;
type Region = { text: string; box: Box; height: number };
function region(p: Paragraph): Region {
  const box: Box = [1, 1, 0, 0];
  for (const r of p.parts) {
    box[0] = Math.min(box[0], r.x);
    box[1] = Math.min(box[1], r.y);
    box[2] = Math.max(box[2], r.x + r.width);
    box[3] = Math.max(box[3], r.y + r.height);
  }
  return { text: p.text, box, height: p.parts[0].height };
}

const section =
  /^(?:\d+(?:\.\d+)*[.、]?\s*)?(?:abstract|results|introduction|materials and methods|methods|discussion|references|background|conclusions?|acknowledgements|data availability|摘要|引言|前言|背景|目的|研究方法|方法|材料与方法|结果|讨论|结论|参考文献|致谢)[:：]?$/i;
function heading(r: Region, page: number, body: number) {
  if (section.test(r.text)) return 2;
  if (page === 1 && r.box[1] < 0.4 && r.height > body * 1.45 && r.text.length < 280) return 1;
  if (r.height > body * 1.12 && r.text.length < 110 && !/[。.!?]$/.test(r.text)) return 2;
}

// Scientific figures can be vector drawings, raster images, text or a mixture.
// Render the page once to keep axis labels and panels together in the crop.
async function renderPage(page: PDFPageProxy) {
  const { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(2.4, 4096 / Math.max(width, height), Math.sqrt(8000000 / (width * height)));
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D,
    viewport,
  }).promise;
  return canvas;
}

function figureArea(caption: Region, all: Region[], canvas: Canvas): Box | undefined {
  const [left, top, right] = caption.box;
  let x0 = 0,
    x1 = 1,
    y0 = 0.04;
  // Only split a page when there is evidence of an independent adjacent column.
  if (
    right <= 0.505 &&
    all.some(
      (r) =>
        r.box[0] >= 0.495 &&
        ((r.box[1] < top - 0.035 && r.text.length > 100) ||
          (Math.abs(r.box[1] - top) < 0.02 && figureLegend.test(r.text))),
    )
  )
    x1 = 0.5;
  if (
    left >= 0.495 &&
    all.some(
      (r) =>
        r.box[2] <= 0.505 &&
        ((r.box[1] < top - 0.035 && r.text.length > 100) ||
          (Math.abs(r.box[1] - top) < 0.02 && figureLegend.test(r.text))),
    )
  )
    x0 = 0.5;
  for (const r of all) {
    const [l, , h, b] = r.box;
    if (r === caption || b >= top || h <= x0 || l >= x1) continue;
    // Stop at preceding prose, another caption or a section break.
    if (
      figureLegend.test(r.text) ||
      tableLegend.test(r.text) ||
      section.test(r.text) ||
      (r.text.length > 90 && h - l > 0.18 && r.height >= caption.height * 0.9)
    )
      y0 = Math.max(y0, b + 0.003);
  }
  let y1 = top - 0.003;
  // In side-caption layouts the plate is left of the legend. Require a
  // multi-panel legend and a clear transition back to prose below the plate.
  if (left > 0.58 && top < 0.23 && caption.box[3] - top > 0.16 && /\([AB]\)/.test(caption.text)) {
    const below = all.filter((r) => r.box[0] < 0.28 && r.box[1] > top && r.text.length > 120).map((r) => r.box[1]);
    if (!below.length) return;
    x0 = 0;
    x1 = left - 0.006;
    y0 = Math.max(0, top - 0.014);
    y1 = Math.min(...below) - 0.006;
  }
  if (y1 - y0 < 0.09) return;
  // Reject empty whitespace, a single rule, or a few isolated lines of text.
  const w = Math.floor((x1 - x0) * canvas.width),
    h = Math.floor((y1 - y0) * canvas.height);
  if (w < 100 || h < 80) return;
  const pixels = canvas
    .getContext("2d")
    .getImageData(Math.floor(x0 * canvas.width), Math.floor(y0 * canvas.height), w, h).data;
  let ink = 0,
    rows = 0;
  for (let y = 0; y < h; y += 2) {
    let count = 0;
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (pixels[i + 3] > 50 && Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 225) count++;
    }
    ink += count;
    if (count > 3) rows++;
  }
  if (ink < w * h * 0.001 || rows < h * 0.055) return;
  return [x0, y0, x1, y1];
}

function crop(source: Canvas, [left, top, right, bottom]: Box) {
  const w = Math.ceil((right - left) * source.width),
    h = Math.ceil((bottom - top) * source.height);
  const target = createCanvas(w, h);
  target
    .getContext("2d")
    .drawImage(source, Math.floor(left * source.width), Math.floor(top * source.height), w, h, 0, 0, w, h);
  return target;
}

async function pageBlocks(page: PDFPageProxy, layout: ReadingPage, imagesDir: string) {
  const page_idx = layout.page - 1;
  const all = paragraphsForPages([layout]).map(region);
  const sizes = layout.lines
    .filter((l) => l.text.length >= 35)
    .map((l) => l.h)
    .sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length * 0.65)] || 0.012;
  const pictures = new Map<Region, PaperBlock>();
  const areas: Box[] = [];
  let failed = false;
  // Some PDFs place "Figure" and the number in independent runs.
  for (let i = 0; i < all.length - 1; i++) {
    const a = all[i],
      b = all[i + 1];
    if (
      !/^(fig(?:ure)?\.?|图)$/i.test(a.text) ||
      !/^\d+\s*[.:|：]/.test(b.text) ||
      Math.abs(a.box[1] - b.box[1]) > 0.015
    )
      continue;
    b.text = a.text + " " + b.text;
    b.box[0] = Math.min(a.box[0], b.box[0]);
    all.splice(i, 1);
  }
  // Journals often typeset the caption title and its panel list separately.
  for (let i = 0; i < all.length - 1; i++) {
    const a = all[i],
      b = all[i + 1];
    if (!figureLegend.test(a.text) || !/^(?:\([A-Z](?:[–-][A-Z]| and [A-Z])?\)|[aA][,.])\s+/i.test(b.text))
      continue;
    if (Math.abs(a.box[0] - b.box[0]) > 0.04 || Math.abs(a.box[3] - b.box[1]) > 0.025) continue;
    a.text += " " + b.text;
    a.box[2] = Math.max(a.box[2], b.box[2]);
    a.box[3] = Math.max(a.box[3], b.box[3]);
    all.splice(i + 1, 1);
    i--;
  }
  const captions = all.filter((r, i) => {
    if (r.text.length < 160 && /https?:\/\//i.test(r.text)) return false;
    if (!figureLegend.test(r.text) && !tableLegend.test(r.text)) return false;
    // A running reference such as "listed in Extended Data / Table 1. ..." can span lines.
    const prev = all[i - 1];
    return (
      !prev ||
      Math.abs(r.box[1] - prev.box[3]) > r.height ||
      !/(?:extended data|supplementary|shown in|listed in|see|见)$/i.test(prev.text)
    );
  });
  if (captions.length) {
    try {
      const canvas = await renderPage(page);
      let preview = false;
      // Bound work on pages with many repeated caption-like strings.
      for (const [index, r] of captions.entries()) {
        const box = figureLegend.test(r.text) && captions.length <= 12 ? figureArea(r, all, canvas) : undefined;
        const name = box ? "page-" + layout.page + "-fig-" + (index + 1) + ".png" : "page-" + layout.page + ".png";
        if (box || !preview)
          await writeFile(join(imagesDir, name), await (box ? crop(canvas, box) : canvas).encode("png"));
        if (box) areas.push(box);
        else preview = true;
        pictures.set(r, {
          type: "image",
          img_path: "images/" + name,
          image_caption: [r.text],
          image_kind: box ? "crop" : "page",
          bbox: box ?? [0, 0, 1, 1],
          page_idx,
        });
      }
    } catch (error) {
      failed = true;
      console.warn("[pdf-local] 图表渲染失败，保留文字和图注", layout.page, error);
    }
  }
  const blocks: PaperBlock[] = [];
  for (const r of all) {
    const picture = pictures.get(r);
    if (picture) {
      blocks.push(picture);
      continue;
    }
    // Labels are already visible inside the rendered artwork.
    if (areas.some(([l, t, h, b]) => r.box[0] >= l && r.box[1] >= t && r.box[2] <= h && r.box[3] <= b)) continue;
    blocks.push({ type: "text", text: r.text, text_level: heading(r, layout.page, body), bbox: r.box, page_idx });
  }
  // Scan previews are rendered lazily via the authenticated page endpoint.
  // Keep placeholders out of model context and the figure index.
  if (layout.quality === "image") blocks.push({ type: "image", image_kind: "page", page_idx });
  if (!blocks.length && layout.text.trim()) blocks.push({ type: "text", text: layout.text.trim(), page_idx });
  return { blocks, failed };
}

export async function parseLocalPdf(
  filePath: string,
): Promise<ParsedPaper & { difficult: number; images: number; message: string }> {
  const task = await loadServerPdf(await readFile(filePath));
  try {
    const doc = await task.promise;
    const blocks: PaperBlock[] = [],
      sections: string[] = [];
    let difficult = 0,
      images = 0,
      failed = 0;
    const imagesDir = join(dirname(filePath), basename(filePath).replace(/\.pdf$/i, "") + "_local_images");
    await mkdir(imagesDir, { recursive: true });
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      try {
        const layout = await readLayout(page);
        if (layout.quality === "image" || layout.quality === "complex") difficult++;
        if (layout.quality === "image") images++;
        const result = await pageBlocks(page, layout, imagesDir);
        if (result.failed) failed++;
        blocks.push(...result.blocks);
        sections.push("## 第 " + number + " 页");
        for (const b of result.blocks) {
          if (b.img_path) sections.push("![图表](" + b.img_path + ")", b.image_caption?.[0] || "");
          else if (b.text) sections.push((b.text_level ? "#".repeat(b.text_level) + " " : "") + b.text);
        }
      } finally {
        page.cleanup();
      }
    }
    const scanOnly = images === doc.numPages;
    const message = scanOnly
      ? "本地仅生成原页预览，未提取到正文。请核对扫描件并导入经过 OCR 的 PDF，或直接选图提问。"
      : [
          "本地解析完成",
          difficult && difficult + " 页可能需要 OCR 或版面核对",
          failed && failed + " 页图表未能生成，请核对 PDF 原文",
        ]
          .filter(Boolean)
          .join("，");
    return {
      markdown: scanOnly ? "" : sections.join("\n\n"),
      blocks,
      imagesDir,
      pageCount: doc.numPages,
      difficult,
      images,
      message,
    };
  } finally {
    await task.destroy();
  }
}
