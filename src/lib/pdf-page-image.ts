import { createCanvas } from "@napi-rs/canvas";
import { loadServerPdf } from "./pdf-parse";

// A single bounded page for the reader when browser rendering is unavailable.
export async function pdfPageImage(buffer: Buffer, number: number) {
  const task = await loadServerPdf(buffer);
  try {
    const doc = await task.promise;
    if (number > doc.numPages) return null;
    const page = await doc.getPage(number);
    const { width, height } = page.getViewport({ scale: 1 });
    const scale = Math.min(1440 / width, 2048 / height, 3);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height)));
    // The native Canvas exposes the subset of CanvasRenderingContext2D that PDF.js uses.
    await page.render({
      canvas: null,
      canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D,
      viewport,
    }).promise;
    return { png: await canvas.encode("png"), pages: doc.numPages };
  } finally {
    await task.destroy();
  }
}
