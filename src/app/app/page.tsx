"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { useSession, signOut } from "next-auth/react";
import hub from "./(hub)/hub.module.css";
import styles from "./workspace.module.css";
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
import TranslationPanel from "@/components/translation-panel";
import ChatPanel from "@/components/chat-panel";
import MindmapView from "@/components/mindmap-view";
import PaperImport from "@/components/paper-import";
import BlockReader, { type MinerUBlock, type BlockReaderHandle } from "@/components/block-reader";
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
import { MAX_UPLOAD_BYTES } from "@/lib/pdf-upload";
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
  LayoutGrid,
  Settings2,
  AlertTriangle,
  X,
  Download,
  ChevronDown,
  FileCode2,
  Share2,
  Check,
  Gauge,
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
// Mirror of the response from GET /api/quota. Used to render the "X/20"
// badge in the workspace header so users can see how much daily quota they
// have left without having to hit a 429 first.
type QuotaActionKey = "mineru_parse" | "chat" | "translate" | "vision";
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
  const [fileData, setFileData] = useState<ArrayBuffer | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [paperText, setPaperText] = useState<string>("");
  const [paperMarkdown, setPaperMarkdown] = useState<string | null>(null);
  const [paperBlocks, setPaperBlocks] = useState<MinerUBlock[] | null>(null);
  const [paperImagesDir, setPaperImagesDir] = useState<string | null>(null);
  const [paperId, setPaperId] = useState<string | null>(null);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const annotations = usePaperAnnotations(paperId, userId);
  const readingProgress = useReadingProgress(paperId, userId);
  const [annotationTarget, setAnnotationTarget] = useState<{ id: string; nonce: number } | null>(null);
  const [rightTab, setRightTab] = useState("translation");
  const [openingSavedPaper, setOpeningSavedPaper] = useState(false);

  const [outline, setOutline] = useState<Outline | null>(null);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [outlineError, setOutlineError] = useState<string | null>(null);
  const [uploadStage, setUploadStage] = useState<UploadStage>("idle");
  const [mineruStatus, setMineruStatus] = useState<string>("");

  const [selectedText, setSelectedText] = useState<string>("");
  const [selectionNonce, setSelectionNonce] = useState(0);

  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [highlightToken, setHighlightToken] = useState<HighlightToken | null>(null);
  // Direct page jump signal for PdfViewer — fires when user clicks
  // "跳到原图 p.N" on a figure card. Nonce makes the same page re-jumpable.
  const [jumpToPage, setJumpToPage] = useState<{ pageIndex: number; nonce: number } | null>(null);
  const [activeChildId, setActiveChildId] = useState<string | undefined>();
  const [activeView, setActiveView] = useState<"blocks" | "pdf" | "mindmap">("pdf");

  // New 4-layer pipeline state: figures + citations + spine polling
  const [figures, setFigures] = useState<Figure[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [figuresLoading, setFiguresLoading] = useState(false);
  /**
   * Stage 2 progress state machine — drives the progress indicator inside
   * OutlinePanel's 论证主线 card.
   *
   * Lifecycle:
   *   idle      → (paper uploaded, MinerU figure extraction done)
   *   extracting→ (Call A POST fired, waiting for first figures poll)
   *   call-a    → (figures exist but at least one has no `question` yet)
   *   spine     → (all figures have questions, argumentSpine still null)
   *   done      → (argumentSpine present)
   *   error     → (Call A POST returned non-2xx, or polling exhausted)
   */
  const [figuresStatus, setFiguresStatus] = useState<
    "idle" | "extracting" | "call-a" | "spine" | "done" | "error"
  >("idle");
  // Tracks whether the user has manually clicked a center-tab since the
  // current upload. We use this to decide whether to auto-switch from the
  // PDF tab (the default initial view, shown while MinerU is parsing) to
  // the 智能解析 tab once the parsed markdown/blocks are ready. If the user
  // has already chosen a tab themselves, we leave them alone.
  //
  // Implemented as a ref rather than state because the long-running
  // `onFile` callback (which has empty deps `[]`) needs to read the CURRENT
  // value at the moment MinerU finishes — a state value captured in the
  // closure would be stuck at `false` from the first render.
  const userTouchedTabRef = useRef(false);
  const markTabTouched = useCallback(() => {
    userTouchedTabRef.current = true;
  }, []);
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
  // headingCollapsed was removed along with the HeadingNavigator panel —
  // paragraph navigation is now inside the 智能解析 toolbar.
  const blockReaderRef = useRef<BlockReaderHandle>(null);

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
  // Fetched from /api/quota on mount, after login state changes, and after
  // each successful upload (the most quota-consuming action). null while
  // loading or if the request failed — in that case the badge is simply
  // hidden rather than showing a misleading 0/0.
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


  // On mount, check if the user previously dismissed the banner.
  useEffect(() => {
    try {
      setLlmBannerDismissed(localStorage.getItem("medreader.llm.bannerDismissed") === "1");
    } catch {
      // ignore
    }
  }, []);

  // Re-check LLM config status whenever the dialog closes
  useEffect(() => {
    setLlmConfigured(hasUserLLMConfig());
  }, [llmSettingsOpen]);

  // ── Quota badge refresh ──────────────────────────────────────────────
  // Refetch quota on mount and whenever the session status flips (login /
  // logout). The /api/quota endpoint resolves the user from the session
  // cookie server-side, so we don't need to pass any token. We also re-fetch
  // after each successful upload via the explicit refreshQuota() call in
  // the onFile handler — see the upload success path below.
  useEffect(() => {
    refreshQuota();
  }, [status, refreshQuota]);

  // Build a headers snapshot for outgoing fetches; refresh when dialog closes.
  // We expose this via a ref-like state so child ChatPanel/TranslationPanel can
  // pick it up. For simplicity we put headers into window-level var (the chat
  // panel reads LLM headers from the latest snapshot via a custom hook).
  const [llmHeaders, setLlmHeaders] = useState<Record<string, string>>({});
  const [visionHeaders, setVisionHeaders] = useState<Record<string, string>>({});
  useEffect(() => {
    setLlmHeaders(refreshLLMHeaders());
    setVisionHeaders(refreshVisionHeaders());
  }, [llmSettingsOpen]);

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
    if (!hasUserLLMConfig()) { setLlmSettingsOpen(true); return; }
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
  const sharedLoadRanRef = useRef(false);
  useEffect(() => {
    if (sharedLoadRanRef.current) return;
    sharedLoadRanRef.current = true;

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

    setOpeningSavedPaper(true);
    setOutlineCollapsed(false);
    console.log(`[shared] loading paper ${sharedId} from server`);

    (async () => {
      const t0 = performance.now();
      try {
        // 1. Fetch paper metadata + parsed content
        console.log(`[shared] GET /api/paper/${sharedId}`);
        const paperRes = await fetch(`/api/paper/${sharedId}`);
        if (!paperRes.ok) {
          throw new Error(`Paper fetch failed: HTTP ${paperRes.status}`);
        }
        let paperData = await paperRes.json();
        const parseDeadline = Date.now() + 20 * 60 * 1000;
        while (paperData.parseStatus === "pending" && Date.now() < parseDeadline) {
          setOpeningSavedPaper(false);
          setUploadStage("parsing");
          setMineruStatus(paperData.parseMessage || "正在恢复解析任务…");
          await new Promise(resolve => setTimeout(resolve, 2000));
          const statusRes = await fetch(`/api/paper/${sharedId}`);
          if (statusRes.ok) paperData = await statusRes.json();
        }
        if (paperData.parseStatus !== "done") throw new Error(paperData.parseMessage || "解析尚未完成，请稍后重新打开");
        setOpeningSavedPaper(true);
        setUploadStage("idle");
        console.log(`[shared] paper metadata loaded: title="${paperData.title}", hasMarkdown=${!!paperData.markdown}, hasBlocks=${!!paperData.blocks}`);

        // 2. Fetch PDF binary (for PdfViewer)
        let pdfBuf: ArrayBuffer | null = null;
        try {
          console.log(`[shared] GET /api/paper/${sharedId}/pdf`);
          const pdfRes = await fetch(`/api/paper/${sharedId}/pdf`);
          if (pdfRes.ok) {
            pdfBuf = await pdfRes.arrayBuffer();
            console.log(`[shared] PDF binary loaded: ${pdfBuf.byteLength} bytes`);
          } else {
            console.warn(`[shared] PDF binary fetch returned HTTP ${pdfRes.status}`);
          }
        } catch (e) {
          console.warn("[shared] PDF binary fetch failed:", e);
        }

        // 3. Apply state — similar to onFile's post-upload state
        setParseNotice(paperData.parseMessage?.includes("本地") ? paperData.parseMessage : null);
        setPaperId(sharedId);
        if (annotationId && pdfBuf) {
          setAnnotationTarget({ id: annotationId, nonce: Date.now() });
          setRightTab("annotations");
        }
        setFileName(paperData.title || "shared-paper.pdf");
        setPaperText(paperData.parsedText || "");
        setPaperMarkdown(paperData.markdown || null);
        setPaperBlocks(paperData.blocks || null);
        setPaperImagesDir(paperData.imagesDir || null);
        // Citations are returned by /api/paper/[id] as `citations` (already
        // parsed from citationsJson). Set them here so the figure chain can
        // use them for panel-chip click jumps.
        if (Array.isArray(paperData.citations)) {
          setCitations(paperData.citations as Citation[]);
        }
        if (pdfBuf) {
          setFileData(pdfBuf);
          if (Number.isSafeInteger(sourcePage) && sourcePage > 0) {
            setJumpToPage({ pageIndex: sourcePage, nonce: Date.now() });
          }
        }
        // Default to PDF view if we have the binary; otherwise blocks view
        if (pdfBuf) {
          setActiveView("pdf");
        } else if (paperData.blocks || paperData.markdown) {
          setActiveView("blocks");
        }

        // 4. Fetch the analysis outline
        try {
          const analyzeRes = await fetch(`/api/analyze?paperId=${sharedId}`);
          if (analyzeRes.ok) {
            const analyzeData = await analyzeRes.json();
            if (analyzeData.outline) {
              setOutline(analyzeData.outline as Outline);
            }
          }
        } catch (e) {
          console.warn("[shared] analyze fetch failed:", e);
        }

        // 5. Fetch figures (Call A result) — if figures exist, mark status as done
        try {
          const figRes = await fetch(`/api/figures?paperId=${sharedId}`);
          if (figRes.ok) {
            const figData = await figRes.json();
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

        setUploadStage("done");
        setMineruStatus("");
        console.log(`[shared] done in ${Math.round(performance.now() - t0)}ms — paper "${paperData.title}" is now visible to the recipient`);
      } catch (e) {
        console.error("[shared] load failed:", e);
        setOutlineError(e instanceof Error ? `打开论文失败：${e.message}` : "打开论文失败");
        setUploadStage("idle");
        setMineruStatus("");
      } finally {
        setOpeningSavedPaper(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      const bufForText = buf.slice(0);
      setFileData(buf);
      setFileName(file.name);
      setPaperId(null);
      setPaperText("");
      setAnnotationTarget(null);
      setOutline(null);
      setOutlineError(null);
      setSelectedText("");
      setAttachedImage(null);
      setActiveChildId(undefined);
      setPaperMarkdown(null);
      setPaperBlocks(null);
      setPaperImagesDir(null);
      // Reset Stage 2 state for the new upload
      setFigures([]);
      setCitations([]);
      setFiguresStatus("idle");
      setFiguresLoading(false);
      // Left panel: 全文框架 starts (and stays) expanded so the user can
      // see the "MinerU 正在加载" / "Agent 正在分析" progress indicator.
      // It no longer auto-collapses after Stage 1 results arrive — user
      // can manually collapse via the ChevronRight in the panel header.
      setOutlineCollapsed(false);
      // Default the center view to PDF while the MinerU parse runs (it takes
      // 30-90s). The user sees their PDF immediately instead of a blank
      // "parsing…" placeholder. When the parsed markdown/blocks arrive we
      // auto-switch to 智能解析 — unless the user has already picked a tab
      // themselves (in which case we respect their choice).
      setActiveView("pdf");
      userTouchedTabRef.current = false;
      setUploadStage("uploading");
      setMineruStatus("上传中…");

      // Upload to server — quota is checked server-side.
      let serverPaperId: string | null = null;
      let serverParsedText: string | null = null;
      let serverMarkdown: string | null = null;
      let serverBlocks: MinerUBlock[] | null = null;
      let serverImagesDir: string | null = null;
      try {
        const fd = new FormData();
        fd.append("file", file);
        const upRes = await fetch("/api/upload", { method: "POST", body: fd });
        if (upRes.status === 401) {
          const j = await upRes.json().catch(() => ({}));
          // Session expired mid-session — bounce to login.
          window.location.href = `/login?callbackUrl=${encodeURIComponent("/app")}`;
          throw new Error(j.error || "请先登录");
        }
        if (upRes.status === 413) {
          const j = await upRes.json().catch(() => ({}));
          throw new Error(j.error || "文件过大（上限 50 MB），请拆分或压缩后上传");
        }
        if (upRes.status === 429) {
          const j = await upRes.json().catch(() => ({}));
          throw new Error(j.error || "今日解析额度已用尽");
        }
        if (!upRes.ok) {
          const j = await upRes.json().catch(() => ({}));
          throw new Error(j.error || `Upload failed HTTP ${upRes.status}`);
        }
        const upData = await upRes.json();
        if (upData.reused) {
          window.location.assign(`/app?paperId=${encodeURIComponent(upData.paperId)}`);
          return;
        }
        serverPaperId = upData.paperId;
        setPaperId(upData.paperId);
        window.history.replaceState(null, "", `/app?paperId=${encodeURIComponent(upData.paperId)}`);
        setUploadStage("parsing");
        setMineruStatus(upData.parseMode === "local" ? "正在本地提取文字和图表页面…" : "MinerU 云端解析中…");
        // Server just incremented the mineru_parse counter — refresh the
        // header badge so the user sees their remaining quota drop in
        // real time. Fire-and-forget; failures are non-fatal.
        refreshQuota();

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
              setMineruStatus(`解析中…（已等 ${(i + 1) * 2}s· 重连中）`);
            }
            continue;
          }
          if (!sRes.ok) {
            // 5xx / 4xx——同样记下来不中断，后台解析可能仍在走
            pollLastError = `HTTP ${sRes.status}`;
            if (i % 5 === 0) {
              setMineruStatus(`解析中…（已等 ${(i + 1) * 2}s· 状态查询 ${sRes.status}）`);
            }
            continue;
          }
          const sData = await sRes.json();
          if (sData.parseStatus === "done") {
            setParseNotice(sData.parseMessage?.includes("本地") ? sData.parseMessage : null);
            serverParsedText = sData.parsedText;
            serverMarkdown = sData.markdown;
            serverBlocks = sData.blocks;
            serverImagesDir = sData.imagesDir;
            pollTimeoutReached = false;
            break;
          }
          if (sData.parseStatus === "error") {
            pollTimeoutReached = false;
            throw new Error("MinerU 解析失败且 pdfjs 兜底也失败，请重试或换一份 PDF");
          }
          pollLastError = null;
          if (i % 5 === 0) {
            setMineruStatus(`${sData.parseMessage || "MinerU 解析中"}…（已等 ${(i + 1) * 2}s）`);
          }
        }
        if (pollTimeoutReached) {
          // Backend cloud parsing and local fallback have not finished within 20 minutes.
          throw new Error(
            `MinerU 解析超时（20 分钟未返回结果）。${
              pollLastError ? `最后状态：${pollLastError}。` : ""
            }请重试，或刷新后从历史记录中查看。`
          );
        }
      } catch (e) {
        setOutlineError(e instanceof Error ? e.message : String(e));
        setUploadStage("idle");
        setMineruStatus("");
        return;
      }

      // Use server-parsed content if available; otherwise client extraction
      let full = "";
      if (serverParsedText) {
        full = serverParsedText;
        // 检测「MinerU 失败但 pdfjs 兜底成功」的情形：
        // polling 返回 done + parsedText，但 markdown / blocks 仍是 null。
        // 这种情况下用户看到的是纯文本视图，没有任何图表/分块/标题结构，
        // 必须明确告诉用户发生了什么，否则会被当成「PDF 显示有问题」。
        if (!serverMarkdown && !serverBlocks) {
          setMineruStatus(
            "⚠️ MinerU 结构化解析失败，已切换到 pdfjs 简化模式（仅纯文本，无图表/分块视图）。可重试上传以获得完整结构。"
          );
        } else {
          setMineruStatus("");
        }
      } else {
        try {
          const lib = await import("pdfjs-dist");
          lib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${lib.version}/pdf.worker.min.mjs`;
          const doc = await lib.getDocument({ data: new Uint8Array(bufForText) }).promise;
          for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const tc = await page.getTextContent();
            const pageText = tc.items
              .map((it: any) => (typeof it.str === "string" ? it.str : ""))
              .join(" ");
            full += `\n[Page ${i}]\n${pageText}\n`;
            page.cleanup();
          }
        } catch (e) {
          // ignore; we'll still try analyze with empty text
        }
      }

      // Progressive: set plain text + markdown/blocks as soon as they're available.
      setPaperText(full);
      setPaperMarkdown(serverMarkdown);
      setPaperBlocks(serverBlocks);
      setPaperImagesDir(serverImagesDir);
      setMineruStatus("");

      // Auto-switch from the initial PDF view to 智能解析 now that the
      // parsed content is ready — but only if the user hasn't manually
      // picked a different tab during the wait. If they did, we leave
      // them on whatever they chose.
      if (!userTouchedTabRef.current && (serverBlocks || serverMarkdown)) {
        setActiveView("blocks");
      }

      // Trigger Stage 1 analysis (3 parallel LLM calls — questionBackground /
      // novelty / limitsOpportunities). Returns immediately with the 3 parts;
      // argumentSpine stays null until figures finish (Stage 2).
      setUploadStage("analyzing");
      setOutlineLoading(true);
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...refreshLLMHeaders(),
          },
          body: JSON.stringify({
            text: full,
            markdown: serverMarkdown || undefined,
            title: file.name,
            paperId: serverPaperId,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setOutline(data.outline);
        setUploadStage("done");
        // 用户最新反馈："开始的时候就展开成这样就可以了" — outline 出现后
        // 左侧 全文框架 保持展开（不再自动折叠），用户能看到第一层内容。
        // 之前的 auto-collapse 行为已废弃；用户可手动点 header 右上方的
        // ChevronRight 来折叠整个面板。
        setOutlineCollapsed(false);
      } catch (e) {
        setOutlineError(e instanceof Error ? e.message : String(e));
        setUploadStage("idle");
      } finally {
        setOutlineLoading(false);
      }

      // ── Stage 2: trigger figure analysis (Call A) in parallel with Stage 1.
      // This runs AFTER MinerU's figure extraction (which happened during
      // upload). Call A is one LLM call for all figures + writes back the
      // argumentSpine. We poll for completion so the UI updates as figures
      // become ready.
      // ─────────────────────────────────────────────────────────────────
      if (serverPaperId) {
        setFiguresLoading(true);
        setFiguresStatus("extracting");
        // Fire-and-forget the figures POST (Call A). It writes to DB on
        // completion; we poll the GET endpoint for results.
        fetch("/api/figures", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...refreshLLMHeaders(),
          },
          body: JSON.stringify({ paperId: serverPaperId }),
        }).catch((e) => {
          console.warn("[figures] Call A trigger failed:", e);
          setFiguresStatus("error");
        });

        // Poll for figures + updated analysisJson + citations.
        // We also drive the figuresStatus state machine here so the
        // OutlinePanel 论证主线 progress indicator reflects the current
        // sub-step (extracting → call-a → spine → done).
        let pollCount = 0;
        const poll = async () => {
          pollCount++;
          try {
            const [figRes, analysisRes, paperRes] = await Promise.all([
              fetch(`/api/figures?paperId=${serverPaperId}`).then((r) => r.json()),
              fetch(`/api/analyze?paperId=${serverPaperId}`).then((r) => r.json()),
              fetch(`/api/paper/${serverPaperId}`).then((r) => r.json()),
            ]);
            if (Array.isArray(figRes.figures)) {
              setFigures(figRes.figures as Figure[]);
            }
            // Refresh outline if analysisJson has been updated (spine filled)
            if (analysisRes.outline) {
              setOutline(analysisRes.outline as Outline);
            }
            // Load citations (for panel chip click → quote jump)
            if (Array.isArray(paperRes.citations)) {
              setCitations(paperRes.citations as Citation[]);
            }

            // ── Drive the figuresStatus state machine ──
            const figs: Figure[] = Array.isArray(figRes.figures) ? figRes.figures : [];
            const allHaveQuestion =
              figs.length > 0 && figs.every((f) => f.question);
            const spineReady = !!analysisRes.outline?.argumentSpine;

            if (spineReady && allHaveQuestion) {
              setFiguresStatus("done");
              setFiguresLoading(false);
              return; // stop polling
            }
            if (allHaveQuestion && !spineReady) {
              setFiguresStatus("spine");
            } else if (figs.length > 0 && !allHaveQuestion) {
              setFiguresStatus("call-a");
            } else if (pollCount > 1) {
              // After 2+ polls still no figures — likely Call A still
              // processing or figure extraction slow. Stay in extracting.
              setFiguresStatus("extracting");
            }

            // Safety: stop after ~6 minutes of polling (90 iterations × 4s)
            if (pollCount > 90) {
              console.warn("[poll] exhausted 90 iterations, giving up");
              setFiguresStatus("error");
              setFiguresLoading(false);
              return;
            }
          } catch (e) {
            console.warn("[poll] figures/analyze fetch failed:", e);
          }
          setTimeout(poll, 4000);
        };
        setTimeout(poll, 3000);
      }
    },
    []
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const source = params.get("source");
    if (!source || params.has("paperId") || params.has("p")) return;

    const controller = new AbortController();
    setOpeningSavedPaper(true);
    fetchFolderPdf(source, AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]))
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

  /** Translate text chosen from the PDF selection toolbar. */
  const onTextSelect = useCallback((text: string) => {
    setRightTab("translation");
    setSelectedText(text);
    setSelectionNonce((n) => n + 1);
  }, []);

  const jumpToSourcePage = useCallback((page: number) => {
    setActiveView("pdf");
    setJumpToPage((last) => ({ pageIndex: page, nonce: (last?.nonce ?? 0) + 1 }));
  }, []);

  const onImageSelect = useCallback((b64: string) => {
    setAttachedImage(b64);
  }, []);

  /**
   * Outline-child click — jump to the related paragraph.
   * Does NOT force-switch the tab. If we're in mindmap view, switch to blocks
   * (because the mindmap can't show a jump). Otherwise stay in current view.
   */
  const onChildClick = useCallback(
    (child: OutlineChild, _section: OutlineSection) => {
      setActiveChildId(child.id);
      setHighlightToken({
        quote: child.quote || "",
        keywords: child.keywords || [],
        nonce: Date.now(),
      });
      // Only auto-switch out of mindmap view (which can't display jumps)
      if (activeView === "mindmap") {
        setActiveView("blocks");
      }
      // Tell BlockReader imperatively too (in case it's already mounted)
      setTimeout(() => {
        blockReaderRef.current?.scrollToText(child.quote || "", child.keywords || []);
      }, 50);
    },
    [activeView]
  );

  // Heading-navigator click handler was removed — paragraph navigation is
  // now handled inside BlockReader via the side drawer (no parent wiring
  // needed). activeHeadingText is kept for potential future use but no
  // longer drives any UI.

  const stageLabel: Record<UploadStage, string> = {
    idle: "",
    uploading: "上传中…",
    parsing: "MinerU 解析中…",
    analyzing: "AI 分析中…",
    done: "分析完成",
  };

  const isBusy = openingSavedPaper || outlineLoading || uploadStage === "uploading" || uploadStage === "parsing";

  return (
    <div className={cn(hub.shell, styles.workspace, "h-dvh w-full flex flex-col overflow-hidden")}>
      {/* Header */}
      <header className={cn(styles.header, "flex shrink-0 flex-wrap items-center gap-2 px-4 py-2.5 xl:gap-3")}>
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15"
                title="今日剩余额度（每日 00:00 UTC+8 重置）"
              >
                <Gauge className="h-3.5 w-3.5" />
                {quota.isAdmin ? (
                  <span className="text-[11px] font-medium">不限量</span>
                ) : (
                  <span className="text-[11px] tabular-nums">
                    {quota.actions.mineru_parse.count}/
                    {quota.actions.mineru_parse.limit}
                  </span>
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

      {parseNotice && (
        <div className="px-4 py-2 text-xs bg-amber-50 text-amber-900 border-b border-amber-200">
          {parseNotice}
        </div>
      )}

      {/* 5-panel resizable layout */}
      <div className={cn(styles.panels, "flex-1 min-h-0 hidden md:block")}>
        <PanelGroup direction="horizontal" autoSaveId="medreader-h">
          {/* Left: Outline Panel only (4-layer 全文框架 + Figure 链) —
              HeadingNavigator was removed; paragraph navigation is now a
              button inside the 智能解析 toolbar (opens a side drawer). */}
          <Panel defaultSize={20} minSize={14} collapsible={false}>
            <div className="h-full border-r bg-card flex flex-col">
              <div
                className={cn(
                  "min-h-0",
                  outlineCollapsed ? "flex-shrink-0" : "flex-1 overflow-hidden"
                )}
              >
                <OutlinePanel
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
                  mineruStatus={mineruStatus}
                  llmHeaders={llmHeaders}
                  onPanelChipClick={(quote, pageIndex) => {
                    // Jump to the citing sentence in BOTH views:
                    //  - 智能解析 (blocks): use highlightToken (quote-based match)
                    //  - 原文 PDF: use jumpToPage (direct page scroll)
                    setHighlightToken({
                      quote,
                      keywords: [],
                      nonce: Date.now(),
                    });
                    if (pageIndex && pageIndex > 0) {
                      setJumpToPage({ pageIndex, nonce: Date.now() });
                    }
                    // Stay in current view if user is in blocks; otherwise
                    // switch to blocks so they see the highlight.
                    if (activeView === "mindmap" || activeView === "pdf") {
                      setActiveView("blocks");
                    }
                    setTimeout(() => {
                      blockReaderRef.current?.scrollToText(quote, []);
                    }, 50);
                  }}
                  onJumpToPage={(pageIndex) => {
                    // Switch to PDF view + signal PdfViewer to scroll to that page.
                    setActiveView("pdf");
                    // Defer the jump so PdfViewer has mounted before it tries
                    // to scroll (otherwise pagesRef is empty).
                    setTimeout(() => {
                      setJumpToPage({ pageIndex, nonce: Date.now() });
                    }, 80);
                  }}
                />
              </div>
            </div>
          </Panel>
          <PanelResizeHandle className="resize-handle-h" />

          {/* Center: Blocks / PDF / Mindmap tabs */}
          <Panel defaultSize={50} minSize={30}>
            <div className="h-full flex flex-col bg-muted/30">
              <Tabs
                value={activeView}
                onValueChange={(v) => {
                  setActiveView(v as "blocks" | "pdf" | "mindmap");
                  // User has manually chosen a tab — don't auto-switch later.
                  markTabTouched();
                }}
                className="flex-1 flex flex-col min-h-0 gap-0"
              >
                <div className="border-b bg-[var(--hub-surface)] px-3 py-1.5 flex items-center gap-2 overflow-x-auto">
                  <TabsList className="h-8">
                    <TabsTrigger value="pdf" className="text-xs gap-1.5 h-7">
                      <FileText className="h-3.5 w-3.5" />
                      原文 PDF
                    </TabsTrigger>
                    <TabsTrigger value="blocks" className="text-xs gap-1.5 h-7">
                      <LayoutGrid className="h-3.5 w-3.5" />
                      智能解析
                    </TabsTrigger>
                    <TabsTrigger value="mindmap" className="text-xs gap-1.5 h-7">
                      <Network className="h-3.5 w-3.5" />
                      思维导图
                    </TabsTrigger>
                  </TabsList>
                  {/* Display the real paper title (extracted from the PDF
                      by MinerU) when available. Fall back to the filename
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
                  value="blocks"
                  className="flex-1 mt-0 min-h-0 data-[state=inactive]:hidden"
                >
                  <BlockReader
                    ref={blockReaderRef}
                    fallbackText={paperText}
                    markdown={paperMarkdown}
                    blocks={paperBlocks}
                    imagesDir={paperImagesDir}
                    loading={uploadStage === "parsing" || uploadStage === "uploading"}
                    statusMessage={mineruStatus}
                    onParagraphClick={onTextSelect}
                    highlightToken={highlightToken}
                  />
                </TabsContent>

                <TabsContent
                  value="pdf"
                  className="flex-1 mt-0 min-h-0 data-[state=inactive]:hidden"
                >
                  {!fileData && !paperId && !fileName && !isBusy ? (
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
                      key={paperId ?? "new-paper"}
                      fileData={fileData}
                      fileName={fileName}
                      onTextSelect={onTextSelect}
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
                      // Jump back to left panel — expand that figure card.
                      // For now we just switch to blocks view; the left panel
                      // will show the figure card.
                      // (The user can manually expand it — we'd need to add
                      // imperative API to OutlinePanel for auto-expand.)
                      console.log(`[onFigureClick] ${figureLabel}`);
                      // Switch out of mindmap to blocks
                      setActiveView("blocks");
                    }}
                  />
                </TabsContent>

              </Tabs>
            </div>
          </Panel>
          <PanelResizeHandle className="resize-handle-h" />

          {/* Right: translation + chat */}
          <Panel defaultSize={30} minSize={24}>
            <PanelGroup direction="vertical" autoSaveId="medreader-right-v">
              <Panel defaultSize={42} minSize={20}>
                <Tabs value={rightTab} onValueChange={setRightTab} className="flex h-full min-h-0 flex-col gap-0 border-b bg-card">
                  <div className="shrink-0 border-b bg-[var(--hub-surface)] px-2 py-1.5">
                    <TabsList className="h-8" aria-label="阅读工具">
                      <TabsTrigger value="translation" className="px-3 text-xs">翻译</TabsTrigger>
                      <TabsTrigger value="annotations" className="px-3 text-xs">标注</TabsTrigger>
                    </TabsList>
                  </div>
                  <TabsContent forceMount value="translation" className="min-h-0 flex-1 data-[state=inactive]:hidden">
                    <TranslationPanel
                      selectedText={selectedText}
                      paperId={paperId}
                      onJumpToPage={jumpToSourcePage}
                      selectionNonce={selectionNonce}
                      llmHeaders={llmHeaders}
                    />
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
              </Panel>
              <PanelResizeHandle className="resize-handle-v" />
              <Panel defaultSize={58} minSize={20}>
                <div className="h-full bg-card">
                  <ChatPanel
                    attachedImage={attachedImage}
                    onClearAttachedImage={() => setAttachedImage(null)}
                    selectedText={selectedText}
                    paperMarkdown={paperMarkdown || undefined}
                    paperText={paperText || undefined}
                    paperId={paperId}
                    onJumpToPage={jumpToSourcePage}
                    llmHeaders={llmHeaders}
                    visionHeaders={visionHeaders}
                  />
                </div>
              </Panel>
            </PanelGroup>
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
          setLlmHeaders(refreshLLMHeaders());
          setVisionHeaders(refreshVisionHeaders());
          setLlmConfigured(hasUserLLMConfig());
        }}
      />

      {/* Mobile / small screen warning */}
      <div className="md:hidden fixed inset-0 bg-background z-50 flex items-center justify-center p-6 text-center">
        <div className="space-y-3">
          <BookOpen className="h-10 w-10 mx-auto text-primary" />
          <p className="text-sm font-medium">请使用更大屏幕访问</p>
          <p className="text-xs text-muted-foreground">
            MedReader Agent 需要至少 1024px 宽度以同时显示五个面板
          </p>
        </div>
      </div>
    </div>
  );
}
