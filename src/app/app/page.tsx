"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { useSession, signOut } from "next-auth/react";
import hub from "./(hub)/hub.module.css";
import styles from "./workspace.module.css";
import { readPdfText } from "@/lib/pdf-client";
import { withRequestTimeout } from "@/lib/request-timeout";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Paragraph } from "@/lib/reader-layout";
import { useReadingIndex } from "@/hooks/use-reading-index";
import BilingualPanel from "@/components/bilingual-panel";
import PdfViewer from "@/components/pdf-viewer";
import { PdfAnnotationsPanel } from "@/components/pdf-annotation-controls";
import { usePaperAnnotations } from "@/hooks/use-paper-annotations";
import { useReadingProgress } from "@/hooks/use-reading-progress";
import { fetchFolderPdf } from "@/lib/reading-folder-client";
import { READER_HOME, paperLink } from "@/lib/reader-links";
import { KNOWLEDGE_PATH } from "@/lib/knowledge/shared";
import OutlinePanel, {
  type Outline,
  type OutlineChild,
  type OutlineSection,
} from "@/components/outline-panel";
import type { Figure, Citation } from "@/components/figure-chain";
import ChatPanel from "@/components/chat-panel";
import MindmapView from "@/components/mindmap-view";
import PaperImport from "@/components/paper-import";
import type { PaperBlock } from "@/lib/paper-structure";
import LLMSettingsDialog, {
  refreshLLMHeaders,
  refreshVisionHeaders,
  hasUserLLMConfig,
} from "@/components/llm-settings-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { hasPdfHeader, INVALID_PDF_MESSAGE, MAX_UPLOAD_BYTES } from "@/lib/pdf-upload";
import {
  Loader2,
  BookOpen,
  BookOpenText,
  FolderOpen,
  Upload,
  Info,
  LogOut,
  LogIn,
  Shield,
  FileText,
  Network,
  Settings2,
  AlertTriangle,
  X,
  Download,
  ChevronDown,
  FileCode2,
  Share2,
  Check,
  Gauge,
  Bot, Maximize2, Minimize2, Minus, PanelLeft,
} from "lucide-react";
import Link from "next/link";
import { exportAnalysisMarkdown, exportMindmapHtml } from "@/lib/export-utils";

type HighlightToken = {
  quote: string;
  keywords: string[];
  nonce: number;
};

type UploadStage = "idle" | "uploading" | "parsing" | "analyzing" | "done";

// ── Quota display types ────────────────────────────────────────────────
type QuotaActionKey = "chat" | "translate" | "vision";
type QuotaActionInfo = {
  label: string;
  count: number;
  limit: number;
  remaining: number;
};
type QuotaResponse = {
  isAdmin: boolean;
  actions: Record<QuotaActionKey, QuotaActionInfo>;
};

