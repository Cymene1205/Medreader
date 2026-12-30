"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Loader2, ZoomIn, ZoomOut, MousePointer2, Square, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PdfAnnotationControls } from "@/components/pdf-annotation-controls";
import { pdfTextSelection } from "@/components/pdf-text-selection";
import type { AnnotationInput, AnnotationRect, PdfAnnotation } from "@/lib/pdf-annotations";
import { PdfFallback } from "@/components/pdf-fallback";
import { openPdf, pdfTimeout, type OpenPdf } from "@/lib/pdf-client";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { IndexedPage } from "@/hooks/use-reading-index";
import type { Paragraph } from "@/lib/reader-layout";
import { cn } from "@/lib/utils";

type Props = {
  fileData: ArrayBuffer | null;
  onDocument: (doc: PDFDocumentProxy | null) => void;
  readingPages: IndexedPage[];
  paragraph: { row: Paragraph; page: number; scroll: boolean } | null;
  onParagraph: (s: Paragraph, page: number) => void;
  onAsk: (text: string) => void;
  onReadingPage: (page: number) => void;
  fileName?: string;
  paperId?: string | null;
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

type PageSize = { width: number; height: number };
type DocumentState = OpenPdf & { first: PageSize };

type AnnotationPopover = {
  key: number;
  quote: string;
  rectangles: AnnotationRect[];
  existing?: PdfAnnotation;
  anchor: { left: number; top: number; bottom: number; viewerWidth: number; viewerHeight: number };
};

function annotationStyle(rect: AnnotationRect) {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}

export default function PdfViewer({
  fileData,
  onDocument,
  readingPages,
  paragraph,
  onParagraph,
  onAsk,
  onReadingPage,
  fileName,
  paperId,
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
  const searchText = useRef(new Map<number, string>());
  const popoverSequence = useRef(0);
  const [popover, setPopover] = useState<AnnotationPopover | null>(null);
  const [selectionError, setSelectionError] = useState("");
  const [pdf, setPdf] = useState<DocumentState | null>(null);
  const pdfDoc = pdf?.doc;
  useEffect(() => {
    onDocument(pdfDoc ?? null);
    return () => onDocument(null);
  }, [pdfDoc, onDocument]);
  const [visible, setVisible] = useState<Set<number>>(() => new Set());
  const [scale, setScale] = useState(1.2);
  const [fit, setFit] = useState(true);
  useEffect(() => {
    const root = containerRef.current;
    if (!root || !pdf || !fit) return;
    function resize() {
      if (root && pdf && root.clientWidth > 40) setScale(Math.min(2, (root.clientWidth - 34) / pdf.first.width));
    }
    resize();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(resize);
    ro.observe(root);
    return () => ro.disconnect();
  }, [pdf, fit]);

  useEffect(() => {
    const root = containerRef.current;
    if (!pdfDoc || !root) return;
    let timer: ReturnType<typeof setTimeout>;
    const follow = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const y = root.getBoundingClientRect().top + root.clientHeight * 0.45;
        const current = pagesRef.current.find((el) => el && el.getBoundingClientRect().bottom >= y);
        if (current && root.clientHeight) onReadingPage(Number(current.dataset.page));
      }, 180);
    };
    root.addEventListener("scroll", follow, { passive: true });
    return () => {
      clearTimeout(timer);
      root.removeEventListener("scroll", follow);
    };
  }, [pdfDoc, onReadingPage]);

  useEffect(() => {
    if (!paragraph || !paragraph.scroll || !pdfDoc) return;
    const page = pagesRef.current[paragraph.page - 1];
    if (!page) return;
    const parts = paragraph.row.parts.filter((r) => r.page === paragraph.page);
    const part = parts[0];
    const box = containerRef.current;
    if (!box) return;
    const target = page.getBoundingClientRect(),
      view = box.getBoundingClientRect();
    const blockHeight = part ? target.height * (Math.max(...parts.map((r) => r.y + r.height)) - part.y) : 0;
    const margin = Math.max(20, (view.height - blockHeight) * 0.45);
    box.scrollTop += target.top - view.top + target.height * (part?.y ?? 0.5) - margin;
    box.scrollLeft +=
      target.left - view.left + target.width * (part ? part.x + part.width * 0.5 : 0.5) - view.width * 0.5;
  }, [paragraph, pdfDoc, scale]);
  const [mode, setMode] = useState<"text" | "image">("text");
  const [error, setError] = useState<{ message: string; url: string } | null>(null);
  const failed = useRef(false);
  const fail = useCallback(
    (message: string) => {
      if (!fileData || failed.current) return;
      failed.current = true;
      const url = URL.createObjectURL(new Blob([fileData], { type: "application/pdf" }));
      setError({ message, url });
      setPdf(null);
      setVisible(new Set());
    },
    [fileData],
  );
  useEffect(() => {
    if (error) return () => URL.revokeObjectURL(error.url);
  }, [error]);
  const annotationsByPage = useMemo(() => {
    const grouped = new Map<number, { annotation: PdfAnnotation; rect: AnnotationRect; index: number }[]>();
    for (const annotation of annotations) {
      annotation.rectangles.forEach((rect, index) => {
        let regions = grouped.get(rect.page);
        if (!regions) grouped.set(rect.page, (regions = []));
        regions.push({ annotation, rect, index });
      });
    }
    return grouped;
  }, [annotations]);

  useEffect(() => {
    if (!fileData || error) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      if (typeof IntersectionObserver === "undefined") throw new Error("浏览器缺少页面可见性检测功能");
      const { lib, doc } = await openPdf(fileData, signal);
      if (signal.aborted) return;
      const firstPage = await pdfTimeout(doc.getPage(1), "读取首页超时");
      const { width, height } = firstPage.getViewport({ scale: 1 });
      if (!signal.aborted) setPdf({ lib, doc, first: { width, height } });
    })().catch((reason) => {
      if (signal.aborted) return;
      console.warn("[pdf-viewer] open failed", reason);
      controller.abort();
      fail(
        reason?.name === "PasswordException"
          ? "文件需要密码，请用系统阅读器打开"
          : reason?.name === "InvalidPDFException"
            ? "文件无效或不完整，请检查原件"
            : "阅读器未能打开 PDF",
      );
    });
    return () => controller.abort();
  }, [fileData, error, fail]);

  // Keep lightweight page boxes as scroll and annotation targets. Allocate
  // canvases only in and around the viewport, including after a distant jump.
  useEffect(() => {
    const root = containerRef.current;
    if (!pdfDoc || !root || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setVisible((previous) => {
          const next = new Set(previous);
          for (const entry of entries) {
            const page = Number((entry.target as HTMLElement).dataset.page);
            if (entry.isIntersecting) next.add(page);
            else next.delete(page);
          }
          return next;
        });
      },
      { root, rootMargin: "600px 0px" },
    );
    for (const el of pagesRef.current.slice(0, pdfDoc.numPages)) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [pdfDoc, error]);

  const pageFailed = useCallback(
    (number: number) => {
      fail(`第 ${number} 页渲染失败`);
    },
    [fail],
  );

  // Only index text when a user actually follows an outline link.
  useEffect(() => {
    if (!highlightToken || !pdfDoc || error) return;
    const { quote, keywords } = highlightToken;
    let cancelled = false;
    let observer: MutationObserver | undefined;
    let stop: ReturnType<typeof setTimeout> | undefined;
    const doc = pdfDoc;
    void (async () => {
      for (let n = 1; n <= doc.numPages; n++) {
        let text = searchText.current.get(n);
        if (text === undefined) {
          const page = await doc.getPage(n);
          if (cancelled) return;
          const content = await page.getTextContent();
          if (cancelled) return;
          text = content.items
            .map((t) => ("str" in t ? t.str : ""))
            .join(" ")
            .toLowerCase();
          searchText.current.set(n, text);
        }
        const match =
          quote?.length > 4 && text.includes(quote.toLowerCase())
            ? quote
            : keywords.find((k) => k?.length > 1 && text.includes(k.toLowerCase()));
        if (!match) continue;
        const el = pagesRef.current[n - 1];
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("page-flash");
        setTimeout(() => el.classList.remove("page-flash"), 1800);
        const flash = () => {
          const spans = el.querySelectorAll<HTMLElement>(".pdf-text-layer span");
          if (!spans.length) return false;
          spans.forEach((span) => {
            if (span.textContent?.toLowerCase().includes(match.toLowerCase().slice(0, 8))) {
              span.classList.add("pdf-text-flash");
              setTimeout(() => span.classList.remove("pdf-text-flash"), 2400);
            }
          });
          return true;
        };
        if (!flash()) {
          observer = new MutationObserver(() => {
            if (flash()) observer?.disconnect();
          });
          observer.observe(el, { childList: true, subtree: true });
          stop = setTimeout(() => observer?.disconnect(), 5000);
        }
        return;
      }
    })().catch((reason) => {
      if (!cancelled) console.warn("[pdf-viewer] text search failed", reason);
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      clearTimeout(stop);
    };
  }, [highlightToken, pdfDoc, error]);

  // Direct page jump — for "跳到原图 p.N" button on figure cards.
  // Scrolls the target page into view + flashes it. Doesn't need text matching
  // because we already know the page number.
  useEffect(() => {
    if (!jumpToPage || !pdfDoc) return;
    const target = jumpToPage.pageIndex;
    if (target < 1 || target > pdfDoc.numPages) return;
    const pageDiv = pagesRef.current[target - 1];
    if (pageDiv) {
      pageDiv.scrollIntoView({ behavior: "smooth", block: "center" });
      pageDiv.classList.add("page-flash");
      setTimeout(() => pageDiv.classList.remove("page-flash"), 1800);
    }
  }, [jumpToPage, pdfDoc]);

  useEffect(() => {
    if (!annotationTarget || !pdfDoc || !annotations.length) return;
    containerRef.current
      ?.querySelector(`[data-annotation="${CSS.escape(annotationTarget.id)}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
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
        left: rect.left - bounds.left,
        top: rect.top - bounds.top,
        bottom: rect.bottom - bounds.top,
        viewerWidth: bounds.width,
        viewerHeight: bounds.height,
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

  function handleAnnotationClick(event: React.MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    const annotation = annotations.find((item) => item.id === event.currentTarget.dataset.noteId);
    if (annotation)
      showPopover(
        annotation.quote,
        annotation.rectangles,
        event.currentTarget.getBoundingClientRect(),
        annotation,
      );
  }

  function handlePageClick(event: React.MouseEvent<HTMLDivElement>, i: number) {
    if (mode !== "text" || window.getSelection()?.isCollapsed === false) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    const region = annotationsByPage
      .get(i + 1)
      ?.find(({ rect }) => x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height);
    if (region) {
      const { annotation, rect } = region;
      const anchor = new DOMRect(
        bounds.left + rect.x * bounds.width,
        bounds.top + rect.y * bounds.height,
        rect.width * bounds.width,
        rect.height * bounds.height,
      );
      showPopover(annotation.quote, annotation.rectangles, anchor, annotation);
      return;
    }
    const rows = readingPages[i]?.paragraphs;
    const span = (event.target as HTMLElement).closest<HTMLElement>("[data-run]");
    if (!rows || !span) return;
    const item = Number(span.dataset.run);
    const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    const offset = range && span.contains(range.startContainer) ? range.startOffset : null;
    const match = rows.find((s) =>
      s.parts.some(
        (r) =>
          r.page === i + 1 &&
          r.item === item &&
          (offset === null ? x >= r.x && x <= r.x + r.width : offset >= r.start && offset < r.end),
      ),
    );
    if (match) {
      onParagraph(match, i + 1);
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
    setFit(false);
    setScale((value) => Math.max(0.5, Math.min(value + delta, 3)));
  };

  if (error && fileData) {
    return (
      <PdfFallback
        original={error.url}
        paperId={paperId}
        fileName={fileName}
        error={error.message}
        retry={() => {
          failed.current = false;
          setPopover(null);
          setError(null);
        }}
      />
    );
  }

  return (
    <div ref={viewerRef} className="relative flex h-full flex-col bg-muted/20">
      {/* Toolbar */}
      <div className="flex items-center gap-1 px-3 py-2 border-b bg-background/80 backdrop-blur-sm">
        <span className="min-w-0 text-xs text-muted-foreground mr-2 max-w-[200px] truncate" title={fileName}>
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
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          aria-label="缩小 PDF"
          onClick={() => changeScale(-0.2)}
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </Button>
        <button
          type="button"
          title="适应页宽"
          onClick={() => setFit(true)}
          className="shrink-0 text-xs text-muted-foreground w-10 text-center"
        >
          {Math.round(scale * 100)}%
        </button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          aria-label="放大 PDF"
          onClick={() => changeScale(0.2)}
        >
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
        onPointerUp={(event) => {
          if (event.button === 0) captureSelection();
        }}
        onKeyUp={(event) => {
          if (event.key === "Escape") setPopover(null);
          if (event.shiftKey && event.key.startsWith("Arrow")) captureSelection();
        }}
      >
        {!pdf && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-12">
            <Loader2 className="h-4 w-4 animate-spin" />
            {fileData ? "正在打开 PDF…" : "正在读取原文…"}
          </div>
        )}
        {pdf &&
          pdfDoc &&
          Array.from({ length: pdfDoc.numPages }).map((_, i) => (
            <div
              key={i}
              ref={(el) => {
                if (el) pagesRef.current[i] = el;
              }}
              data-page={i + 1}
              className="pdf-page relative mx-auto shrink-0 bg-white shadow-md"
              onClick={(event) => {
                handlePageClick(event, i);
              }}
            >
              <PageContent
                paragraph={paragraph?.row.pages.includes(i + 1) ? paragraph.row : null}
                pdf={pdf}
                pageNumber={i + 1}
                scale={scale}
                active={visible.has(i + 1)}
                mode={mode}
                onError={pageFailed}
              />
              <div className="pointer-events-none absolute inset-0 mix-blend-multiply" aria-hidden="true">
                {annotationsByPage.get(i + 1)?.map(({ annotation, rect, index }) => (
                  <span
                    key={`${annotation.id}-${index}`}
                    data-annotation={annotation.id}
                    style={annotationStyle(rect)}
                    className={cn(
                      "absolute rounded-[1px] bg-amber-300/55",
                      annotationTarget?.id === annotation.id && "ring-1 ring-amber-600",
                    )}
                  />
                ))}
              </div>
              {mode === "text" &&
                annotationsByPage.get(i + 1)?.map(
                  ({ annotation, rect, index }) =>
                    index === 0 &&
                    annotation.note && (
                      <Button
                        key={annotation.id}
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label={`查看第 ${i + 1} 页批注`}
                        className="absolute left-2 z-10 size-6 border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                        style={{ top: `${rect.y * 100}%` }}
                        data-note-id={annotation.id}
                        onClick={handleAnnotationClick}
                      >
                        <MessageSquare className="size-3.5" />
                      </Button>
                    ),
                )}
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
      {selectionError && (
        <p
          role="alert"
          className="absolute bottom-3 left-3 z-20 rounded border bg-popover p-2 text-xs text-destructive"
        >
          {selectionError}
        </p>
      )}
      {popover && (
        <PdfAnnotationControls
          key={popover.key}
          mark={{ quote: popover.quote, rectangles: popover.rectangles }}
          existing={popover.existing}
          allowSave={annotationsReady}
          anchor={popover.anchor}
          save={saveAnnotation}
          remove={removeAnnotation}
          close={() => {
            setPopover((current) => (current?.key === popover.key ? null : current));
            window.getSelection()?.removeAllRanges();
          }}
          ask={() => {
            onAsk(popover.quote);
            setPopover(null);
            window.getSelection()?.removeAllRanges();
          }}
        />
      )}
    </div>
  );
}

function pixelRatio(width: number, height: number) {
  return Math.min(
    window.devicePixelRatio || 1,
    2,
    Math.sqrt(8_000_000 / (width * height)),
    8192 / Math.max(width, height),
  );
}

function PageContent({
  pdf,
  pageNumber,
  scale,
  active,
  mode,
  onError,
  paragraph,
}: {
  paragraph: Paragraph | null;
  pdf: DocumentState;
  pageNumber: number;
  scale: number;
  active: boolean;
  mode: "text" | "image";
  onError: (number: number) => void;
}) {
  const [size, setSize] = useState(pdf.first);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [divs, setDivs] = useState<HTMLElement[]>([]);
  const [marks, setMarks] = useState<AnnotationRect[]>([]);
  useEffect(() => {
    const layer = layerRef.current;
    if (!paragraph || !active || !layer || mode !== "text") {
      setMarks([]);
      return;
    }
    const bounds = layer.getBoundingClientRect();
    const rects = paragraph.parts
      .filter((r) => r.page === pageNumber)
      .map((r) => {
        const node = divs[r.item]?.firstChild;
        if (!node || !layer.contains(node) || node.nodeType !== 3 || r.end > (node.textContent?.length ?? 0))
          return r;
        const range = document.createRange();
        range.setStart(node, r.start);
        range.setEnd(node, r.end);
        const b = range.getBoundingClientRect();
        if (!bounds.width || !bounds.height || !b.width || !b.height) return r;
        return {
          page: pageNumber,
          x: (b.left - bounds.left) / bounds.width,
          y: (b.top - bounds.top) / bounds.height,
          width: b.width / bounds.width,
          height: b.height / bounds.height,
        };
      });
    setMarks(rects);
  }, [paragraph, active, pageNumber, divs, mode, scale]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const layer = layerRef.current;
    if (!active || !canvas || !layer) return;
    let cancelled = false;
    let render: { cancel: () => void } | undefined;
    let textLayer: { cancel: () => void } | undefined;
    let cleanup: (() => void) | undefined;
    void (async () => {
      const page = await pdfTimeout(pdf.doc.getPage(pageNumber), "页面加载超时");
      if (cancelled) return;
      cleanup = () => page.cleanup();
      const viewport = page.getViewport({ scale });
      const { width, height } = viewport;
      setSize({ width: width / scale, height: height / scale });
      const ratio = pixelRatio(width, height);
      canvas.width = Math.max(1, Math.floor(width * ratio));
      canvas.height = Math.max(1, Math.floor(height * ratio));
      const task = page.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      render = task;
      await pdfTimeout(task.promise, "页面渲染超时");
      if (cancelled || mode !== "text") return;
      // An unavailable text layer should never hide a successfully painted page.
      try {
        layer.style.setProperty("--total-scale-factor", String(viewport.scale * viewport.userUnit));
        layer.style.setProperty("--scale-round-x", "1px");
        layer.style.setProperty("--scale-round-y", "1px");
        const source = await page.getTextContent();
        if (cancelled) return;
        const text = new pdf.lib.TextLayer({
          textContentSource: source,
          container: layer,
          viewport,
        });
        textLayer = text;
        await text.render();
        if (cancelled) return;
        const items = source.items.filter((item) => "str" in item);
        const widths = text.textDivs.map((span) => span.offsetWidth);
        text.textDivs.forEach((span, index) => {
          span.dataset.run = String(index);
          const item = items[index];
          if (item && widths[index] > 1 && item.width > 0 && !item.transform[1] && !page.rotate) {
            span.style.transform =
              "scaleX(" + (item.width * viewport.scale * viewport.userUnit) / widths[index] + ")";
          }
        });
        setDivs(text.textDivs);
      } catch (reason) {
        if (!cancelled) console.warn("[pdf-viewer] text layer unavailable", reason);
      }
    })().catch((reason) => {
      if (cancelled) return;
      console.warn("[pdf-viewer] render failed", reason);
      onError(pageNumber);
    });
    return () => {
      cancelled = true;
      render?.cancel();
      textLayer?.cancel();
      canvas.width = canvas.height = 0;
      layer.replaceChildren();
      setDivs([]);
      cleanup?.();
    };
  }, [active, pdf, pageNumber, scale, mode, onError]);

  return (
    <div style={{ width: size.width * scale, height: size.height * scale }}>
      {active && (
        <div key={`${scale}-${mode}`} className="h-full w-full">
          <canvas ref={canvasRef} className="block h-full w-full" />
          <div ref={layerRef} className="pdf-text-layer absolute inset-0" />
          {paragraph && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden mix-blend-multiply"
            >
              {marks.map((r, k) => (
                <span
                  key={k}
                  data-reading-mark={paragraph.id}
                  style={annotationStyle(r)}
                  className="absolute rounded-[1px] border-b border-primary/70 bg-primary/20"
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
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
      const ratio = pixelRatio(viewport.width, viewport.height);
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
