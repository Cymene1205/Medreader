"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  FileText,
  Loader2,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  MousePointer2,
  Square,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PdfAnnotationControls } from "@/components/pdf-annotation-controls";
import { pdfTextSelection } from "@/components/pdf-text-selection";
import type { AnnotationInput, AnnotationRect, PdfAnnotation } from "@/lib/pdf-annotations";
import { cn } from "@/lib/utils";

type Props = {
  fileData: ArrayBuffer | null;
  fileName?: string;
  onTextSelect?: (text: string) => void;
  onImageSelect?: (imageBase64: string) => void;
  annotations: PdfAnnotation[];
  annotationsReady: boolean;
  saveAnnotation: (input: AnnotationInput, id?: string) => Promise<void>;
  removeAnnotation: (id: string) => Promise<void>;
  annotationTarget: { id: string; nonce: number } | null;
  /** keyword to highlight & scroll to (from outline click) */
  highlightToken?: { quote: string; keywords: string[]; nonce: number } | null;
  /** Direct page jump — when this changes (via nonce), scroll the PDF to
   *  the given page (1-indexed). Used by "跳到原图 p.N" buttons. */
  jumpToPage?: { pageIndex: number; nonce: number } | null;
};

type PageInfo = {
  pageNum: number;
  width: number;
  height: number;
  textItems: { str: string; transform: number[]; width: number; height: number }[];
};

type AnnotationPopover = {
  key: number;
  quote: string;
  rectangles: AnnotationRect[];
  existing?: PdfAnnotation;
  anchor: { left: number; top: number; bottom: number; viewerWidth: number; viewerHeight: number };
};

