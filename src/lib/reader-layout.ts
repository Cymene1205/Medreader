import type { PDFPageProxy } from "pdfjs-dist";
import type { AnnotationRect } from "./pdf-annotations";

type Run = AnnotationRect & { item: number; raw: string };
export type Fragment = AnnotationRect & { item: number; start: number; end: number };
type Line = { region?: number; runs: Run[]; text: string; y: number; h: number; left: number; right: number };
export type ReadingPage = {
  page: number;
  lines: Line[];
  quality: "text" | "sparse" | "image" | "complex";
  text: string;
};
export type Paragraph = { secondary?: boolean; id: string; text: string; pages: number[]; parts: Fragment[] };
const lengthOf = (s: string) => s.replace(/\s/g, "").length;
export const figureLegend =
  /^(?:(?:extended data|supplementary|supplemental)\s+)?(?:fig(?:ure)?\.?|图)\s*S?\d+[a-z]?\s*(?:[|:：.｜。](?!\d)|[–—-]\s+|$)|^图\s*\d+\s+[\u3400-\u9fff]/i;
export const tableLegend =
  /^(?:(?:extended data|supplementary)\s+)?(?:table|表)\s*S?\d+\s*(?:[|:：｜。]|\.(?!\d)|$)/i;
const caption = { test: (text: string) => figureLegend.test(text) || tableLegend.test(text) };
const heading =
  /^(abstract|results|introduction|methods|discussion|references|background|conclusions?|acknowledgements|article|摘要|参考文献)$/i;
