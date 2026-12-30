import { readFile } from "node:fs/promises";
import { join, sep } from "node:path";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { readLayout } from "./reader-layout";

// The local parser and page previews use the same packaged fonts, CMaps,
// codecs and worker, including in standalone builds on Windows.
export async function loadServerPdf(buffer: Buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  Object.assign(globalThis, { pdfjsWorker: await import("pdfjs-dist/legacy/build/pdf.worker.mjs") });
  const assets = join(process.cwd(), "public", "pdfjs");
  return pdfjs.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: join(assets, "cmaps") + sep,
    standardFontDataUrl: join(assets, "standard_fonts") + sep,
    wasmUrl: join(assets, "wasm") + sep,
    iccUrl: join(assets, "iccs") + sep,
    useSystemFonts: true,
    maxImageSize: 32_000_000,
  });
}

export async function parsePdf(filePath: string): Promise<string> {
  const task = await loadServerPdf(await readFile(filePath));
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      pages.push("[Page " + n + "]\n" + await extractPageText(doc, n));
    }
    return pages.join("\n\n").trim();
  } finally {
    await task.destroy();
  }
}

export const parseWithPdfjs = parsePdf;

export async function extractPageText(doc: PDFDocumentProxy, pageNum: number): Promise<string> {
  return (await readLayout(await doc.getPage(pageNum))).text;
}