function annotationStyle(rect: AnnotationRect) {
  return { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%` };
}

export default function PdfViewer({
  fileData,
  fileName,
  onTextSelect,
  onImageSelect,
  annotations,
  annotationsReady,
  saveAnnotation,
  removeAnnotation,
  annotationTarget,
  highlightToken,
  jumpToPage,
}: Props) {
  const viewerRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement[]>([]);
  const renderQueue = useRef(Promise.resolve());
  const popoverSequence = useRef(0);
  const [popover, setPopover] = useState<AnnotationPopover | null>(null);
  const [selectionError, setSelectionError] = useState("");
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [numPages, setNumPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [scale, setScale] = useState(1.2);
  const [mode, setMode] = useState<"text" | "image">("text");
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [libReady, setLibReady] = useState(false);
  const pdfjsLibRef = useRef<any>(null);
  const annotationsByPage = useMemo(() => {
    const grouped = new Map<number, { annotation: PdfAnnotation; rect: AnnotationRect; index: number }[]>();
    for (const annotation of annotations) {
      annotation.rectangles.forEach((rect, index) => {
        let regions = grouped.get(rect.page);
        if (!regions) grouped.set(rect.page, regions = []);
        regions.push({ annotation, rect, index });
      });
    }
    return grouped;
  }, [annotations]);

  // Load pdfjs-dist dynamically (client-only)
  useEffect(() => {
    let mounted = true;
    let cancelled = false;
    (async () => {
      const t0 = performance.now();
      console.log("[pdf-viewer] init start");
      try {
        // ── Step 1: load the pdfjs-dist main library ─────────────────
        let lib: any;
        try {
          lib = await import("pdfjs-dist");
          console.log(`[pdf-viewer] pdfjs-dist loaded v${lib.version} in ${Math.round(performance.now() - t0)}ms`);
        } catch (importErr) {
          console.error("[pdf-viewer] import('pdfjs-dist') failed:", importErr);
          if (!cancelled) {
            setError(
              `pdfjs-dist 库加载失败：${importErr instanceof Error ? importErr.message : String(importErr)}。请刷新页面重试；如反复失败请检查网络连接。`
            );
          }
          return;
        }
        if (cancelled) return;

        // ── Step 2: load the worker source into the MAIN THREAD ──────
        // Strategy: import `pdf.worker.min.mjs` directly into the main
        // bundle. As a side-effect it sets `globalThis.pdfjsWorker`,
        // which pdf.js v6+ detects and uses to run in "fake worker"
        // mode — all PDF parsing happens on the main thread.
        //
        // Why we NO LONGER try real Worker / Blob URL:
        //   The previous version tried `new Worker(url, {type:"module"})`
        //   and Blob URL strategies. In practice on shared/preview
        //   deployments behind Caddy, these would silently fail to
        //   handshake with pdf.js — the Worker spawns but never sends
        //   "ready", causing getDocument() to hang forever with NO
        //   error message. Users see a perpetual spinner or a vague
        //   "PDF 渲染失败" with no useful diagnostic.
        //
        //   The fake worker approach is slightly slower (parsing runs on
        //   main thread, blocking UI for ~1-3s on a typical 20-page PDF)
        //   but is 100% reliable: no worker spawn, no network fetch, no
        //   CORS, no polyfill prepend, no handshake. If it fails, the
        //   error is thrown synchronously and surfaces immediately.
        console.log("[pdf-viewer] using fake worker (main thread) mode");
        try {
          await import("pdfjs-dist/build/pdf.worker.min.mjs");
          // Explicitly disable workerSrc so pdf.js recognizes the fake
          // worker mode and doesn't try to spawn its own Worker.
          try {
            lib.GlobalWorkerOptions.workerSrc = "";
          } catch {
            /* ignore */
          }
          console.log("[pdf-viewer] fake worker module loaded");
        } catch (importErr) {
          console.error("[pdf-viewer] fake worker import failed:", importErr);
          if (!cancelled) {
            setError(
              `PDF worker 模块加载失败：${importErr instanceof Error ? importErr.message : String(importErr)}。请刷新页面重试；如反复失败请检查网络连接。`
            );
          }
          return;
        }

        if (mounted && !cancelled) {
          pdfjsLibRef.current = lib;
          setLibReady(true);
          console.log(`[pdf-viewer] init done in ${Math.round(performance.now() - t0)}ms`);
        }
      } catch (e) {
        console.error("[pdf-viewer] init crashed unexpectedly:", e);
        if (!cancelled) {
          setError(
            `PDF 渲染初始化失败：${e instanceof Error ? e.message : String(e)}`
          );
        }
      }
    })();
    return () => {
      mounted = false;
      cancelled = true;
    };
  }, []);

  // Load PDF document
  useEffect(() => {
    if (!fileData || !libReady || !pdfjsLibRef.current) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPages([]);

    (async () => {
      const t0 = performance.now();
      try {
        const lib = pdfjsLibRef.current;
        // CRITICAL: pdfjs's getDocument() TRANSFERS ownership of the
        // ArrayBuffer (detaches it). If we pass the original `fileData`
        // and the component later re-mounts (e.g. user switches tabs and
        // comes back), the second call would see a detached buffer and
        // fail with "Cannot perform construct on a detached ArrayBuffer".
        //
        // Fix: always slice(0) to create a fresh copy each time. The cost
        // is one buffer copy per load (~1-3ms for a typical PDF), which
        // is negligible compared to the actual parse cost.
        const buf = fileData.slice(0);
        console.log(`[pdf-viewer] getDocument start (${buf.byteLength} bytes)`);
        const loadingTask = lib.getDocument({
          data: new Uint8Array(buf),
        });
        const doc = await loadingTask.promise;
        console.log(`[pdf-viewer] document loaded: ${doc.numPages} pages in ${Math.round(performance.now() - t0)}ms`);
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);

        // Pre-extract text content per page (for outline keyword search)
        const infos: PageInfo[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          if (cancelled) return;
          const page = await doc.getPage(i);
          const viewport = page.getViewport({ scale: 1 });
          const tc = await page.getTextContent();
          infos.push({
            pageNum: i,
            width: viewport.width,
            height: viewport.height,
            textItems: tc.items
              .filter((it: any) => typeof it.str === "string" && it.str.length > 0)
              .map((it: any) => ({
                str: it.str,
                transform: it.transform,
                width: it.width,
                height: it.height,
              })),
          });
          page.cleanup();
        }
        if (cancelled) return;
        setPages(infos);
        console.log(`[pdf-viewer] text extraction done in ${Math.round(performance.now() - t0)}ms`);
      } catch (e) {
        console.error("[pdf-viewer] load PDF failed:", e);
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [fileData, libReady]);

  // Render pages when doc / scale changes
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;

    renderQueue.current = renderQueue.current.then(async () => {
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        if (cancelled) return;
        const pageDiv = pagesRef.current[i - 1];
        if (!pageDiv) continue;
        await renderPage(pdfDoc, i, pageDiv, scale, pdfjsLibRef.current, mode);
      }
    }).catch((error) => {
      if (!cancelled) setError(error instanceof Error ? error.message : "PDF 渲染失败");
    });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, scale, mode]);

  // Handle highlight token (jump + flash)
  useEffect(() => {
    if (!highlightToken || pages.length === 0) return;
    const { quote, keywords } = highlightToken;
    // Find page containing the quote or any keyword
    let targetPage = -1;
    let matchText = quote;
    for (const p of pages) {
      const full = p.textItems.map((t) => t.str).join(" ");
      if (quote && quote.length > 4 && full.includes(quote)) {
        targetPage = p.pageNum;
        matchText = quote;
        break;
      }
      for (const kw of keywords) {
        if (kw && kw.length > 1 && full.toLowerCase().includes(kw.toLowerCase())) {
          targetPage = p.pageNum;
          matchText = kw;
          break;
        }
      }
      if (targetPage !== -1) break;
    }
    if (targetPage === -1) {
      // fallback: try first keyword in any page
      const kw = keywords.find((k) => k && k.length > 1);
      if (kw) {
        for (const p of pages) {
          const full = p.textItems.map((t) => t.str).join(" ");
          if (full.toLowerCase().includes(kw.toLowerCase())) {
            targetPage = p.pageNum;
            matchText = kw;
            break;
          }
        }
      }
    }
    if (targetPage !== -1) {
      const pageDiv = pagesRef.current[targetPage - 1];
      if (pageDiv) {
        pageDiv.scrollIntoView({ behavior: "smooth", block: "center" });
        // Flash highlight
        pageDiv.classList.add("page-flash");
        setTimeout(() => pageDiv.classList.remove("page-flash"), 1800);
        // Try to highlight text spans containing the keyword
        const spans = pageDiv.querySelectorAll<HTMLElement>("span.pdf-text-span");
        spans.forEach((sp) => {
          const t = sp.textContent || "";
          if (
            matchText &&
            t.toLowerCase().includes(matchText.toLowerCase().slice(0, 8))
          ) {
            sp.classList.add("pdf-text-flash");
            setTimeout(() => sp.classList.remove("pdf-text-flash"), 2400);
          }
        });
      }
    }
  }, [highlightToken, pages]);

  // Direct page jump — for "跳到原图 p.N" button on figure cards.
  // Scrolls the target page into view + flashes it. Doesn't need text matching
  // because we already know the page number.
  useEffect(() => {
    if (!jumpToPage || pages.length === 0) return;
    const target = jumpToPage.pageIndex;
    if (target < 1 || target > pages.length) return;
    const pageDiv = pagesRef.current[target - 1];
    if (pageDiv) {
      pageDiv.scrollIntoView({ behavior: "smooth", block: "center" });
      pageDiv.classList.add("page-flash");
      setTimeout(() => pageDiv.classList.remove("page-flash"), 1800);
    }
  }, [jumpToPage, pages]);

  useEffect(() => {
    if (!annotationTarget || !pdfDoc || !annotations.length) return;
    let cancelled = false;
    void renderQueue.current.then(() => {
      if (cancelled) return;
      containerRef.current?.querySelector(`[data-annotation="${CSS.escape(annotationTarget.id)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    });
    return () => { cancelled = true; };
  }, [annotationTarget, annotations, pdfDoc]);

  function showPopover(quote: string, rectangles: AnnotationRect[], rect: DOMRect, existing?: PdfAnnotation) {
    const bounds = viewerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setPopover({
      key: ++popoverSequence.current,
      quote,
      rectangles,
      existing,
      anchor: {
        left: rect.left - bounds.left, top: rect.top - bounds.top, bottom: rect.bottom - bounds.top,
        viewerWidth: bounds.width, viewerHeight: bounds.height,
      },
    });
  }

  function captureSelection() {
    if (mode !== "text" || !containerRef.current) return;
    setSelectionError("");
    try {
      const selection = pdfTextSelection(containerRef.current);
      if (selection) showPopover(selection.quote, selection.rectangles, selection.anchor);
      else setPopover(null);
    } catch (error) {
      setPopover(null);
      setSelectionError(error instanceof Error ? error.message : "无法定位所选文字");
    }
  }

  function switchMode(next: "text" | "image") {
    setMode(next);
    setPopover(null);
    setSelectionError("");
    window.getSelection()?.removeAllRanges();
  }

  const changeScale = (delta: number) => {
    setPopover(null);
    window.getSelection()?.removeAllRanges();
    setScale((value) => Math.max(0.5, Math.min(value + delta, 3)));
  };

  return (
    <div ref={viewerRef} className="relative flex h-full flex-col bg-muted/20">
      {/* Toolbar */}
      <div className="flex items-center gap-1 px-3 py-2 border-b bg-background/80 backdrop-blur-sm">
        <span className="text-xs text-muted-foreground mr-2 max-w-[200px] truncate" title={fileName}>
          {fileName || "未选择文件"}
        </span>
        <div className="flex-1" />
        <Button
          variant={mode === "text" ? "default" : "ghost"}
          size="sm"
          className="h-7 gap-1 text-xs"
          onClick={() => switchMode("text")}
          title="文本选择模式"
        >
          <MousePointer2 className="h-3.5 w-3.5" />
          文本
        </Button>
        <Button
          variant={mode === "image" ? "default" : "ghost"}
          size="sm"
          className="h-7 gap-1 text-xs"
          onClick={() => switchMode("image")}
          title="图片框选模式：在 PDF 上左键拖拽选择图片区域"
        >
          <Square className="h-3.5 w-3.5" />
          框选
        </Button>
        <div className="w-px h-5 bg-border mx-1" />
        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label="缩小 PDF" onClick={() => changeScale(-0.2)}>
          <ZoomOut className="h-3.5 w-3.5" />
        </Button>
        <span className="text-xs text-muted-foreground w-10 text-center">
          {Math.round(scale * 100)}%
        </span>
        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label="放大 PDF" onClick={() => changeScale(0.2)}>
          <ZoomIn className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Mode hint */}
      {mode === "image" && fileData && (
        <div className="px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          框选模式：在 PDF 页面上按住左键拖拽选择图片区域，松开后图片将自动添加到提问框
        </div>
      )}

      {/* PDF area */}
      <div
        ref={containerRef}
        className="flex-1 overflow-auto p-4 flex flex-col items-start gap-4"
        onPointerUp={(event) => { if (event.button === 0) captureSelection(); }}
        onKeyUp={(event) => {
          if (event.key === "Escape") setPopover(null);
          if (event.shiftKey && event.key.startsWith("Arrow")) captureSelection();
        }}
      >
        {!fileData && (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-2 py-20">
            <FileText className="h-10 w-10 opacity-40" />
            <p className="text-sm">点击上方按钮导入 PDF 文献</p>
            <p className="text-xs text-muted-foreground/70">
              支持 PDF 格式；导入后将自动生成四维度结构化分析
            </p>
          </div>
        )}
        {loading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-12">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在渲染 PDF…
          </div>
        )}
        {error && (
          <div className="py-8 px-4 max-w-[600px] mx-auto">
            <div className="text-sm text-red-500 font-medium mb-2">
              PDF 渲染失败
            </div>
            <div className="text-xs text-muted-foreground mb-3 leading-relaxed break-words">
              {error}
            </div>
            <div className="text-[11px] text-muted-foreground/80 leading-relaxed bg-muted/40 rounded px-3 py-2 border border-border/40">
              <strong className="text-foreground">排查步骤：</strong>
              <br />· 按 <kbd className="text-[10px] bg-muted px-1 rounded">F12</kbd> 打开浏览器开发者工具，切到 <strong>Console</strong> 标签页查看 <code className="text-[10px] bg-muted px-1 rounded">[pdf-viewer]</code> 开头的日志，能看到具体卡在哪一步
              <br />· 刷新页面后重新上传 PDF（可能是首次加载 worker 文件超时）
              <br />· 如错误信息含 <code className="text-[10px] bg-muted px-1 rounded">No "GlobalWorkerOptions.workerSrc"</code>，说明 worker 加载全部失败，请截图反馈
              <br />· 如错误信息含 <code className="text-[10px] bg-muted px-1 rounded">toHex</code> 或 <code className="text-[10px] bg-muted px-1 rounded">sumPrecise</code>，说明 polyfill 缺失，需要刷新或清除浏览器缓存
            </div>
          </div>
        )}
        {pdfDoc &&
          Array.from({ length: numPages }).map((_, i) => (
            <div
              key={i}
              ref={(el) => {
                if (el) pagesRef.current[i] = el;
              }}
              data-page={i + 1}
              className="pdf-page relative mx-auto shrink-0 bg-white shadow-md"
              onClick={(event) => {
                if (mode !== "text" || window.getSelection()?.isCollapsed === false) return;
                const bounds = event.currentTarget.getBoundingClientRect();
                const x = (event.clientX - bounds.left) / bounds.width;
                const y = (event.clientY - bounds.top) / bounds.height;
                const region = annotationsByPage.get(i + 1)?.find(({ rect }) => (
                  x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height
                ));
                if (region) {
                  const { annotation, rect } = region;
                  const anchor = new DOMRect(bounds.left + rect.x * bounds.width, bounds.top + rect.y * bounds.height, rect.width * bounds.width, rect.height * bounds.height);
                  showPopover(annotation.quote, annotation.rectangles, anchor, annotation);
                }
              }}
            >
              <canvas className="block" />
              <div className="pointer-events-none absolute inset-0 mix-blend-multiply" aria-hidden="true">
                {annotationsByPage.get(i + 1)?.map(({ annotation, rect, index }) => (
                  <span key={`${annotation.id}-${index}`} data-annotation={annotation.id} style={annotationStyle(rect)} className={cn(
                    "absolute rounded-[1px] bg-amber-300/55",
                    annotationTarget?.id === annotation.id && "ring-1 ring-amber-600",
                  )} />
                ))}
              </div>
              <div className="pdf-text-layer absolute inset-0" />
              {mode === "text" && annotationsByPage.get(i + 1)?.map(({ annotation, rect, index }) => (
                index === 0 && annotation.note && (
                  <Button key={annotation.id} type="button" variant="outline" size="icon" aria-label={`查看第 ${i + 1} 页批注`}
                    className="absolute left-2 z-10 size-6 border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    style={{ top: `${rect.y * 100}%` }} onClick={(event) => {
                      event.stopPropagation();
                      showPopover(annotation.quote, annotation.rectangles, event.currentTarget.getBoundingClientRect(), annotation);
                    }}>
                    <MessageSquare className="size-3.5" />
                  </Button>
                )
              ))}
              {mode === "image" && (
                <ImageSelectOverlay
                  pageNumber={i + 1}
                  pdfDoc={pdfDoc}
                  scale={scale}
                  onCapture={(b64) => onImageSelect?.(b64)}
                />
              )}
            </div>
          ))}
      </div>
      {selectionError && <p role="alert" className="absolute bottom-3 left-3 z-20 rounded border bg-popover p-2 text-xs text-destructive">{selectionError}</p>}
      {popover && <PdfAnnotationControls
        key={popover.key}
        mark={{ quote: popover.quote, rectangles: popover.rectangles }}
        existing={popover.existing}
        allowSave={annotationsReady}
        anchor={popover.anchor}
        save={saveAnnotation}
        remove={removeAnnotation}
        close={() => {
          setPopover((current) => current?.key === popover.key ? null : current);
          window.getSelection()?.removeAllRanges();
        }}
        translate={() => {
          onTextSelect?.(popover.quote);
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
      />}
    </div>
  );
}