const terminator = /[.!?。！？]["'”’)\]]*(?:\s*\d{1,3})?$/;
const spaceBetween = (a: string, b: string) =>
  !/[\s(\[/-]$/.test(a) &&
  !/^[\s.,:;?!，。）：、)\]]/.test(b) &&
  !(/[\u3400-\u9fff]$/.test(a) && /^[\u3400-\u9fff]/.test(b));

function makeLine(runs: Run[]): Line {
  const first = runs[0];
  let text = "",
    right = first.x,
    h = first.height;
  for (const r of runs) {
    if (text && r.x - right > r.height * 0.1 && spaceBetween(text, r.raw)) text += " ";
    text += r.raw;
    right = Math.max(right, r.x + r.width);
    h = Math.max(h, r.height);
  }
  return { runs, text: text.trim(), y: first.y, h, left: first.x, right };
}

// A page can switch from two wide legend columns to three narrow text
// columns. Cut at persistent whitespace, then repeat within each region.
// Keep the original item indices so the PDF text layer and translation
// panel always refer to exactly the same runs.
function readingOrder(lines: Line[]): Line[] {
  const result: Line[] = [];
  let region = 0;
  function visit(group: Line[], depth: number) {
    if (!group.length) return;
    const prose = group.filter((l) => l.right - l.left >= 0.14 && lengthOf(l.text) >= 12);
    if (depth < 16 && prose.length >= 4) {
      // A full plate may separate two legends using the same pair of gutters.
      // Keep the entire top legend before the lower one.
      let end = 0;
      for (let i = 0; i < prose.length; i++) {
        const line = prose[i];
        if (i >= 2 && prose.length - i >= 2 && line.y - end > 0.075) {
          const boundary = (line.y + end) / 2;
          visit(
            group.filter((l) => l.y < boundary),
            depth + 1,
          );
          visit(
            group.filter((l) => l.y >= boundary),
            depth + 1,
          );
          return;
        }
        end = Math.max(end, line.y + line.h);
      }
      const across = [...prose].sort((a, b) => a.left - b.left);
      let edge = 0,
        best = 0.011,
        split = 0;
      for (let i = 0; i < across.length; i++) {
        const gap = across[i].left - edge;
        if (i >= 2 && across.length - i >= 2 && gap > best) {
          split = edge + gap / 2;
          best = gap;
        }
        edge = Math.max(edge, across[i].right);
      }
      if (split) {
        const left = prose.filter((l) => l.left < split),
          right = prose.filter((l) => l.left >= split);
        // Staggered, successive blocks need a horizontal cut, not two columns.
        if (left[0].y < right.at(-1)!.y && right[0].y < left.at(-1)!.y) {
          visit(
            group.filter((l) => l.left < split),
            depth + 1,
          );
          visit(
            group.filter((l) => l.left >= split),
            depth + 1,
          );
          return;
        }
      }
      let bottom = 0,
        gap = 0.007,
        band = 0;
      for (let i = 0; i < prose.length; i++) {
        const line = prose[i];
        const space = line.y - bottom;
        if (i && space > gap) {
          band = bottom + space / 2;
          gap = space;
        }
        bottom = Math.max(bottom, line.y + line.h);
      }
      if (band) {
        visit(
          group.filter((l) => l.y < band),
          depth + 1,
        );
        visit(
          group.filter((l) => l.y >= band),
          depth + 1,
        );
        return;
      }
    }
    region++;
    for (const line of group) {
      line.region = region;
      result.push(line);
    }
  }
  const sorted = lines.slice().sort((a, b) => a.y - b.y || a.left - b.left);
  visit(
    sorted.filter((l) => l.y <= 0.035),
    0,
  );
  visit(
    sorted.filter((l) => l.y > 0.035 && l.y < 0.955),
    0,
  );
  visit(
    sorted.filter((l) => l.y >= 0.955),
    0,
  );
  return result;
}

// Group fragments by baseline before looking for a repeated gap between columns.
// A wide heading ends its own band so it doesn't pull both columns into one line.
export function layoutPage(page: number, input: Run[]): ReadingPage {
  const rows: Run[][] = [];
  const baseline = (r: Run) => r.y + 0.8 * r.height;
  const words = input.filter((r) => r.raw.trim() && r.width > 0 && r.height > 0);
  // A drop cap often shares the baseline of the fifth line of a paragraph.
  // Anchor it to the first word while retaining its actual highlight rectangle.
  const initials = words.filter((r) => r.height > 0.035 && /^[A-Z]$/.test(r.raw));
  const attached = new Map<Run, Run>();
  for (const letter of initials) {
    const first = words.find(
      (r) =>
        r.height < letter.height / 2.5 &&
        /^[a-z]/.test(r.raw) &&
        Math.abs(r.y - letter.y) < 0.012 &&
        Math.abs(r.x - letter.x - letter.width) < 0.018,
    );
    if (first) attached.set(first, letter);
  }
  const capitals = new Set(attached.values());
  words.sort((a, b) => baseline(a) - baseline(b));
  for (const r of words) {
    if (capitals.has(r)) continue;
    const last = rows[rows.length - 1];
    if (!last || baseline(r) - baseline(last[0]) > Math.min(r.height, last[0].height) * 0.35) rows.push([r]);
    else last.push(r);
  }
  const lines: Line[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let group: Run[] = [];
    let right = 0;
    for (const r of row) {
      if (group.length && r.x - right > Math.max(0.014, Math.min(0.027, r.height * 1.45))) {
        lines.push(makeLine(group));
        group = [];
      }
      group.push(r);
      right = Math.max(right, r.x + r.width);
    }
    if (group.length) lines.push(makeLine(group));
  }
  const prose = lines.filter((l) => l.text.length >= 20 && l.right - l.left > 0.19);
  for (const line of lines) {
    const initial = attached.get(line.runs[0]);
    if (initial) {
      line.runs.unshift(initial);
      line.left = initial.x;
      line.text = initial.raw + line.text;
    }
  }
  const ordered = readingOrder(lines);
  const text = ordered
    .map((l, i) => {
      const prev = ordered[i - 1];
      return (
        (prev &&
        (prev.region !== l.region || l.y < prev.y - 0.02 || l.y - prev.y > prev.h * 1.7 || caption.test(l.text))
          ? "\n"
          : "") + l.text
      );
    })
    .join("\n");
  const count = lengthOf(text);
  const noisy =
    (text.match(/\uFFFD/g)?.length || 0) > count * 0.02 ||
    (lines.length > 20 && prose.length < lines.length * 0.12);
  return {
    page,
    lines: ordered,
    text,
    quality: !count ? "image" : noisy ? "complex" : count < 300 ? "sparse" : "text",
  };
}

export async function readLayout(page: PDFPageProxy): Promise<ReadingPage> {
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const content = await page.getTextContent();
  const runs: Run[] = [];
  let item = -1;
  for (const t of content.items) {
    if (!("str" in t)) continue;
    item++;
    if (!t.str.trim()) continue;
    const [a, b, , , x, y] = t.transform;
    const [px, py] = viewport.convertToViewportPoint(x, y);
    const [dx, dy] = viewport.convertToViewportPoint(x + a, y + b);
    if (dx <= px || Math.abs(dy - py) > (dx - px) * 0.2) continue;
    const h = (t.height * viewport.userUnit) / height;
    const top = Math.max(0, py / height - 0.82 * h),
      start = Math.max(0, px / width);
    const w = Math.min(1 - start, (t.width * viewport.userUnit) / width);
    if (!(w > 0 && h > 0 && top < 1)) continue;
    runs.push({
      item,
      raw: t.str,
      page: page.pageNumber,
      x: start,
      y: top,
      width: w,
      height: Math.min(h, 1 - top),
    });
  }
  return layoutPage(page.pageNumber, runs);
}

// PDF lines rarely carry a paragraph marker. Use layout changes, not periods
// within a continuous body of text, to decide where to start the next block.
const bullet = /^(?:[•●▪◦]|\(?\d{1,3}[.)]|[a-z]\))\s+/i;
const keepHyphen =
  /\b(?:non|pre|post|anti|short|long|double|well|high|low|follow|time|self|treatment|placebo|drug|open|randomized|cross|two|single)-$/i;