export default function Home() {
  const { data: session, status } = useSession();

  const importTrigger = useRef<HTMLButtonElement>(null);
  const [pdfError, setPdfError] = useState("");
  // Reset reader state only when the bytes change, not when an upload gets its ID.
  const [pdfFile, setPdfFile] = useState<{ data: ArrayBuffer; revision: number } | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [paperText, setPaperText] = useState<string>("");
  const [paperMarkdown, setPaperMarkdown] = useState<string | null>(null);
  const [paperBlocks, setPaperBlocks] = useState<PaperBlock[] | null>(null);
  const [paperId, setPaperId] = useState<string | null>(null);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const annotations = usePaperAnnotations(paperId, userId);
  const readingProgress = useReadingProgress(paperId, userId);
  const [annotationTarget, setAnnotationTarget] = useState<{ id: string; nonce: number } | null>(null);
  const [activeView, setActiveView] = useState<"pdf" | "mindmap">("pdf");
  const [rightTab, setRightTab] = useState("bilingual");
  const [doc,setDoc]=useState<PDFDocumentProxy|null>(null);
  const index=useReadingIndex(doc,paperBlocks);
  const [readingPage,setReadingPage]=useState(1);
  const [target,setTarget]=useState<{row:Paragraph;page:number;scroll:boolean}|null>(null);
  const [agent,setAgent]=useState<"closed"|"float"|"full">("closed");
  const [agentQuote,setAgentQuote]=useState("");
  const [modelVersion,setModelVersion]=useState(0);
  const [compact,setCompact]=useState(false);
  const [showOutline,setShowOutline]=useState(true);
  useEffect(()=>{
    const query=window.matchMedia("(max-width: 900px)");
    const update=()=>setCompact(query.matches);
    update();query.addEventListener("change",update);
    return ()=>query.removeEventListener("change",update);
  },[]);
  const askAgent=useCallback((quote:string)=>{
    setAgentQuote(quote);
    setAgent("float");
  },[]);
  const pickParagraph=useCallback((row:Paragraph,page:number,scroll=true)=>{
    setRightTab("bilingual");
    setActiveView("pdf");
    setReadingPage(page);
    setTarget({row,page,scroll});
    setAgent("closed");
  },[]);
  const [openingSavedPaper, setOpeningSavedPaper] = useState(false);

  const [outline, setOutline] = useState<Outline | null>(null);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [outlineError, setOutlineError] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<UploadStage>("idle");
  const [parseStatusText, setParseStatusText] = useState<string>("");


  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [highlightToken, setHighlightToken] = useState<HighlightToken | null>(null);
  // Direct page jump signal for PdfViewer — fires when user clicks
  // "跳到原图 p.N" on a figure card. Nonce makes the same page re-jumpable.
  const [jumpToPage, setJumpToPage] = useState<{ pageIndex: number; nonce: number } | null>(null);
  const [activeChildId, setActiveChildId] = useState<string | undefined>();

  // New 4-layer pipeline state: figures + citations + spine polling
  const [figures, setFigures] = useState<Figure[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [figuresLoading, setFiguresLoading] = useState(false);
  /**
   * Stage 2 progress state machine — drives the progress indicator inside
   * OutlinePanel's 论证主线 card.
   *
   * Lifecycle:
   *   idle      → (paper uploaded, PDF figure extraction done)
   *   extracting→ (Call A POST fired, waiting for first figures poll)
   *   call-a    → (figures exist but at least one has no `question` yet)
   *   spine     → (all figures have questions, argumentSpine still null)
   *   done      → (argumentSpine present)
   *   error     → (Call A POST returned non-2xx, or polling exhausted)
   */
  const [figuresStatus, setFiguresStatus] = useState<
    "idle" | "extracting" | "call-a" | "spine" | "done" | "error"
  >("idle");
  const [llmSettingsOpen, setLlmSettingsOpen] = useState(false);
  const [llmConfigured, setLlmConfigured] = useState(false);
  // Tracks whether the user has dismissed the "default DeepSeek" warning banner.
  // Persisted in localStorage so it stays dismissed across reloads. Resetting
  // is implicit: opening the settings dialog and saving a new config flips
  // `llmConfigured` true, which makes the banner condition false anyway.
  const [llmBannerDismissed, setLlmBannerDismissed] = useState(false);
  // Whether the 全文框架 panel is collapsed (only header visible). When
  // collapsed, the 原文段落导航 panel above automatically expands to fill
  // the freed vertical space.
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);

  // ── Share button state ─────────────────────────────────────────────────
  // When the user clicks "分享", we generate a URL with ?paperId=xxx and
  // copy it to the clipboard. We also push it to the browser address bar
  // so the user can see exactly what link they're sharing. The checkmark
  // icon shows for 2s to confirm.
  //
  // IMPORTANT: When the recipient opens this URL, they see ONLY this
  // paper's content (PDF + parsed text + analysis outline + figures).
  // They do NOT see the sharer's browsing history, chat messages, or
  // any other state — every visit to a shared URL starts a fresh React
  // session that loads only this paper from the server via /api/paper/[id].
  const [shareCopied, setShareCopied] = useState(false);

  // ── Quota display state ──────────────────────────────────────────────
  const [quota, setQuota] = useState<QuotaResponse | null>(null);
  const refreshQuota = useCallback(() => {
    fetch("/api/quota", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: QuotaResponse | null) => {
        if (data && data.actions) setQuota(data);
      })
      .catch(() => {
        // non-fatal — UI just stays hidden
      });
  }, []);
  const handleShare = useCallback(async () => {
    if (!paperId) return;
    try {
      const url = `${window.location.origin}/app?paperId=${paperId}`;
      console.log(`[share] generated URL: ${url}`);

      // Push the share URL into the address bar WITHOUT reloading the
      // page. This way:
      //   1. The user can see / copy the URL directly from the address bar
      //      (useful in WeChat in-app browser where clipboard API may be
      //      restricted).
      //   2. If the user reloads, the page reloads as a "shared paper"
      //      view (same as what the recipient will see).
      try {
        window.history.replaceState(null, "", url);
      } catch {
        /* ignore — some embed browsers block this */
      }

      // Try the modern clipboard API first; fall back to a hidden textarea
      // for older browsers / non-secure contexts (notably WeChat X5).
      let copied = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(url);
          copied = true;
        } catch {
          // Clipboard API may be blocked by embed browser — fall through
          // to execCommand fallback.
        }
      }
      if (!copied) {
        try {
          const ta = document.createElement("textarea");
          ta.value = url;
          ta.style.position = "fixed";
          ta.style.left = "-9999px";
          ta.style.top = "0";
          ta.setAttribute("readonly", "");
          document.body.appendChild(ta);
          ta.select();
          ta.setSelectionRange(0, url.length);
          document.execCommand("copy");
          document.body.removeChild(ta);
          copied = true;
        } catch {
          /* fall through to prompt */
        }
      }
      if (!copied) {
        // Last-resort: open a prompt with the URL so the user can
        // long-press → copy manually (common in WeChat).
        window.prompt("长按复制分享链接：", url);
      }
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch (e) {
      console.warn("[share] copy failed:", e);
      const url = `${window.location.origin}/app?paperId=${paperId}`;
      window.prompt("长按复制分享链接：", url);
    }
  }, [paperId]);


  // Snapshot model preferences after hydration and on save.
  // We expose this via a ref-like state so child ChatPanel can
  // pick it up. For simplicity we put headers into window-level var (the chat
  // panel reads LLM headers from the latest snapshot via a custom hook).
  const [llmHeaders, setLlmHeaders] = useState<Record<string, string>>({});
  const [visionHeaders, setVisionHeaders] = useState<Record<string, string>>({});


  // Browser-specific preferences are read after hydration.
  useEffect(() => {
    const tick=requestAnimationFrame(()=>{
      try {
        setLlmBannerDismissed(localStorage.getItem("medreader.llm.bannerDismissed") === "1");
      } catch { /* storage disabled */ }
      setLlmConfigured(hasUserLLMConfig());
      setLlmHeaders(refreshLLMHeaders());
      setVisionHeaders(refreshVisionHeaders());
    });
    return ()=>cancelAnimationFrame(tick);
  }, []);

  // ── Quota badge refresh ──────────────────────────────────────────────
  useEffect(() => {
    refreshQuota();
  }, [status, refreshQuota]);

  // Listen for "analysis updated" events — triggered by OutlinePanel's retry
  // button after a successful partial retry. We refresh the outline from the
  // server so the new content shows up.
  useEffect(() => {
    const handler = async () => {
      if (!paperId) return;
      try {
        const res = await fetch(`/api/analyze?paperId=${paperId}`);
        if (res.ok) {
          const data = await res.json();
          if (data.outline) {
            setOutline(data.outline as Outline);
          }
        }
      } catch (e) {
        console.warn("[analysis-updated] refresh failed:", e);
      }
    };
    window.addEventListener("medreader:analysis-updated", handler);
    return () => window.removeEventListener("medreader:analysis-updated", handler);
  }, [paperId]);

  async function analyzeSavedPaper() {
    if (!paperId || !paperText) return;

    setOutlineError(null);
    setOutlineLoading(true);
    setUploadStage("analyzing");
    try {
      const headers = { "Content-Type": "application/json", ...refreshLLMHeaders() };
      const response = await fetch("/api/analyze", {
        method: "POST", headers,
        body: JSON.stringify({ paperId, title: fileName, text: paperText, markdown: paperMarkdown || undefined, force: Boolean(outline) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setOutline(data.outline);
      setOutlineCollapsed(false);
      setOutlineLoading(false);
      setFiguresStatus("call-a");
      const figureResponse = await fetch("/api/figures", { method: "POST", headers, body: JSON.stringify({paperId, force: Boolean(outline)}) });
      const figureData = await figureResponse.json();
      if (!figureResponse.ok) throw new Error(figureData.error || `HTTP ${figureResponse.status}`);
      if (Array.isArray(figureData.figures)) setFigures(figureData.figures);
      const outlineResponse = await fetch(`/api/analyze?paperId=${paperId}`);
      if (outlineResponse.ok) {
        const updated = await outlineResponse.json();
        if (updated.outline) setOutline(updated.outline);
      }
      setFiguresStatus("done");
      setUploadStage("done");
    } catch (error) {
      setOutlineError(error instanceof Error ? error.message : String(error));
      setFiguresStatus("error");
      setUploadStage("done");
    } finally { setOutlineLoading(false); }
  }

  // ── Shared-paper URL loader ────────────────────────────────────────────
  // When the URL contains ?paperId=xxx (or ?p=xxx), treat it as a shared
  // paper: load the PDF binary + parsed content + analysis from the server
  // so the recipient can view everything without re-uploading.
  //
  // User request: "我分享给别人现在其他功能都是正常的就pdf渲染还是不对"
  // — when sharing, all features work EXCEPT the PDF preview, because the
  //   PdfViewer needs an ArrayBuffer that only the original uploader had.
  //   This loader fetches the PDF from /api/paper/[id]/pdf and feeds it to
  //   PdfViewer, restoring the PDF preview for shared-paper recipients.
  //
  // This runs once on mount. If the user later uploads their own PDF, the
  // normal onFile() flow takes over and overwrites the shared state.
  const savedRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    // Only run in the browser — server-side this is a no-op.
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const sharedId = params.get("paperId") || params.get("p");
    const annotationId = params.get("annotationId");
    const sourcePage = Number(params.get("page"));
    console.log(`[shared] mount, URL paperId param = ${sharedId ? `"${sharedId}"` : "(none)"}`);
    if (!sharedId) {
      // No paperId in URL → this is a fresh visit, show the empty state
      // (NOT a previous user's state). The empty state is "点击导入 PDF".
      console.log("[shared] no paperId → showing empty homepage (fresh visit)");
      return;
    }

    const controller = new AbortController();
    savedRequest.current = controller;
    const { signal } = controller;
    const endpoint = `/api/paper/${encodeURIComponent(sharedId)}`;
    queueMicrotask(()=>{ if(!signal.aborted) setOpeningSavedPaper(true); });
    console.log(`[shared] loading paper ${sharedId} from server`);

    (async () => {
      const t0 = performance.now();
      try {
        let paperData = await withRequestTimeout(signal, 30_000, async requestSignal => {
          const response = await fetch(endpoint, { signal: requestSignal });
          if (!response.ok) throw new Error(response.status === 401 ? "请重新登录" : "未找到该文献");
          return response.json();
        });
        if (signal.aborted) return;
        setPaperId(sharedId);
        setFileName(paperData.title || "shared-paper.pdf");

        // Start the original before waiting for OCR, block extraction or analysis.
        try {
          const pdfBuf = await withRequestTimeout(signal, 60_000, async requestSignal => {
            const response = await fetch(endpoint + "/pdf", { signal: requestSignal });
            if (response.status === 404) throw new Error("找不到原始 PDF，请检查本机文献副本或重新导入");
            if (response.status === 401) throw new Error("登录已过期，请重新登录");
            if (!response.ok) throw new Error(`原文下载失败 (HTTP ${response.status})`);
            const data = await response.arrayBuffer();
            if (!hasPdfHeader(new Uint8Array(data))) throw new Error(INVALID_PDF_MESSAGE);
            return data;
          });
          if (signal.aborted) return;
          setPdfFile({ data: pdfBuf, revision: 1 });
          if (annotationId) {
            setAnnotationTarget({ id: annotationId, nonce: Date.now() });
            setRightTab("annotations");
          }
          if (Number.isSafeInteger(sourcePage) && sourcePage > 0) {
            setJumpToPage({ pageIndex: sourcePage, nonce: Date.now() });
          }
        } catch (error) {
          if (signal.aborted) return;
          setPdfError(error instanceof Error ? error.message : "原文下载失败");
        }
        const parseDeadline = Date.now() + 20 * 60 * 1000;
        while (paperData.parseStatus === "pending" && Date.now() < parseDeadline) {
          setOpeningSavedPaper(false);
          setUploadStage("parsing");
          setParseStatusText(paperData.parseMessage || "正在恢复解析任务…");
          await new Promise(resolve => setTimeout(resolve, 2000));
          if (signal.aborted) return;
          const statusRes = await fetch(endpoint, { signal });
          if (statusRes.ok) paperData = await statusRes.json();
          if (signal.aborted) return;
        }
        if (paperData.parseStatus !== "done") {
          setOutlineError(paperData.parseMessage || "正文提取未完成，可继续查看 PDF 原文");
          setUploadStage("idle");
          setParseStatusText("");
          return;
        }
        setOpeningSavedPaper(true);
        setUploadStage("idle");
        console.log(`[shared] paper metadata loaded: title="${paperData.title}", hasMarkdown=${!!paperData.markdown}, hasBlocks=${!!paperData.blocks}`);

        setParseNotice(paperData.parseMessage?.includes("本地") ? paperData.parseMessage : null);
        setPaperText(paperData.parsedText || "");
        setPaperMarkdown(paperData.markdown || null);
        setPaperBlocks(paperData.blocks || null);
        // Citations are returned by /api/paper/[id] as `citations` (already
        // parsed from citationsJson). Set them here so the figure chain can
        // use them for panel-chip click jumps.
        if (Array.isArray(paperData.citations)) {
          setCitations(paperData.citations as Citation[]);
        }
        // Fetch the analysis outline
        try {
          const analyzeRes = await fetch(`/api/analyze?paperId=${encodeURIComponent(sharedId)}`, { signal });
          if (analyzeRes.ok) {
            const analyzeData = await analyzeRes.json();
            if (signal.aborted) return;
            if (analyzeData.outline) {
              setOutline(analyzeData.outline as Outline);
            }
          }
        } catch (e) {
          console.warn("[shared] analyze fetch failed:", e);
        }

        // Fetch figures (Call A result) — if figures exist, mark status as done
        try {
          const figRes = await fetch(`/api/figures?paperId=${encodeURIComponent(sharedId)}`, { signal });
          if (figRes.ok) {
            const figData = await figRes.json();
            if (signal.aborted) return;
            if (Array.isArray(figData.figures)) {
              setFigures(figData.figures);
              if (figData.figures.length > 0) {
                setFiguresStatus("done");
              } else {
                setFiguresStatus("idle");
              }
            }
          }
        } catch (e) {
          console.warn("[shared] figures fetch failed:", e);
        }

        if (signal.aborted) return;
        setUploadStage("done");
        setParseStatusText("");
        console.log(`[shared] done in ${Math.round(performance.now() - t0)}ms — paper "${paperData.title}" is now visible to the recipient`);
      } catch (e) {
        if (signal.aborted) return;
        console.error("[shared] load failed:", e);
        setOutlineError(e instanceof Error ? `打开论文失败：${e.message}` : "打开论文失败");
        setUploadStage("idle");
        setParseStatusText("");
      } finally {
        if (!signal.aborted) setOpeningSavedPaper(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const dismissLlmBanner = useCallback(() => {
    setLlmBannerDismissed(true);
    try {
      localStorage.setItem("medreader.llm.bannerDismissed", "1");
    } catch {
      // ignore
    }
  }, []);

  const onFile = useCallback(
    async (file: File) => {
      if (!file) return;
      if (!file.name.toLowerCase().endsWith(".pdf")) {
        alert("目前仅支持 PDF 格式");
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        alert(
          `文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），单文件上限 50 MB。请拆分或压缩后上传。`
        );
        return;
      }
      const buf = await file.arrayBuffer();
      if (!hasPdfHeader(new Uint8Array(buf))) {
        alert(INVALID_PDF_MESSAGE);
        return;
      }
      savedRequest.current?.abort();
      setOpeningSavedPaper(false);
      setPdfError("");
      setPdfFile(previous => ({ data: buf, revision: (previous?.revision ?? 0) + 1 }));
      setFileName(file.name);
      setPaperId(null);
      setPaperText("");
      setAnnotationTarget(null);
      setOutline(null);
      setOutlineError(null);
      setAgent("closed");
      setAgentQuote("");
      setRightTab("bilingual");
      setReadingPage(1);
      setTarget(null);
      setJumpToPage(null);
      setParseNotice(null);
      setHighlightToken(null);
      setAttachedImage(null);
      setActiveChildId(undefined);
      setPaperMarkdown(null);
      setPaperBlocks(null);
      // Reset Stage 2 state for the new upload
      setFigures([]);
      setCitations([]);
      setFiguresStatus("idle");
      setFiguresLoading(false);
      // Left panel: 全文框架 starts (and stays) expanded so the user can
      // see the "正在解析 PDF" / "Agent 正在分析" progress indicator.
      // It no longer auto-collapses after Stage 1 results arrive — user
      // can manually collapse via the ChevronRight in the panel header.
      setOutlineCollapsed(false);
      setActiveView("pdf");
      setUploadStage("uploading");
      setParseStatusText("上传中…");

      let serverPaperId: string | null = null;
      let serverParsedText: string | null = null;
      let serverMarkdown: string | null = null;
      let serverBlocks: PaperBlock[] | null = null;
      try {
        const fd = new FormData();
        fd.append("file", file);
        const upRes = await fetch("/api/upload", { method: "POST", body: fd });
        if (upRes.status === 401) {
          const j = await upRes.json().catch(() => ({}));
          // Session expired mid-session — bounce to login.
          window.location.replace(`/login?callbackUrl=${encodeURIComponent("/app")}`);
          throw new Error(j.error || "请先登录");
        }
        if (upRes.status === 413) {
          const j = await upRes.json().catch(() => ({}));
          throw new Error(j.error || "文件过大（上限 50 MB），请拆分或压缩后上传");
        }
        if (!upRes.ok) {
          const j = await upRes.json().catch(() => ({}));
          throw new Error(j.error || `Upload failed HTTP ${upRes.status}`);
        }
        const upData = await upRes.json();
        if (upData.reused) {
          // The reader loads saved papers on mount, including existing annotations.
          window.location.assign(paperLink(upData.paperId));
          return;
        }
        serverPaperId = upData.paperId;
        setPaperId(upData.paperId);
        window.history.replaceState(null, "", `/app?paperId=${encodeURIComponent(upData.paperId)}`);
        setUploadStage("parsing");
        setParseStatusText("正在本地提取段落和图表…");

        // Poll for parse status
        let pollTimeoutReached = true;
        let pollLastError: string | null = null;
        for (let i = 0; i < 600; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          let sRes: Response;
          try {
            sRes = await fetch(`/api/paper/${upData.paperId}`);
          } catch (netErr) {
            // 网络抖包或服务重启——记下来，但不中断轮询
            pollLastError = `网络错误：${netErr instanceof Error ? netErr.message : String(netErr)}`;
            if (i % 5 === 0) {
              setParseStatusText(`解析中…（已等 ${(i + 1) * 2}s· 重连中）`);
            }
            continue;
          }
          if (!sRes.ok) {
            // 5xx / 4xx——同样记下来不中断，后台解析可能仍在走
            pollLastError = `HTTP ${sRes.status}`;
            if (i % 5 === 0) {
              setParseStatusText(`解析中…（已等 ${(i + 1) * 2}s· 状态查询 ${sRes.status}）`);
            }
            continue;
          }
          const sData = await sRes.json();
          if (sData.parseStatus === "done") {
            setParseNotice(sData.parseMessage?.includes("本地") ? sData.parseMessage : null);
            serverParsedText = sData.parsedText;
            serverMarkdown = sData.markdown;
            serverBlocks = sData.blocks;
            if(Array.isArray(sData.citations)) setCitations(sData.citations);
            pollTimeoutReached = false;
            break;
          }
          if (sData.parseStatus === "error") {
            pollTimeoutReached = false;
            throw new Error(sData.parseMessage || "未提取到正文，仍可阅读 PDF 原文");
          }
          pollLastError = null;
          if (i % 5 === 0) {
            setParseStatusText(`${sData.parseMessage || "正在解析 PDF"}…（已等 ${(i + 1) * 2}s）`);
          }
        }
        if (pollTimeoutReached) {
          // Local parsing and indexing have not finished within 20 minutes.
          throw new Error(
            `PDF 解析超时（20 分钟未返回结果）。${
              pollLastError ? `最后状态：${pollLastError}。` : ""
            }请重试，或刷新后从历史记录中查看。`
          );
        }
      } catch (e) {
        setOutlineError(e instanceof Error ? e.message : String(e));
        setUploadStage("idle");
        setParseStatusText("");
        return;
      }

      // Use server-parsed content if available; otherwise client extraction
      let full = "";
      if (serverParsedText || serverBlocks?.length) {
        full = serverParsedText || "";
      } else {
        try {
          full = await readPdfText(buf);
        } catch (e) {
          // ignore; we'll still try analyze with empty text
        }
      }

      // Progressive: set plain text + markdown/blocks as soon as they're available.
      setPaperText(full);
      setPaperMarkdown(serverMarkdown);
      setPaperBlocks(serverBlocks);
      setParseStatusText("");

      // Keep the PDF and reading position. Expensive analysis stays on the
      // explicit 生成分析 action; already-extracted figures do not require a model.
      if (serverPaperId) {
        try {
          const response=await fetch("/api/figures?paperId="+encodeURIComponent(serverPaperId));
          if(response.ok) {
            const data=await response.json();
            if(Array.isArray(data.figures)) setFigures(data.figures);
          }
        } catch { /* PDF and translations remain available */ }
      }
      setUploadStage("done");
    },
    []
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const source = params.get("source");
    if (!source || params.has("paperId") || params.has("p")) return;

    const controller = new AbortController();
    queueMicrotask(()=>{if(!controller.signal.aborted) setOpeningSavedPaper(true);});
    withRequestTimeout(controller.signal, 30_000, signal => fetchFolderPdf(source, signal))
      .then((result) => {
        if (controller.signal.aborted) return;
        if ("paperId" in result) window.location.replace(paperLink(result.paperId));
        else void onFile(result.file).catch((error) => setOutlineError(error instanceof Error ? error.message : "无法打开该 PDF"));
      })
      .catch((error) => {
        if (!controller.signal.aborted) setOutlineError(error instanceof Error ? error.message : "无法打开该 PDF");
      })
      .finally(() => {
        if (!controller.signal.aborted) setOpeningSavedPaper(false);
      });
    return () => controller.abort();
  }, [onFile]);

  const jumpToSourcePage = useCallback((page: number) => {
    setActiveView("pdf");
    setTarget(null);
    setHighlightToken(null);
    setAgent("closed");
    setReadingPage(page);
    setJumpToPage((last) => ({ pageIndex: page, nonce: (last?.nonce ?? 0) + 1 }));
  }, []);

  const onImageSelect = useCallback((b64: string) => {
    setAgentQuote("");
    setAttachedImage(b64);
    setAgent("float");
  }, []);

  const onChildClick = useCallback((child: OutlineChild, _section: OutlineSection) => {
    setActiveChildId(child.id);
    setTarget(null);
    setActiveView("pdf");
    setHighlightToken({ quote: child.quote || "", keywords: child.keywords || [], nonce: Date.now() });
  }, []);

  const stageLabel: Record<UploadStage, string> = {
    idle: "",
    uploading: "上传中…",
    parsing: "正在解析 PDF…",
    analyzing: "AI 分析中…",
    done: "分析完成",
  };

  const isBusy = openingSavedPaper || outlineLoading || uploadStage === "uploading" || uploadStage === "parsing";

  return (
    <div className={cn(hub.shell, styles.workspace, "h-dvh w-full flex flex-col overflow-hidden")}>
      {/* Header */}
      <header className={cn(styles.header, "flex shrink-0 flex-nowrap items-center gap-2 overflow-x-auto px-3 py-2 md:flex-wrap md:overflow-visible xl:gap-3")}>
        <Link href={READER_HOME} aria-label="返回阅读首页" className="flex items-center gap-2">
          <div className="size-8 rounded-lg bg-white/15 ring-1 ring-inset ring-white/20 flex items-center justify-center">
            <BookOpen className="h-4 w-4 text-white" />
          </div>
          <span className="font-semibold text-[15px] tracking-tight">MedReader</span>
          <span className="text-xs border-l border-white/30 pl-2.5 ml-1 hidden lg:inline">
            阅读工作台
          </span>
        </Link>

        <div className="flex-1" />

        <Button asChild variant="ghost" size="sm" className="h-8 gap-1.5 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15">
          <Link href={KNOWLEDGE_PATH} aria-label="打开知识库" target="_blank" rel="noopener">
            <BookOpen className="size-3.5" /> <span className="hidden sm:inline">知识库</span>
          </Link>
        </Button>

        {/* Upload stage indicator */}
        {(openingSavedPaper || (uploadStage !== "idle" && uploadStage !== "done")) && (
          <span className="text-[11px] opacity-90 flex items-center gap-1.5 mr-2">
            <Loader2 className="h-3 w-3 animate-spin" />
            {openingSavedPaper ? "正在打开已保存的论文…" : stageLabel[uploadStage]}
          </span>
        )}

        {/* LLM settings button + warning if not configured */}
        <Button
          variant="ghost"
          size="sm"
          className={
            "h-8 gap-1.5 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15 " +
            (!llmConfigured ? "ring-1 ring-amber-300/60" : "")
          }
          onClick={() => setLlmSettingsOpen(true)}
          title="LLM 模型设置"
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span className="text-xs hidden sm:inline">模型设置</span>
          {!llmConfigured && (
            <AlertTriangle className="h-3 w-3 text-amber-300" />
          )}
        </Button>

        <PaperImport triggerRef={importTrigger} busy={isBusy} signedIn={status === "authenticated"} onImport={onFile} />

        {paperId && userId && <Button
          variant="secondary" size="sm" className="h-8 gap-1.5"
          aria-pressed={readingProgress.read} disabled={readingProgress.saving}
          title={readingProgress.read ? "改为在读" : "标为已读"}
          onClick={() => readingProgress.toggle().catch((error) => setOutlineError(error.message))}
        >
          {readingProgress.read && <Check className="size-3.5" />}
          {readingProgress.read ? "已读" : "标为已读"}
        </Button>}

        {paperId && paperText && (
          <Button onClick={analyzeSavedPaper} size="sm" variant="secondary" disabled={isBusy} className="h-8">
            {outline ? "重新分析" : "生成分析"}
          </Button>
        )}

        {/* Download dropdown — placed right next to the import button.
            Disabled until the analysis outline is ready. Two export options:
            1) Markdown 智能分析版本 (structured .md with 4-layer analysis +
               figure captions + 限制/机会 pairs)
            2) HTML 思维导图 (standalone self-contained .html file that
               renders the 4 sections as poster-style cards)
            Both files are generated client-side and download instantly. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              variant="secondary"
              className="h-8 gap-1.5"
              disabled={!outline}
              title={outline ? "下载分析结果" : "需先完成智能分析"}
            >
              <Download className="h-3.5 w-3.5" />
              下载
              <ChevronDown className="h-3 w-3 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem
              disabled={!outline}
              onClick={() => outline && exportAnalysisMarkdown(outline, figures)}
              className="gap-2 cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5 flex-shrink-0" />
              <div className="flex flex-col">
                <span className="text-[12px] font-medium">智能分析版本</span>
                <span className="text-[10px] text-muted-foreground">
                  Markdown · 4 层结构 + 图注
                </span>
              </div>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!outline}
              onClick={() => outline && exportMindmapHtml(outline, figures)}
              className="gap-2 cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5 flex-shrink-0" />
              <div className="flex flex-col">
                <span className="text-[12px] font-medium">HTML 思维导图</span>
                <span className="text-[10px] text-muted-foreground">
                  独立网页 · 可打印为 PDF
                </span>
              </div>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Share button — generates a URL with ?paperId=xxx that the
            recipient can open to view the same paper + analysis + PDF.
            Disabled until a paper is loaded (paperId is set).
            User request: "我分享给别人现在其他功能都是正常的就pdf渲染还是不对"
            — this button + the /api/paper/[id]/pdf route together restore
            the PDF preview for shared-paper recipients. */}
        <Button
          size="sm"
          variant="secondary"
          className="h-8 gap-1.5"
          disabled={!paperId}
          onClick={handleShare}
          title={paperId ? "复制分享链接" : "需先导入或加载一份论文"}
        >
          {shareCopied ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <Share2 className="h-3.5 w-3.5" />
          )}
          {shareCopied ? "已复制" : "分享"}
        </Button>

        {/* Quota badge — shows the user's remaining daily quota.
            Hidden entirely if /api/quota hasn't returned yet (or errored),
            so we never show a misleading 0/0. Admins get an "不限量" pill
            and the dropdown still lists the configured limits for
            transparency. */}
        {quota && (
          <DropdownMenu onOpenChange={(open) => { if (open) refreshQuota(); }}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15"
                title="今日 AI 额度（每日 00:00 UTC+8 重置）"
              >
                <Gauge className="h-3.5 w-3.5" />
                {quota.isAdmin ? (
                  <span className="text-[11px] font-medium">不限量</span>
                ) : (
                  <span className="text-[11px]">AI 额度</span>
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <div className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground flex items-center justify-between">
                <span>今日用量</span>
                <span className="text-[10px] opacity-80">00:00 (UTC+8) 重置</span>
              </div>
              {quota.isAdmin && (
                <div className="mx-2 mb-1 px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] flex items-center gap-1.5">
                  <Shield className="h-3 w-3" />
                  管理员账号 · 不受额度限制
                </div>
              )}
              {(Object.keys(quota.actions) as QuotaActionKey[]).map((k) => {
                const a = quota.actions[k];
                const pct = a.limit > 0 ? Math.min(100, (a.count / a.limit) * 100) : 0;
                const exhausted = !quota.isAdmin && a.count >= a.limit;
                return (
                  <div key={k} className="px-2 py-1.5">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-medium">{a.label}</span>
                      <span
                        className={cn(
                          "tabular-nums",
                          exhausted
                            ? "text-red-600 dark:text-red-400 font-semibold"
                            : "text-muted-foreground"
                        )}
                      >
                        {quota.isAdmin ? (
                          <span className="text-emerald-600 dark:text-emerald-400">不限量</span>
                        ) : (
                          <>
                            {a.count} / {a.limit}
                            {a.remaining > 0 && (
                              <span className="ml-1 opacity-70">（剩 {a.remaining}）</span>
                            )}
                          </>
                        )}
                      </span>
                    </div>
                    {!quota.isAdmin && (
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            exhausted
                              ? "bg-red-500"
                              : pct > 70
                              ? "bg-amber-500"
                              : "bg-emerald-500"
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Auth area */}
        {status === "loading" ? (
          <Loader2 className="h-4 w-4 animate-spin opacity-70" />
        ) : session?.user ? (
          <div className="flex items-center gap-2 ml-2">
            {(session.user as any).role === "admin" && (
              <Link href="/admin">
                <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15">
                  <Shield className="h-3.5 w-3.5" />
                  管理
                </Button>
              </Link>
            )}
            <span className="text-xs opacity-90 max-w-[120px] truncate">
              已登录
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15"
              onClick={() => signOut({ callbackUrl: "/login" })}
              title="登出"
            >
              <LogOut className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <Link href="/login" className="ml-2">
            <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15">
              <LogIn className="h-3.5 w-3.5" />
              登录
            </Button>
          </Link>
        )}
      </header>

      {/* LLM not-configured banner — dismissible */}
      {!llmConfigured && !llmBannerDismissed && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-[11px] px-4 py-1.5 flex items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
          <span className="flex-1">
            当前使用服务端默认 DeepSeek 配置。如需更换 LLM（OpenAI / 智谱 / Moonshot / 自定义 OpenAI 兼容端点），
            请点击右上角「模型设置」。
          </span>
          <button
            onClick={dismissLlmBanner}
            title="不再提示"
            className="flex-shrink-0 p-1 rounded hover:bg-amber-200/60 dark:hover:bg-amber-800/40 transition-colors"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {parseNotice?.includes("核对") && (
        <div className="px-4 py-2 text-xs bg-amber-50 text-amber-900 border-b border-amber-200">
          {parseNotice}
        </div>
      )}

      {/* 5-panel resizable layout */}
      <div className={cn(styles.panels, "flex-1 min-h-0")}>
        <PanelGroup direction={compact?"vertical":"horizontal"} autoSaveId={compact?"reader-mobile-v":showOutline?"reader-with-outline":"reader-focus"}>
          {!compact && showOutline && <Panel id="outline" order={1} defaultSize={18} minSize={14} collapsible={false}>
            <div className="h-full border-r bg-card flex flex-col">
              <div
                className={cn(
                  "min-h-0",
                  outlineCollapsed && outline ? "flex-shrink-0" : "flex-1 overflow-hidden"
                )}
              >
                {!outline && index.pages.length>0 && !outlineLoading ? (
                  <nav aria-label="文献页码" className="flex h-full min-h-0 flex-col">
                    <div className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">
                      <BookOpenText className="size-4 text-[var(--hub-accent)]"/>原文导航
                      <span className="ml-auto text-xs font-normal text-muted-foreground">{index.count} 页</span>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-2">
                      {index.pages.map(({page,paragraphs,quality})=>{
                        const first=paragraphs.find(s=>!s.secondary && s.pages[0]===page && s.text.length>=24);
                        return <button key={page} type="button" aria-current={readingPage===page?"page":undefined}
                          className={cn("mb-1 flex w-full items-start gap-2.5 rounded-lg px-2 py-2.5 text-left text-xs hover:bg-muted",readingPage===page && "bg-[var(--hub-highlight)] text-[var(--hub-accent)]")}
                          onClick={()=>jumpToSourcePage(page)}>
                          <span className="mt-0.5 font-mono text-muted-foreground">{String(page).padStart(2,"0")}</span>
                          <span className="line-clamp-2 leading-relaxed">{first?.text || (quality==="image"?"图像页":"第 "+page+" 页")}</span>
                        </button>;
                      })}
                    </div>
                    {paperText && <div className="border-t p-3"><Button size="sm" variant="outline" className="w-full" disabled={isBusy} onClick={analyzeSavedPaper}>生成全文框架</Button></div>}
                  </nav>
                ) : <OutlinePanel
                  outline={outline}
                  loading={outlineLoading}
                  onChildClick={onChildClick}
                  activeChildId={activeChildId}
                  collapsed={outlineCollapsed}
                  onCollapsedChange={setOutlineCollapsed}
                  paperId={paperId}
                  figures={figures}
                  citations={citations}
                  figuresStatus={figuresStatus}
                  uploadStage={uploadStage}
                  parseStatusText={parseStatusText}
                  llmHeaders={llmHeaders}
                  onAskImage={onImageSelect}
                  onPanelChipClick={(quote, pageIndex) => {
                    if (pageIndex > 0) jumpToSourcePage(pageIndex);
                    else setActiveView("pdf");
                    if (quote) setHighlightToken({ quote, keywords: [], nonce: Date.now() });
                  }}
                  onJumpToPage={jumpToSourcePage}
                />}
              </div>
            </div>
          </Panel>}
          {!compact && showOutline && <PanelResizeHandle className="resize-handle-h" />}

          <Panel id="source" order={2} defaultSize={compact?46:showOutline?50:60} minSize={30}>
            <div className="h-full flex flex-col bg-muted/30">
              <Tabs
                value={activeView}
                onValueChange={(v) => setActiveView(v === "mindmap" ? "mindmap" : "pdf")}
                className="flex-1 flex flex-col min-h-0 gap-0"
              >
                <div className="border-b bg-[var(--hub-surface)] px-3 py-1.5 flex items-center gap-2 overflow-x-auto">
                  {!compact && <Button size="icon" variant="ghost" className="size-7 shrink-0" aria-label={showOutline?"收起大纲":"展开大纲"} onClick={()=>setShowOutline(v=>!v)}><PanelLeft className="size-4"/></Button>}
                  <TabsList className="h-8">
                    <TabsTrigger value="pdf" className="text-xs gap-1.5 h-7">
                      <FileText className="h-3.5 w-3.5" />
                      原文 PDF
                    </TabsTrigger>
                    <TabsTrigger value="mindmap" className="text-xs gap-1.5 h-7">
                      <Network className="h-3.5 w-3.5" />
                      思维导图
                    </TabsTrigger>
                  </TabsList>
                  {/* Display the real paper title (extracted from the PDF
                      during parsing) when available. Fall back to the filename
                      only while the paper is still being parsed or if title
                      extraction failed. */}
                  {(outline?.title || fileName) && (
                    <span
                      className="text-[11px] text-muted-foreground truncate max-w-[360px]"
                      title={outline?.title || fileName}
                    >
                      {outline?.title || fileName}
                    </span>
                  )}
                </div>

                <TabsContent
                  value="pdf" forceMount
                  className="flex-1 mt-0 min-h-0 data-[state=inactive]:hidden"
                >
                  {pdfError && !pdfFile ? (
                    <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-sm">
                      <p>{pdfError}</p>
                      <Button variant="outline" onClick={() => window.location.reload()}>重试打开原文</Button>
                    </div>
                  ) : !pdfFile && !paperId && !fileName && !isBusy ? (
                    <div className="h-full overflow-auto bg-[var(--hub-background)] p-3 lg:p-5">
                      <section className={cn(hub.workbench, styles.welcome)} aria-labelledby="start-reading">
                        <div className="relative z-10 flex flex-col items-center px-4 py-8 text-center">
                          <div className={styles.book} aria-hidden="true">
                            <BookOpenText className="size-10" strokeWidth={1.45} />
                          </div>
                          <h1 id="start-reading" className="font-serif-cn mt-6 text-2xl font-semibold tracking-wide lg:text-3xl">开始阅读</h1>
                          <p className="mt-2 text-sm leading-6 text-[var(--hub-secondary)]">打开一篇文献，对照原文查看解析、翻译和批注。</p>
                          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                            <Button className="h-11 rounded-full bg-[var(--hub-accent-fill)] text-[var(--hub-on-accent)] shadow-md hover:bg-[var(--hub-accent-fill)] hover:shadow-lg has-[>svg]:px-6" onClick={() => importTrigger.current?.click()}>
                              <Upload aria-hidden="true" />导入 PDF
                            </Button>
                            <Button asChild variant="outline" className="h-11 rounded-full border-[var(--hub-border)] bg-[var(--hub-surface)] text-[var(--hub-accent)] hover:bg-[var(--hub-highlight)] has-[>svg]:px-5">
                              <Link href="/app/library"><FolderOpen aria-hidden="true" />打开文献库</Link>
                            </Button>
                          </div>
                        </div>
                      </section>
                    </div>
                  ) : (
                    <PdfViewer
                      key={pdfFile?.revision}
                      paperId={paperId}
                      fileData={pdfFile?.data ?? null}
                      fileName={fileName}
                      onDocument={setDoc}
                      readingPages={index.pages}
                      paragraph={rightTab==="bilingual"?target:null}
                      onReadingPage={setReadingPage}
                      onParagraph={(row,n)=>pickParagraph(row,n,false)}
                      onAsk={askAgent}
                      onImageSelect={onImageSelect}
                      highlightToken={highlightToken}
                      jumpToPage={jumpToPage}
                      annotations={annotations.items}
                      annotationsReady={annotations.ready}
                      saveAnnotation={annotations.save}
                      removeAnnotation={annotations.remove}
                      annotationTarget={annotationTarget}
                    />
                  )}
                </TabsContent>

                <TabsContent
                  value="mindmap"
                  className="flex-1 mt-0 min-h-0 data-[state=inactive]:hidden"
                >
                  <MindmapView
                    outline={outline}
                    figures={figures}
                    onChildClick={onChildClick}
                    onFigureClick={(figureLabel) => {
                      const figure = figures.find((f) => f.label === figureLabel);
                      if (figure?.pageIndex && figure.pageIndex > 0) jumpToSourcePage(figure.pageIndex);
                      else setActiveView("pdf");
                    }}
                  />
                </TabsContent>

              </Tabs>
            </div>
          </Panel>
          <PanelResizeHandle className={compact?"resize-handle-v":"resize-handle-h"} />

          {/* Translation stays mounted while the floating Agent is open. */}
          <Panel id="tools" order={3} defaultSize={compact?54:showOutline?32:40} minSize={compact?28:25}>
            <div className="relative flex h-full min-h-0 flex-col bg-card">
                <Tabs value={rightTab} onValueChange={v=>{setRightTab(v);setAgent("closed");}} className="flex min-h-0 flex-1 flex-col gap-0 bg-card">
                  <div className="shrink-0 border-b bg-[var(--hub-surface)] px-2 py-1.5">
                    <TabsList className="h-8" aria-label="阅读工具">
                      <TabsTrigger value="bilingual" className="px-3 text-xs">段落对照</TabsTrigger>
                      <TabsTrigger value="annotations" className="px-3 text-xs">标注</TabsTrigger>
                    </TabsList>
                  </div>
                  <TabsContent forceMount value="bilingual" className="min-h-0 flex-1 data-[state=inactive]:hidden">
                    <BilingualPanel key={[userId,paperId,pdfFile?.revision,modelVersion].join("/")}
                      paperId={paperId} headers={llmHeaders} {...index} page={readingPage}
                      active={target?.row || null} onLocate={pickParagraph} onPage={jumpToSourcePage}
                      onAsk={askAgent} onSettings={()=>setLlmSettingsOpen(true)} />
                  </TabsContent>
                  <TabsContent value="annotations" className="min-h-0 flex-1">
                    <PdfAnnotationsPanel
                      items={annotations.items}
                      loading={annotations.loading}
                      error={annotations.error}
                      retry={annotations.retry}
                      activeId={annotationTarget?.id}
                      onJump={(annotation) => {
                        setActiveView("pdf");
                        setAnnotationTarget({ id: annotation.id, nonce: Date.now() });
                      }}
                    />
                  </TabsContent>
                </Tabs>
              <div className="flex shrink-0 items-center justify-end border-t bg-card px-3 py-2">
                <Button className="h-9 gap-2 rounded-full bg-[var(--hub-accent-fill)] px-4 text-[var(--hub-on-accent)] shadow-md hover:bg-[var(--hub-accent-fill)] hover:brightness-110"
                  onClick={()=>setAgent("float")} aria-expanded={agent!=="closed"}><Bot className="size-4"/>Agent 提问</Button>
              </div>
              <aside aria-label="Agent 对话" className={cn("absolute z-20 flex flex-col overflow-hidden border bg-card shadow-2xl",
                agent==="closed"?"hidden":agent==="full" || compact?"inset-0":"inset-x-2 bottom-2 h-[min(65%,580px)] min-h-[260px] rounded-2xl")}>
                <div className="absolute right-2 top-1.5 z-10 flex gap-1">
                  {!compact && <Button size="icon" variant="ghost" className="size-7" aria-label={agent==="full"?"还原提问窗":"展开提问窗"}
                    onClick={()=>setAgent(agent==="full"?"float":"full")}>{agent==="full"?<Minimize2/>:<Maximize2/>}</Button>}
                  <Button size="icon" variant="ghost" className="size-7" aria-label="收起提问窗" onClick={()=>setAgent("closed")}><Minus/></Button>
                </div>
                <ChatPanel key={pdfFile?.revision}
                    onClearQuote={()=>setAgentQuote("")}
                    attachedImage={attachedImage}
                    onClearAttachedImage={() => setAttachedImage(null)}
                    selectedText={agentQuote}
                    paperMarkdown={paperMarkdown || undefined}
                    paperText={paperText || undefined}
                    paperId={paperId}
                    onJumpToPage={jumpToSourcePage}
                    llmHeaders={llmHeaders}
                    visionHeaders={visionHeaders}
                  />
              </aside>
            </div>
          </Panel>
        </PanelGroup>
      </div>

      {/* Outline error toast */}
      {outlineError && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[600px]">
          <div className="bg-destructive/10 border border-destructive/30 text-destructive text-xs px-4 py-2.5 rounded-md shadow-lg flex items-center gap-2">
            <Info className="h-3.5 w-3.5 flex-shrink-0" />
            <span>{outlineError}</span>
            <button
              className="ml-2 underline"
              onClick={() => setOutlineError(null)}
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {/* LLM settings dialog */}
      <LLMSettingsDialog
        open={llmSettingsOpen}
        onOpenChange={setLlmSettingsOpen}
        onSaved={() => {
          setModelVersion(v=>v+1);
          setLlmHeaders(refreshLLMHeaders());
          setVisionHeaders(refreshVisionHeaders());
          setLlmConfigured(hasUserLLMConfig());
        }}
      />

    </div>
  );
}
