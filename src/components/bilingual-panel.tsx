"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  Languages,
  Loader2,
  LocateFixed,
  ScanText,
  Square,
} from "lucide-react";
import type { IndexedPage } from "@/hooks/use-reading-index";
import type { Paragraph } from "@/lib/reader-layout";
import {
  assembleTranslation,
  batches,
  translationUnits,
  type TranslateInput,
  type Translation,
} from "@/lib/reading-translation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  paperId: string | null;
  pages: IndexedPage[];
  count: number;
  progress: number;
  page: number;
  active: Paragraph | null;
  headers: Record<string, string>;
  onLocate: (paragraph: Paragraph, page: number) => void;
  onPage: (n: number) => void;
  onAsk: (quote: string) => void;
  onSettings: () => void;
};
type Result = Translation & { source: string };
const empty: Paragraph[] = [];

async function requestBatch(
  paperId: string,
  rows: TranslateInput[],
  headers: Props["headers"],
  signal: AbortSignal,
  cacheOnly: boolean,
) {
  const res = await fetch("/api/translate/batch", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ paperId, cacheOnly, rows: rows.map(({ id, text }) => ({ id, text })) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data.entries)) throw new Error(data.error || "翻译服务暂不可用，请重试");
  return data.entries as Translation[];
}

async function requestRows(
  paperId: string,
  rows: Paragraph[],
  headers: Props["headers"],
  signal: AbortSignal,
  cacheOnly: boolean,
): Promise<Result[]> {
  const parts = rows.map(translationUnits);
  const flat = parts.flat();
  const responses = new Map<string, Translation>();
  const groups = cacheOnly
    ? Array.from({ length: Math.ceil(flat.length / 100) }, (_, i) => flat.slice(i * 100, (i + 1) * 100))
    : batches(flat);
  for (const group of groups) {
    const results = await requestBatch(paperId, group, headers, signal, cacheOnly);
    for (const entry of results) responses.set(entry.id, entry);
  }
  return rows.flatMap((row, i) => {
    const item = assembleTranslation(row, parts[i], responses);
    return item ? [{ ...item, source: row.text }] : [];
  });
}