function appendText(before: string, after: string, wrap: boolean) {
  if (wrap && /[a-z]{2,}-$/i.test(before) && /^[a-z]/.test(after) && !keepHyphen.test(before))
    return before.slice(0, -1) + after;
  return before + (spaceBetween(before, after) ? " " : "") + after;
}

function startsParagraph(prev: Line, line: Line, next?: Line) {
  const dy = line.y - prev.y;
  const sizeChange = Math.abs(line.h - prev.h) > prev.h * 0.13;
  if (
    caption.test(line.text) ||
    heading.test(line.text) ||
    heading.test(prev.text) ||
    bullet.test(line.text) ||
    sizeChange
  )
    return true;

  // A paragraph is local to its column. Only explicitly matched captions
  // may be joined across a gutter below.
  if (prev.region !== line.region) return true;
  if (dy > prev.h * 0.4 && (prev.right < line.left || line.right < prev.left)) return true;

  // Backward movement within a text block.
  if (dy < -prev.h * 0.4) {
    return terminator.test(prev.text) || !/^[a-z(\d]/.test(line.text);
  }
  if (dy < prev.h * 0.4)
    return (
      line.left > prev.right + Math.max(0.025, prev.h * 2) ||
      (prev.left < 0.26 && line.left > 0.44 && prev.right < 0.56 && line.left - prev.right > 0.014)
    );
  if (dy > prev.h * 1.72) return true;
  const indent = line.left - prev.left;
  const shortEnd = prev.right + Math.max(0.045, prev.h * 4) < line.right;
  const nextAligned =
    next && next.y > line.y && next.y - line.y < line.h * 1.8 && Math.abs(next.left - prev.left) < 0.006;
  if (indent > Math.max(0.008, line.h * 0.7) && (terminator.test(prev.text) || nextAligned)) return true;
  if (line.left > prev.right + 0.012) return true;
  return shortEnd && terminator.test(prev.text) && !/^[a-z]/.test(line.text);
}

function pageParagraphs(page: ReadingPage): Paragraph[] {
  const lines = page.lines.filter(
    (l) =>
      l.y > 0.035 &&
      l.y < 0.955 &&
      !/^(?:[\d,–-]+|article|page \d+)$/i.test(l.text) &&
      (l.text.length >= 4 || (l.h > 0.009 && l.text.length >= 2)),
  );
  const result: Paragraph[] = [];
  let parts: Fragment[] = [],
    text = "";
  function finish() {
    if (parts.length && /\p{L}/u.test(text)) {
      result.push({ id: "p-" + page.page + "-" + parts[0].item, text: text.trim(), pages: [page.page], parts });
    }
    text = "";
    parts = [];
  }
  for (const [i, line] of lines.entries()) {
    const prev = lines[i - 1];
    if (prev && startsParagraph(prev, line, lines[i + 1])) finish();
    text = appendText(text, line.text, true);
    for (const { raw, ...box } of line.runs) parts.push({ ...box, start: 0, end: raw.length });
  }
  finish();
  // A full-width caption can run across both columns above the body.
  // Look for its other half at the same height, skipping intervening prose.
  const joined = new Set<Paragraph>();
  for (const p of result) {
    if (!caption.test(p.text) || p.parts[0].x > 0.35) continue;
    const first = p.parts[0],
      last = p.parts.at(-1)!;
    const other = result.find(
      (r) =>
        r !== p &&
        !joined.has(r) &&
        r.parts[0].x > 0.42 &&
        Math.abs(r.parts[0].height - first.height) < first.height * 0.06 &&
        Math.abs(r.parts[0].y - first.y) < first.height * 0.85 &&
        !caption.test(r.text) &&
        !heading.test(r.text) &&
        (!terminator.test(p.text) ||
          /^[a-z],\s/.test(r.text) ||
          (first.height < 0.01 && r.text.length > 70 && Math.abs(r.parts.at(-1)!.y - last.y) < first.height * 3)),
    );
    if (other && last.x < 0.45) {
      p.text = appendText(p.text, other.text, true);
      p.parts.push(...other.parts);
      joined.add(other);
    }
  }
  return result.filter((p) => !joined.has(p));
}

export function paragraphsForPages(pages: ReadingPage[]): Paragraph[] {
  const paragraphs = pages.flatMap(pageParagraphs);
  // Figure legends, affiliations and running titles can sit between two halves
  // of a paragraph. Match the dominant prose size on adjacent pages only.
  const byPage = new Map<number, Paragraph[]>();
  for (const s of paragraphs)
    for (const n of s.pages) {
      if (!byPage.has(n)) byPage.set(n, []);
      byPage.get(n)!.push(s);
    }
  const merged = new Set<Paragraph>();
  for (const p of pages) {
    const left = byPage.get(p.page),
      right = byPage.get(p.page + 1);
    if (!left || !right) continue;
    const counts = new Map<number, number>();
    const size = (v: number) => Math.round(v * 10000);
    for (const s of [...left, ...right])
      for (const r of s.parts) {
        if (r.width > 0.18) counts.set(size(r.height), (counts.get(size(r.height)) || 0) + 1);
      }
    const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const tail = left
      .slice()
      .reverse()
      .find((s) => size(s.parts.at(-1)!.height) === common);
    const head = right.find((s) => size(s.parts[0].height) === common);
    const direct = left.at(-1)!;
    const next = right[0];
    const adjacent =
      direct.parts.at(-1)!.y > 0.62 &&
      next.parts[0].y < 0.34 &&
      Math.abs(direct.parts.at(-1)!.height - next.parts[0].height) < next.parts[0].height * 0.08;
    const useBody = tail && head && tail.parts.at(-1)!.y > 0.62;
    const before = useBody ? tail : adjacent ? direct : undefined;
    const after = useBody ? head : adjacent ? next : undefined;
    if (
      !before ||
      !after ||
      before === after ||
      merged.has(before) ||
      before.parts.at(-1)!.y < 0.62 ||
      terminator.test(before.text) ||
      !/^[a-z(\d]/.test(after.text) ||
      caption.test(before.text) ||
      heading.test(before.text)
    )
      continue;
    before.text = appendText(before.text, after.text, true);
    before.parts.push(...after.parts);
    before.pages.push(p.page + 1);
    right[right.indexOf(after)] = before;
    merged.add(after);
  }
  // Keep fine print and publishing metadata addressable from the PDF,
  // but fold it out of the default translation queue.
  for (const p of pages) {
    const group = byPage.get(p.page);
    if (!group) continue;
    const sizes = p.lines
      .filter((l) => l.text.length > 38)
      .map((l) => l.h)
      .sort((a, b) => a - b);
    const body = sizes.length >= 6 ? sizes[Math.floor(sizes.length * 0.65)] : 0;
    const doi = p.page === 1 ? group.findIndex((s) => /doi\.org|^doi\s*:/i.test(s.text)) : -1;
    const intro =
      doi < 0
        ? -1
        : group.findIndex(
            (s, i) =>
              i > doi &&
              s.text.length >= 80 &&
              !/@/.test(s.text) &&
              (s.text.match(/\b[a-z]{2,}\b/g)?.length || 0) >= 7,
          );
    const legends = group.filter((s) => caption.test(s.text));
    const firstLegend = legends[0]?.parts[0].y;
    const extra = group.filter(
      (s, i) =>
        s.pages.length === 1 &&
        (s.parts[0].height < body * 0.79 ||
          (intro > doi && i >= doi && i < intro) ||
          (firstLegend !== undefined &&
            s.parts[0].y < firstLegend &&
            s.text.length < 42 &&
            s.parts.every((r) => r.width < 0.16) &&
            !heading.test(s.text) &&
            (s.text.length < 6 || s.parts[0].height <= body * 1.02)) ||
          (p.page === 1 &&
            s.parts[0].y < 0.32 &&
            (s.text.match(/,\s/g)?.length ?? 0) >= 5 &&
            /[†*]/.test(s.text))),
    );
    if (extra.length < group.length) for (const s of extra) s.secondary = true;
  }
  return paragraphs.filter((s) => !merged.has(s));
}

// OCR has page-level provenance only. Never invent word boxes for scanned text.
export function ocrParagraphs(page: number, blocks: string[]): Paragraph[] {
  return blocks
    .flatMap((block, i) =>
      block.split(/\n\s*\n/).map((text, j) => ({
        id: "ocr-" + page + "-" + i + "-" + j,
        text: text.replace(/\s+/g, " ").trim(),
        pages: [page],
        parts: [],
      })),
    )
    .filter((p) => p.text.length > 1);
}