// ---------- helpers ----------

async function renderPage(
  doc: any,
  pageNum: number,
  pageDiv: HTMLDivElement,
  scale: number,
  lib: any,
  mode: "text" | "image"
) {
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale });

  const canvas = pageDiv.querySelector("canvas") as HTMLCanvasElement;
  const textLayer = pageDiv.querySelector(".pdf-text-layer") as HTMLDivElement;

  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  pageDiv.style.width = `${Math.floor(viewport.width)}px`;
  pageDiv.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

  await page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  }).promise;

  // Build text layer
  textLayer.innerHTML = "";
  textLayer.style.setProperty("--total-scale-factor", String(viewport.scale * (viewport.userUnit || 1)));
  textLayer.style.setProperty("--scale-round-x", "1px");
  textLayer.style.setProperty("--scale-round-y", "1px");
  if (mode === "text") {
    const textContent = await page.getTextContent();
    // Build using TextLayer class (pdfjs v6)
    try {
      const tl = new lib.TextLayer({
        textContentSource: textContent,
        container: textLayer,
        viewport,
      });
      await tl.render();
    } catch {
      // fallback: legacy renderTextLayer
      try {
        await lib.renderTextLayer({
          textContentSource: textContent,
          container: textLayer,
          viewport,
          textDivs: [],
        }).promise;
      } catch {
        // ignore
      }
    }
    // Mark spans for flash
    textLayer
      .querySelectorAll("span")
      .forEach((sp) => sp.classList.add("pdf-text-span"));
  }
  page.cleanup();
}

