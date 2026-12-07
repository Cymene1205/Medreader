import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ChevronDown, Mail, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cnsCaseHref, doiLink } from "@/lib/cns/score";
import type { CnsSource, CnsTier, CnsTrack } from "@/lib/cns/types";

type Props = {
  slug: string;
  title: string;
  authorName: string;
  track: CnsTrack;
  source: CnsSource | null;
  tier?: CnsTier;
  accuracy: number;
  revisedCount: number;
  duration: string;
  finishedAt?: string;
  restarting: boolean;
  error: string | null;
  onRestart: () => void;
};

const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "long",
  timeZone: "Asia/Shanghai",
});

export function CnsAchievement({
  slug, title, authorName, track, source, tier, accuracy, revisedCount, duration,
  finishedAt, restarting, error, onRestart,
}: Props) {
  const isFull = track === "full";
  const subject = isFull ? "文章接收邮件" : "快速体验完成通知";
  const journal = isFull && tier && tier.min > 0 ? tier.journal : undefined;
  const article = source?.title ?? title;
  const cover = source?.cover;
  const sourceHref = doiLink(source?.doi);
  const receivedDate = finishedAt ? new Date(finishedAt) : null;
  const hasDate = receivedDate && Number.isFinite(receivedDate.getTime());

  return (
    <div className="mx-auto w-full max-w-[69rem] space-y-5 sm:space-y-6">
      <header>
        <Link href="/app/cns" className="inline-flex items-center gap-1 text-xs text-[var(--hub-secondary)] hover:text-[var(--hub-accent)]">
          <ArrowLeft className="size-3.5" aria-hidden="true" /> 案例库
        </Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--hub-secondary)]">{title}</p>
            <h1 className="font-serif-cn text-3xl font-semibold leading-tight sm:text-4xl">
              {isFull ? "你的稿件已接收" : "快速体验已完成"}
            </h1>
          </div>
          {hasDate && <time dateTime={finishedAt} className="text-sm text-[var(--hub-secondary)]">{dateFormat.format(receivedDate)}</time>}
        </div>
      </header>

      <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1fr)]">
        <figure aria-label="期刊式成就封面" className="relative isolate mx-auto flex aspect-[5/6] w-full max-w-[31rem] flex-col justify-between overflow-hidden bg-[#101d30] px-[6%] pb-[6%] pt-[5%] text-[#fff8e9] shadow-[0_1.25rem_2.75rem_-1.75rem_#132031] ring-1 ring-[#213650]">
          {cover && <img src={cover.src} alt={cover.alt} className="absolute inset-0 size-full object-cover object-[center_45%]" />}
          <div aria-hidden="true" className="absolute inset-0 bg-linear-to-b from-[#081421]/95 via-[#081421]/5 via-42% to-[#081421]/98" />
          <div className="relative max-w-full">
            <p className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f2d7a6]/60 pb-2 text-[0.6rem] font-medium tracking-[0.16em] text-[#f4e4c5] sm:text-[0.7rem]">
              <span>CNS 阅读训练</span>
              <span>{isFull ? "模拟接收专刊" : "快速体验专刊"}</span>
            </p>
            <p className="mt-2 font-serif-en text-[clamp(2.6rem,7.4vw,5rem)] leading-[0.82] tracking-[-0.055em]">MedReader</p>
            <p className="mt-2 text-[0.62rem] font-medium uppercase tracking-[0.43em] text-[#f4e4c5] sm:text-xs">Research</p>
          </div>
          <figcaption className="relative border-t border-[#f2d7a6]/55 pt-3 sm:pt-4">
            {journal ? (
              <p className="flex flex-wrap items-baseline gap-2 text-[#f3d197]">
                <span className="text-[0.65rem] tracking-[0.12em]">模拟刊级</span>
                <span className="font-serif-en text-2xl leading-none sm:text-3xl">{journal}</span>
              </p>
            ) : <p className="text-xs font-medium text-[#f3d197]">{isFull ? tier?.journal ?? "模拟接收" : "训练完成"}</p>}
            <p lang={source ? "en" : undefined} className="mt-2 max-w-[24ch] font-serif-en text-[clamp(1.35rem,3.45vw,2.65rem)] leading-[0.98] [overflow-wrap:anywhere]">{article}</p>
          </figcaption>
        </figure>

        <div className="min-w-0 space-y-3.5 sm:space-y-4">
          <details open className="group rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)]">
            <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-4 py-3.5 text-left hover:bg-[var(--hub-highlight)] focus-visible:ring-2 focus-visible:ring-[var(--hub-accent)] sm:px-5 [&::-webkit-details-marker]:hidden">
              <Mail className="size-4 shrink-0 text-[var(--hub-accent)]" aria-hidden="true" />
              <span className="min-w-0 flex-1 font-medium">{subject}</span>
              <span className="shrink-0 text-xs text-[var(--hub-secondary)]">站内邮件</span>
              <ChevronDown className="size-4 shrink-0 text-[var(--hub-secondary)] transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-3 border-t border-[var(--hub-border)] px-4 py-4 text-sm leading-7 sm:px-5 sm:py-5">
              <dl className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2 text-xs leading-relaxed">
                <dt className="text-[var(--hub-secondary)]">发件人</dt><dd>MedReader 模拟编辑部</dd>
                <dt className="text-[var(--hub-secondary)]">收件人</dt><dd className="break-words">{authorName}</dd>
                <dt className="text-[var(--hub-secondary)]">主题</dt>
                <dd className="font-medium">{isFull ? (journal ? `${journal} · 模拟稿件接收通知` : "模拟稿件接收通知") : "快速体验完成通知"}</dd>
              </dl>
              <p className="border-t border-[var(--hub-border)] pt-3">{authorName}，您好！</p>
              {isFull ? (
                <>
                  <p>您的稿件《{article}》{revisedCount ? "已完成模拟评审及返修" : "已通过模拟评审"}，现予接收。{journal ? ` 本次评定刊级为 ${journal}。` : ""}</p>
                  <p className="text-[var(--hub-secondary)]">{accuracy === 100 ? "所有计分题均在首次作答时通过。" : `您完成了全部章节，首次通过率为 ${accuracy}%。`}</p>
                </>
              ) : <p>您已完成本案例的快速体验。可以重看解析，或在完整案例中继续投稿训练。</p>}
              <p className="text-xs text-[var(--hub-secondary)]">MedReader 模拟编辑部</p>
            </div>
          </details>

          <dl className="grid grid-cols-3 divide-x divide-[var(--hub-border)] rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)] text-center">
            {[["首次通过率", `${accuracy}%`], ["返修题数", revisedCount], ["用时", duration]].map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col-reverse gap-1 px-2 py-3 sm:py-4">
                <dt className="text-xs text-[var(--hub-secondary)]">{label}</dt>
                <dd className="font-serif-en text-2xl leading-none tabular-nums sm:text-3xl">{value}</dd>
              </div>
            ))}
          </dl>

          {source && (
            <section aria-label="原论文" className="space-y-1 px-1 text-xs leading-relaxed text-[var(--hub-secondary)]">
              <p>原论文 · {source.journal} · {source.year}{source.volume ? ` · ${source.volume}` : ""}</p>
              {source.authors && <p>{source.authors}</p>}
              {source.correction && <p>原文更正 · {source.correction}</p>}
            </section>
          )}

          <div className="flex flex-wrap gap-2">
            <Button asChild><Link href={cnsCaseHref(slug, track, true)}>重看解析</Link></Button>
            {sourceHref && <Button variant="outline" asChild><a href={sourceHref} target="_blank" rel="noopener noreferrer">查看原文 <ArrowUpRight className="size-4" aria-hidden="true" /></a></Button>}
            {!isFull && <Button variant="outline" asChild><Link href={cnsCaseHref(slug, "full")}>进入完整案例</Link></Button>}
            <Button variant="ghost" onClick={onRestart} disabled={restarting}><RotateCcw className="size-4" aria-hidden="true" /> 重新练习</Button>
          </div>
          {error && <p className="text-sm text-[var(--hub-danger,#b42318)]" role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}
