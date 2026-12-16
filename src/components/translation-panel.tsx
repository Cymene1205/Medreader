"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Languages, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KnowledgeCitations } from "@/components/knowledge-citations";
import type { KnowledgeCitation } from "@/lib/knowledge/shared";

type TranslateEntry = {
  id: number;
  source: string; // kept for traceability, but not displayed
  target: string;
  ts: number;
  loading: boolean;
  error?: string;
  citations?: KnowledgeCitation[];
};

type Props = {
  /** Paragraph text from BlockReader single-click, or selection from PDF viewer. */
  selectedText: string;
  paperId?: string | null;
  onJumpToPage?: (page: number) => void;
  // bump nonce when a new selection happens (even if same string)
  selectionNonce: number;
  /** LLM headers from LLMSettingsDialog — attached to translate API call */
  llmHeaders?: Record<string, string>;
};

export default function TranslationPanel({
  selectedText,
  paperId,
  onJumpToPage,
  selectionNonce,
  llmHeaders = {},
}: Props) {
  const [entries, setEntries] = useState<TranslateEntry[]>([]);
  const idRef = useRef(0);
  const lastNonceRef = useRef(0);
  const headersRef = useRef(llmHeaders);
  headersRef.current = llmHeaders;

  useEffect(() => {
    if (!selectedText || selectionNonce === lastNonceRef.current) return;
    lastNonceRef.current = selectionNonce;
    if (selectedText.length < 2) return;

    const id = ++idRef.current;
    // Optimistic: show entry with loading state immediately
    setEntries((prev) => [
      {
        id,
        source: selectedText,
        target: "",
        ts: Date.now(),
        loading: true,
      },
      ...prev,
    ]);

    (async () => {
      try {
        const res = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headersRef.current },
          body: JSON.stringify({ text: selectedText, target: "中文", paperId }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
        const data = await res.json();
        setEntries((prev) =>
          prev.map((e) => (e.id === id ? { ...e, target: data.translation, citations: data.citations, loading: false } : e))
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setEntries((prev) =>
          prev.map((e) => (e.id === id ? { ...e, loading: false, error: msg } : e))
        );
      }
    })();
  }, [selectedText, selectionNonce, paperId]);

  return (
    <div className="flex flex-col h-full bg-background">
      {entries.length > 0 && (
        <div className="flex shrink-0 justify-end px-3 pt-2">
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 w-6 p-0"
            onClick={() => setEntries([])}
            aria-label="清空翻译"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
        <div className="p-3 space-y-2.5">
          {!entries.length && (
            <div className="flex flex-col items-center justify-center py-8 text-muted-foreground gap-2 text-center px-4">
              <span className="mb-1 grid size-11 place-items-center rounded-2xl bg-[var(--hub-highlight)] text-[var(--hub-accent)]"><Languages className="size-5" aria-hidden="true" /></span>
              <p className="text-xs">选中原文，查看翻译</p>
              <p className="text-[10px]">在 PDF 中选词翻译，或点击智能解析中的段落</p>
              <p className="text-[11px] text-muted-foreground mt-1">
                翻译记录会保留在这里
              </p>
            </div>
          )}
          {entries.map((e, idx) => (
            <div
              key={e.id}
              className="rounded-md border p-3 bg-card relative"
            >
              {/* Counter badge (newest = 1) */}
              <div className="absolute top-2 right-2 text-[9px] text-muted-foreground/50">
                #{entries.length - idx}
              </div>

              {e.loading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  翻译中…
                </div>
              ) : e.error ? (
                <div className="text-xs text-red-500 leading-relaxed">
                  翻译失败：{e.error}
                </div>
              ) : (
                <div className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.8] text-foreground/90">
                  {e.target}
                  <KnowledgeCitations citations={e.citations} label="术语及语境参考" paperId={paperId} onJumpToPage={onJumpToPage} />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