export default function BilingualPanel({
  paperId,
  pages,
  count,
  progress,
  page,
  active,
  headers,
  onLocate,
  onPage,
  onAsk,
  onSettings,
}: Props) {
  const [values, setValues] = useState<Record<string, Result>>({});
  const [job, setJob] = useState<{ done: number; total: number; ids: string[] } | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [showExtras, setShowExtras] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [zhOnly, setZhOnly] = useState(false);
  const [notice, setNotice] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const current = pages[page - 1];
  const sourceRows = current?.paragraphs || empty;
  const rows = useMemo(
    () => (showExtras ? sourceRows : sourceRows.filter((s) => !s.secondary || s.id === active?.id)),
    [showExtras, sourceRows, active?.id],
  );
  const all = useMemo(
    () =>
      [...new Map(pages.flatMap((p) => p.paragraphs.map((s) => [s.id, s] as const))).values()].filter(
        (s) => showExtras || !s.secondary,
      ),
    [pages, showExtras],
  );
  const has = (s: Paragraph) => values[s.id]?.source === s.text;
  const waiting = rows.filter((s) => !has(s));
  const loaded = count > 0 && pages.length === count;
  const missing = confirm ? all.filter((s) => !has(s)) : empty;

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const abort = new AbortController();
    const signal = abort.signal;
    if (!paperId || !rows.length) return;
    async function restore(id: string) {
      for (let i = 0; i < rows.length; i += 100) {
        const entries = await requestRows(id, rows.slice(i, i + 100), headers, signal, true);
        if (signal.aborted) return;
        if (entries.length)
          setValues((prev) => ({
            ...prev,
            ...Object.fromEntries(entries.filter((t) => prev[t.id]?.source !== t.source).map((t) => [t.id, t])),
          }));
      }
    }
    void restore(paperId).catch((e) => {
      if (!signal.aborted) setError(e.message);
    });
    return () => abort.abort();
  }, [paperId, rows, headers]);

  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const el = box.querySelector<HTMLElement>('[data-current="true"]');
    if (!el) {
      box.scrollTop = 0;
      return;
    }
    const parent = box.getBoundingClientRect(),
      rect = el.getBoundingClientRect();
    if (rect.top < parent.top || rect.bottom > parent.bottom) box.scrollTop += rect.top - parent.top - 16;
  }, [page, active]);

  async function translate(input: Paragraph[]) {
    if (controller.current || !paperId) return;
    const todo = input.filter((s) => !has(s));
    if (!todo.length) return;
    const abort = new AbortController();
    controller.current = abort;
    setConfirm(false);
    setError("");
    setNotice("");
    let done = 0;
    try {
      async function send(group: Paragraph[]) {
        setJob({ done, total: todo.length, ids: group.map((s) => s.id) });
        const entries = await requestRows(paperId!, group, headers, abort.signal, false);
        if (abort.signal.aborted) throw new Error("已停止");
        setValues((prev) => ({ ...prev, ...Object.fromEntries(entries.map((t) => [t.id, t])) }));
        done += entries.length;
        return group.filter((s) => !entries.some((t) => t.id === s.id));
      }
      for (const group of batches(todo)) {
        if (abort.signal.aborted) throw new Error("已停止");
        const retry = await send(group);
        for (const row of retry) {
          if (group.length === 1 || (await send([row])).length) {
            throw new Error("模型没有返回对应的中文译文。已保存其余结果，可重试或更换模型。");
          }
        }
      }
      setNotice("已完成 " + done + " 段，译文已保存");
    } catch (e) {
      if (abort.signal.aborted) setNotice("已停止，已完成的译文会保留");
      else setError(e instanceof Error ? e.message : "翻译失败，请重试");
    } finally {
      controller.current = null;
      setJob(null);
    }
  }

  return (
    <section className="flex h-full min-h-0 flex-col bg-card text-foreground">
      <div className="space-y-2 border-b px-3 py-2.5">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="对照上一页"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          <select
            aria-label="对照页码"
            className="max-w-32 rounded-md border bg-background px-1.5 py-1 text-xs"
            value={page}
            disabled={!count}
            onChange={(e) => onPage(Number(e.target.value))}
          >
            {Array.from({ length: count || 1 }, (_, i) => (
              <option key={i} value={i + 1}>
                {count ? "第 " + (i + 1) + " / " + count + " 页" : "原文"}
              </option>
            ))}
          </select>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="对照下一页"
            disabled={page >= count}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight />
          </Button>
          <div className="ml-auto flex rounded-lg bg-muted p-0.5 text-xs">
            {["双语", "译文"].map((name, i) => (
              <button
                key={name}
                type="button"
                aria-pressed={zhOnly === !!i}
                onClick={() => setZhOnly(!!i)}
                className={cn(
                  "rounded-md px-2 py-1",
                  zhOnly === !!i ? "bg-background shadow-xs" : "text-muted-foreground",
                )}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            className="h-8 gap-1.5 rounded-lg bg-[var(--hub-accent-fill)] px-3 text-xs text-[var(--hub-on-accent)] hover:bg-[var(--hub-accent-fill)] hover:brightness-110"
            disabled={!paperId || !waiting.length || !!job}
            onClick={() => void translate(rows)}
          >
            <Languages className="size-4" />
            {rows.length && !waiting.length ? "本页已译" : "翻译本页"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-lg px-2 text-xs"
            disabled={!paperId || !all.length || !!job || !loaded}
            onClick={() => setConfirm(!confirm)}
          >
            全文翻译
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            {rows.length ? rows.length - waiting.length + " / " + rows.length + " 段" : ""}
          </span>
        </div>
        {sourceRows.some((s) => s.secondary) && (
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              className="accent-[var(--hub-accent-fill)]"
              checked={showExtras}
              onChange={(e) => setShowExtras(e.target.checked)}
            />
            包含出版信息、脚注与图内小字
          </label>
        )}
        {confirm && (
          <div className="rounded-lg bg-muted p-3 text-xs leading-relaxed">
            按当前筛选翻译全文，共 {all.length} 段。将分批发送至当前模型，预计最多{" "}
            {batches(missing.flatMap(translationUnits)).length}{" "}
            批，缓存命中不调用模型。缺失译文会按段重试一次，可能额外消耗额度。
            <div className="mt-2 flex gap-2">
              <Button size="sm" disabled={!missing.length} onClick={() => void translate(all)}>
                {missing.length ? "开始翻译" : "已全部完成"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                取消
              </Button>
            </div>
          </div>
        )}
        {job && (
          <div role="status" className="flex items-center gap-1.5 text-xs text-[var(--hub-accent)]">
            <Loader2 className="size-3.5 animate-spin" />
            正在翻译 {job.done} / {job.total} 段
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto h-6 text-xs"
              onClick={() => controller.current?.abort()}
            >
              <Square className="size-3" />
              停止
            </Button>
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-md bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">
            {error}
            <button className="mx-2 underline" onClick={onSettings}>
              模型设置
            </button>
            <button onClick={() => setError("")} className="underline">
              关闭
            </button>
          </div>
        )}
        {!error && !job && notice && (
          <p role="status" className="text-xs text-[var(--hub-accent)]">
            {notice}
          </p>
        )}
        {current?.quality === "ocr" && <p className="text-xs text-muted-foreground">解析文本仅支持定位到原页。</p>}
        {current?.quality === "complex" && (
          <p className="text-xs text-amber-700">图表或多栏较多，请对照原文核对顺序。</p>
        )}
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
        {!rows.length && (
          <div className="mx-auto flex h-full max-w-64 flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
            {count && !current ? (
              <Loader2 className="size-6 animate-spin" />
            ) : (
              <ScanText className="size-7 text-[var(--hub-accent)]" />
            )}
            {!count
              ? "打开 PDF 后可段落对照原文和译文"
              : !current
                ? "正在识别正文 " + progress + " / " + count
                : current.quality === "error"
                  ? "本页文字层读取失败，可继续查看 PDF 或框选图片提问。"
                  : "本页没有可对照的正文。扫描件需 OCR，图表可框选后向 Agent 提问。"}
          </div>
        )}
        {rows.map((s, i) => {
          const item = has(s) ? values[s.id] : null;
          const selected = active?.id === s.id;
          const foldable = s.text.length > 540 && !(zhOnly && item);
          const folded = foldable && !(expanded[s.id] ?? selected);
          const loading = job?.ids.includes(s.id);
          return (
            <article
              key={s.id}
              data-paragraph={s.id}
              data-current={selected}
              className={cn(
                "mb-1 rounded-xl border px-3 py-3 transition-colors",
                selected
                  ? "border-[var(--hub-accent)]/45 bg-[var(--hub-accent)]/[.06]"
                  : "border-transparent border-b-border/70 hover:bg-muted/60",
              )}
            >
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                {s.pages.length > 1 &&
                  s.pages.map((n) => (
                    <button
                      key={n}
                      className="rounded bg-[var(--hub-highlight)] px-1.5 text-[var(--hub-accent)]"
                      onClick={() => onLocate(s, n)}
                    >
                      第 {n} 页
                    </button>
                  ))}
                {item?.cached && <span>已缓存</span>}
                {foldable && (
                  <button
                    className="hover:text-[var(--hub-accent)]"
                    aria-expanded={!folded}
                    onClick={() => setExpanded((prev) => ({ ...prev, [s.id]: folded }))}
                  >
                    {folded ? "展开原文" : "收起原文"}
                  </button>
                )}
                <button
                  aria-label={"定位第 " + (i + 1) + " 段"}
                  title="定位原文"
                  className="ml-auto hover:text-[var(--hub-accent)]"
                  onClick={() => onLocate(s, page)}
                >
                  <LocateFixed className="size-4" />
                </button>
              </div>
              <button
                type="button"
                className="block w-full cursor-pointer text-left [overflow-wrap:anywhere]"
                onClick={() => onLocate(s, page)}
              >
                {(!zhOnly || !item) && (
                  <span
                    className={cn(
                      "font-serif text-[16px] leading-[1.6] text-foreground/90",
                      folded ? "line-clamp-5" : "block",
                    )}
                    lang="en"
                  >
                    {s.text}
                  </span>
                )}
                {item && (
                  <span
                    className={cn(
                      "block text-[15px] leading-[1.85]",
                      !zhOnly && "mt-3 border-t border-dashed border-border/80 pt-3",
                    )}
                    data-translation={s.id}
                  >
                    {item.zh}
                  </span>
                )}
              </button>
              {!!item?.warnings.length && (
                <div className="mt-2 rounded-md bg-amber-100/75 px-2 py-1 text-xs text-amber-900">
                  {item.warnings.join(" · ")}
                </div>
              )}
              <div className="mt-2 flex items-center gap-3 text-xs">
                {!item && (
                  <button
                    disabled={!!job || !paperId}
                    className="inline-flex items-center gap-1 text-[var(--hub-accent)] disabled:opacity-60"
                    onClick={() => {
                      onLocate(s, page);
                      void translate([s]);
                    }}
                  >
                    {loading ? <Loader2 className="size-3 animate-spin" /> : <Languages className="size-3.5" />}
                    {loading ? "正在翻译" : "翻译本段"}
                  </button>
                )}
                <button
                  className="ml-auto flex items-center gap-1 text-muted-foreground hover:text-[var(--hub-accent)]"
                  onClick={() => {
                    onLocate(s, page);
                    onAsk(s.text);
                  }}
                >
                  <Bot className="size-3.5" />
                  追问
                  <ArrowUpRight className="size-3" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">
        点击译文定位整段 · 医学术语与数字请以原文为准
      </p>
    </section>
  );
}
