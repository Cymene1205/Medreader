"use client";

import { readLayout } from "./reader-layout";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";

export async function pdfTimeout<T>(promise: Promise<T>, message: string, ms = 25_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function loadPdfLibrary() {
  // Use the same locally bundled build in both the viewer and text extraction.
  // Supplying the handler directly avoids a worker handshake or CDN request.
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  Object.assign(globalThis, { pdfjsWorker: worker });
  return lib;
}

export type OpenPdf = { lib: Awaited<ReturnType<typeof loadPdfLibrary>>; doc: PDFDocumentProxy };

export async function openPdf(data: ArrayBuffer, signal: AbortSignal): Promise<OpenPdf> {
  const lib = await pdfTimeout(loadPdfLibrary(), "阅读组件加载超时");
  if (signal.aborted) throw new Error("已停止加载");
  const root = new URL("/pdfjs/", window.location.href).href;
  // PDF.js takes ownership of its buffer. Keep the original for reopening and fallback.
  const task: PDFDocumentLoadingTask = lib.getDocument({
    data: new Uint8Array(data.slice(0)),
    // A main-thread worker cannot synchronously fetch ICC profiles. Use the
    // display layer's async binary loader for fonts, CMaps and image decoders.
    useWorkerFetch: false,
    cMapUrl: root + "cmaps/",
    standardFontDataUrl: root + "standard_fonts/",
    wasmUrl: root + "wasm/",
    iccUrl: root + "iccs/",
  });
  const dispose = () => { void task.destroy().catch(() => {}); };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const doc = await pdfTimeout(task.promise, "PDF 打开超时");
    return { lib, doc };
  } catch (error) {
    signal.removeEventListener("abort", dispose);
    if (!signal.aborted) dispose();
    throw error;
  }
}

export async function readPdfText(data: ArrayBuffer) {
  const controller = new AbortController();
  try {
    const { doc } = await openPdf(data, controller.signal);
    const chunks: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await pdfTimeout(doc.getPage(n), "读取页面超时");
      const {text} = await pdfTimeout(readLayout(page), "提取文字超时");
      chunks.push(`\n[Page ${n}]\n${text}\n`);
      page.cleanup();
    }
    return chunks.join("");
  } finally {
    controller.abort();
  }
}
