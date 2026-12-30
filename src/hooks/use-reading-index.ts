"use client";

import { useEffect, useMemo, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ocrParagraphs,
  readLayout,
  paragraphsForPages,
  type ReadingPage,
  type Paragraph,
} from "@/lib/reader-layout";
import { pdfTimeout } from "@/lib/pdf-client";

export type IndexedPage = {
  page: number;
  paragraphs: Paragraph[];
  quality: ReadingPage["quality"] | "ocr" | "error";
};
type Block = { type: string; text?: string; page_idx?: number };
type IndexState = { doc: PDFDocumentProxy; pages: IndexedPage[] };

function index(pages: ReadingPage[], failed: Set<number>) {
  const result: IndexedPage[] = pages.map((p) => ({
    page: p.page,
    quality: failed.has(p.page) ? "error" : p.quality,
    paragraphs: [],
  }));
  for (const s of paragraphsForPages(pages)) {
    for (const n of s.pages) result[n - 1].paragraphs.push(s);
  }
  return result;
}

export function useReadingIndex(doc: PDFDocumentProxy | null, blocks: Block[] | null) {
  const [state, setState] = useState<IndexState | null>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (!doc) return;
    // Drop the previous document and its text as soon as the next load starts.
    let stopped = false;
    const pages: ReadingPage[] = [];
    const failed = new Set<number>();
    async function scan(pdf: PDFDocumentProxy) {
      await Promise.resolve();
      if (stopped) return;
      setProgress(0);
      setState(null);
      for (let n = 1; n <= pdf.numPages; n++) {
        if (stopped) return;
        try {
          const page = await pdfTimeout(pdf.getPage(n), "无法读取页面");
          if (stopped) return;
          pages.push(await pdfTimeout(readLayout(page), "文字层超时"));
        } catch {
          failed.add(n);
          pages.push({ page: n, quality: "image", text: "", lines: [] });
        }
        if (stopped) return;
        if (n === 3 || n === pdf.numPages) setState({ doc: pdf, pages: index(pages, failed) });
        if (n % 4 === 0 || n === pdf.numPages) setProgress(n);
        // Share the document with the viewer without delaying pointer and paint events.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }
    void scan(doc);
    return () => {
      stopped = true;
      setState(null);
    };
  }, [doc]);

  const pages = useMemo(() => {
    if (!doc || !state || doc !== state.doc) return [];
    return state.pages.map((p) => {
      if (!blocks || (p.paragraphs.length && p.quality !== "complex")) return p;
      const text = blocks
        .filter((b) => b.page_idx === p.page - 1 && b.type === "text" && b.text?.trim())
        .map((b) => b.text!);
      const paragraphs = ocrParagraphs(p.page, text);
      return paragraphs.length ? { ...p, quality: "ocr" as const, paragraphs } : p;
    });
  }, [state, doc, blocks]);
  return { pages, progress, count: doc?.numPages || 0 };
}