// ---------- Image select overlay ----------
function ImageSelectOverlay({
  pageNumber,
  pdfDoc,
  scale,
  onCapture,
}: {
  pageNumber: number;
  pdfDoc: any;
  scale: number;
  onCapture: (b64: string) => void;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const onMouseDown = (e: React.MouseEvent) => {
    if (!overlayRef.current) return;
    const bounds = overlayRef.current.getBoundingClientRect();
    startRef.current = {
      x: e.clientX - bounds.left,
      y: e.clientY - bounds.top,
    };
    setDragging(true);
    setRect({ x: startRef.current.x, y: startRef.current.y, w: 0, h: 0 });
    e.preventDefault();
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragging || !startRef.current || !overlayRef.current) return;
    const bounds = overlayRef.current.getBoundingClientRect();
    const cx = e.clientX - bounds.left;
    const cy = e.clientY - bounds.top;
    const x = Math.min(startRef.current.x, cx);
    const y = Math.min(startRef.current.y, cy);
    const w = Math.abs(cx - startRef.current.x);
    const h = Math.abs(cy - startRef.current.y);
    setRect({ x, y, w, h });
  };

  const onMouseUp = useCallback(async () => {
    if (!dragging || !rect || !overlayRef.current) {
      setDragging(false);
      return;
    }
    setDragging(false);
    if (rect.w < 10 || rect.h < 10) {
      setRect(null);
      return;
    }

    try {
      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      // Render full page to offscreen canvas at devicePixelRatio.
      //
      // CRITICAL: We must set the ctx transform to `ratio` so the PDF
      // (which renders in logical units of viewport.width ×
      // viewport.height) gets scaled up to fill the full physical
      // canvas (viewport.width * ratio × viewport.height * ratio).
      // Without this transform, the rendered content would only fill
      // the top-left corner of the canvas at 1/ratio scale, and the
      // subsequent crop (which uses ratio-scaled coordinates) would
      // extract mostly blank pixels OR — when the crop region extends
      // past the actually-rendered area — fall back to grabbing the
      // entire visible page from the main canvas instead.
      const ratio = window.devicePixelRatio || 1;
      const off = document.createElement("canvas");
      off.width = Math.floor(viewport.width * ratio);
      off.height = Math.floor(viewport.height * ratio);
      const offCtx = off.getContext("2d")!;
      offCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
      await page.render({
        canvasContext: offCtx,
        viewport,
        canvas: off,
      }).promise;

      // Crop the rectangle. rect.x/y/w/h are in CSS pixels relative to
      // the overlay (which is inset-0 on pageDiv), so they match the
      // PDF viewport's logical coordinate system. Multiply by ratio
      // to get physical-pixel offsets into the offscreen canvas.
      const sx = Math.max(0, Math.floor(rect.x * ratio));
      const sy = Math.max(0, Math.floor(rect.y * ratio));
      const sw = Math.min(off.width - sx, Math.floor(rect.w * ratio));
      const sh = Math.min(off.height - sy, Math.floor(rect.h * ratio));
      if (sw < 4 || sh < 4) {
        setRect(null);
        return;
      }
      const out = document.createElement("canvas");
      out.width = sw;
      out.height = sh;
      const outCtx = out.getContext("2d")!;
      // Reset transform on the output canvas so drawImage uses raw
      // physical pixel coordinates (otherwise the ratio transform
      // would scale the source image down incorrectly).
      outCtx.setTransform(1, 0, 0, 1, 0, 0);
      outCtx.drawImage(off, sx, sy, sw, sh, 0, 0, sw, sh);
      const b64 = out.toDataURL("image/png");
      onCapture(b64);
    } catch (e) {
      console.error("image capture error", e);
    } finally {
      setRect(null);
    }
  }, [dragging, rect, pdfDoc, pageNumber, scale, onCapture]);

  useEffect(() => {
    if (!dragging) return;
    const up = () => {
      onMouseUp();
    };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, [dragging, onMouseUp]);

  return (
    <div
      ref={overlayRef}
      className="absolute inset-0 cursor-crosshair"
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
    >
      {rect && (
        <div
          className="absolute border-2 border-blue-500 bg-blue-500/15 pointer-events-none"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.w,
            height: rect.h,
          }}
        />
      )}
    </div>
  );
}
