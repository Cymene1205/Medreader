"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { refreshLLMHeaders } from "@/components/llm-settings-dialog";
import { cn } from "@/lib/utils";
import { CNS_RETRY_HINT, pickTier, questionPassed, summarize } from "@/lib/cns/score";
import { CnsAchievement } from "./cns-achievement";
import { CnsEvidenceLinks } from "./cns-evidence";
import type {
  CnsAnswerResponse,
  CnsAttemptState,
  CnsBackgroundBlock,
  CnsPublicQuestion,
  CnsQState,
  CnsStage,
  CnsTier,
  CnsTrack,
} from "@/lib/cns/types";

type Props = {
  slug: string;
  track: CnsTrack;
  title: string;
  subtitle: string;
  authorName: string;
  stages: CnsStage[];
  tiers: CnsTier[];
  background: { blocks: CnsBackgroundBlock[]; paradox: string };
  questions: CnsPublicQuestion[];
  initialState: CnsAttemptState;
  initialReveal: CnsAnswerResponse["reveal"];
};

type Mode = "brief" | "play" | "revision" | "chapter-done" | "done";

const panel =
  "min-w-0 rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)] p-4 sm:p-6";

export function CnsPlayer({
  slug,
  track,
  title,
  subtitle,
  authorName,
  stages,
  tiers,
  background,
  questions,
  initialState,
  initialReveal,
}: Props) {
  const [states, setStates] = useState<Record<string, CnsQState>>(initialState.states ?? {});
  const [runId, setRunId] = useState(initialState.runId ?? null);
  const [mode, setMode] = useState<Mode>(() => summarize(questions, initialState).finished ? "done" : "brief");
  const [finishedAt, setFinishedAt] = useState(initialState.finishedAt);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [slots, setSlots] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<CnsAnswerResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(() => Math.floor(Object.values(initialState.states).reduce((sum, q) => sum + (q.ms ?? 0), 0) / 1000));
  const [reveal, setReveal] = useState<CnsAnswerResponse["reveal"]>(initialReveal ?? null);
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [revisionIds, setRevisionIds] = useState<string[]>([]);
  const questionStart = useRef<number>(Date.now());
  const feedbackRef = useRef<HTMLDivElement>(null);
  const questionHeading = useRef<HTMLHeadingElement>(null);

  const chapters = useMemo(() => {
    const stageById = new Map(stages.map((stage) => [stage.id, stage]));
    const stageIds = new Set(questions.map((question) => question.stage));
    const orderedIds = new Set([...stageById.keys(), ...stageIds]);
    return [...orderedIds].filter((id) => stageIds.has(id)).map((id) => ({
      ...stageById.get(id),
      id,
      label: stageById.get(id)?.label ?? id,
      questions: questions.filter((question) => question.stage === id),
    }));
  }, [questions, stages]);
  const chapterProgress = chapters.map((chapter) => ({ ...chapter, ...summarize(chapter.questions, { states }) }));
  const chapter = chapterProgress.find((item) => item.id === chapterId);
  const chapterQuestions = chapter?.questions ?? [];
  const revisionQueue = chapterQuestions.filter((question) => revisionIds.includes(question.id));
  const revisionLeft = revisionQueue.filter((question) => !questionPassed(question, states[question.id])).length;
  const queue = mode === "revision" ? revisionQueue : chapterQuestions;
  const safeIndex = queue.length ? Math.min(index, queue.length - 1) : 0;
  const current = mode === "play" || mode === "revision" ? queue[safeIndex] : undefined;
  const nextChapter = chapterProgress.find((item) => !item.finished);
  const followingChapter = chapterProgress.slice(chapterProgress.findIndex((item) => item.id === chapterId) + 1)
    .find((item) => !item.finished) ?? nextChapter;

  const questionKey = `${mode}/${current?.id ?? ""}`;
  const [previousQuestion, setPreviousQuestion] = useState<string | null>(null);
  if (questionKey !== previousQuestion) {
    setPreviousQuestion(questionKey);
    setChoice(null);
    setText(current ? states[current.id]?.draftText ?? "" : "");
    setSlots([]);
    setFeedback(null);
    setError(null);
  }

  useEffect(() => {
    questionStart.current = Date.now();
    questionHeading.current?.focus();
  }, [current?.id, mode]);

  useEffect(() => {
    if (mode !== "play" && mode !== "revision") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [mode]);

  const { total, passed, firstPass, gradedTotal, answered: answeredCount, accuracy, finished } = summarize(questions, { states });
  const pct = total ? Math.round(passed * 100 / total) : 0;

  function startChapter(id: string) {
    const selected = chapterProgress.find((item) => item.id === id);
    if (!selected || busy) return;
    setChapterId(id);
    setIndex(0);
    if (selected.finished) {
      setMode("chapter-done");
      return;
    }
    const outstanding = selected.questions.findIndex((question) => {
      const state = states[question.id];
      return !state?.attempts || (!questionPassed(question, state) && !state.revealed);
    });
    if (outstanding < 0) {
      setRevisionIds(selected.revisionIds);
      setMode("revision");
      return;
    }
    setIndex(outstanding);
    setMode("play");
  }

  async function submit() {
    if (!current || busy) return;
    if (current.kind === "short_answer" && text.trim().length < 2) {
      setError("请先作答（至少写一句）");
      return;
    }
    if (current.kind === "single_choice" || current.kind === "data_choice") {
      if (!choice) {
        setError("请选择一个选项");
        return;
      }
    }
    if (current.kind === "chain_fill") {
      const blank = (current.slots ?? []).filter((_, i) => !slots[i]).length;
      if (blank > 0) {
        setError("每一环都要选");
        return;
      }
    }

    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/cns/answer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(current.kind === "short_answer" && current.grading !== "reflection" ? refreshLLMHeaders() : {}),
        },
        body: JSON.stringify({
          slug,
          track,
          qid: current.id,
          choice,
          text,
          slots,
          elapsedMs: Date.now() - questionStart.current,
          expectedAttempts: states[current.id]?.attempts ?? 0,
          runId,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error ?? "提交失败，请重试");
        return;
      }
      const payload = data as CnsAnswerResponse;
      setStates((prev) => ({ ...prev, [current.id]: payload.state }));
      setFeedback(payload);
      if (payload.finished) {
        setReveal(payload.reveal);
        setFinishedAt(payload.finishedAt);
      }
      requestAnimationFrame(() => feedbackRef.current?.focus());
    } catch {
      setError("网络异常，请重试");
    } finally {
      setBusy(false);
    }
  }

  function retry() {
    setFeedback(null);
    setError(null);
    questionStart.current = Date.now();
  }

  function next() {
    if (!chapter) return;
    if (chapter.finished) {
      setMode("chapter-done");
      return;
    }
    if (mode === "play") {
      const unanswered = chapterQuestions.findIndex((question) => !states[question.id]?.attempts);
      if (unanswered >= 0) {
        setIndex(unanswered);
        return;
      }
    }
    const nextRevision = mode === "revision" ? queue.findIndex((question, i) =>
      i > safeIndex && !questionPassed(question, states[question.id])) : -1;
    if (nextRevision >= 0) {
      setIndex(nextRevision);
      return;
    }
    setRevisionIds(chapter.revisionIds);
    setIndex(0);
    setMode("revision");
    retry();
  }

  async function restart() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/cns/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, track }),
      });
      const reset = await response.json();
      if (!response.ok) {
        setError(reset.error || "重开失败，请重试。");
        return;
      }
      setRunId(reset.state.runId ?? null);
      setStates({});
      setFeedback(null);
      setReveal(null);
      setFinishedAt(undefined);
      setSeconds(0);
      setMode("brief");
      setChapterId(null);
      setRevisionIds([]);
      setIndex(0);
    } catch {
      setError("重开失败，请检查连接后重试。");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "done") {
    return (
      <CnsAchievement
        slug={slug}
        title={title}
        authorName={authorName}
        track={track}
        source={reveal}
        tier={pickTier(accuracy, tiers)}
        accuracy={accuracy}
        revisedCount={gradedTotal - firstPass}
        duration={formatTime(seconds)}
        finishedAt={finishedAt}
        restarting={busy}
        error={error}
        onRestart={restart}
      />
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/app/cns"
            className="inline-flex items-center gap-1 text-xs text-[var(--hub-secondary)] hover:text-[var(--hub-accent)]"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" /> 案例库
          </Link>
          <h1 className="mt-1 font-serif-cn text-2xl font-semibold leading-snug sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-[var(--hub-secondary)]">{track === "quick" ? "快速体验" : "完整案例"}{subtitle ? ` · ${subtitle}` : ""}</p>
        </div>
        <div className="flex items-center gap-4 text-xs tabular-nums text-[var(--hub-secondary)]">
          <span>
            首次通过 <b className="text-[var(--hub-text)]">{firstPass}</b>/{gradedTotal}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden="true" />
            {formatTime(seconds)}
          </span>
        </div>
      </header>

      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--hub-border)]">
        <div className="h-full bg-[var(--hub-accent-fill)] transition-all" style={{ width: `${pct}%` }} />
      </div>

      <div className={cn("grid gap-4", mode !== "brief" && "lg:grid-cols-[minmax(0,1fr)_12rem]")}>
        <main className="min-w-0">
          {mode === "brief" ? (
            <section className={panel}>
              <h2 className="font-serif-cn text-xl font-semibold">章节目录</h2>
              <p className="mt-1 text-sm text-[var(--hub-secondary)]">共 {chapterProgress.length} 章、{total} 题。每次提交后保存进度，可分开完成。</p>
              <details className="mt-4 rounded-md border border-[var(--hub-border)] px-3 py-2" open={!answeredCount || undefined}>
                <summary className="cursor-pointer text-sm font-semibold">背景简报</summary>
                <div className="mt-3 space-y-3">
                  {background.blocks.map((block) => (
                    <p key={block.label} className="text-sm leading-7">
                      <span className="mr-2 font-semibold text-[var(--hub-accent)]">{block.label}</span>
                      {block.text}
                    </p>
                  ))}
                  {background.paradox && <p className="rounded-md bg-[var(--hub-highlight)] p-3 text-sm leading-7">{background.paradox}</p>}
                </div>
              </details>
              <ol className="mt-4 space-y-2">
                {chapterProgress.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => startChapter(item.id)} className={cn(
                      "flex w-full items-center gap-3 rounded-md border px-3 py-3 text-left hover:bg-[var(--hub-highlight)]",
                      item.id === nextChapter?.id ? "border-[var(--hub-accent)]" : "border-[var(--hub-border)]",
                    )}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{item.label}</span>
                        {item.caption && <span className="mt-1 block text-xs text-[var(--hub-secondary)]">{item.caption}</span>}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-[var(--hub-secondary)]">{item.passed}/{item.total} 已完成</span>
                      <ChevronRight className="size-4 shrink-0 text-[var(--hub-accent)]" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                {nextChapter && <Button onClick={() => startChapter(nextChapter.id)}>
                  {answeredCount ? "继续训练" : "开始第一章"}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>}
                {finished && <Button onClick={() => setMode("done")}>查看成就页</Button>}
              </div>
            </section>
          ) : null}

          {mode === "chapter-done" && chapter ? (
            <section className={panel}>
              <h2 className="font-serif-cn text-xl font-semibold">{chapter.label} · 已完成</h2>
              <p className="mt-2 text-sm text-[var(--hub-secondary)]">
                本章 {chapter.passed}/{chapter.total} 题已完成
                {chapter.gradedTotal > 0 && <>，首次通过 {chapter.firstPass}/{chapter.gradedTotal} 题</>}。
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {finished ? <Button onClick={() => setMode("done")}>查看成就页</Button>
                  : followingChapter && <Button onClick={() => startChapter(followingChapter.id)}>继续 · {followingChapter.label}</Button>}
                <Button variant="outline" onClick={() => setMode("brief")}>返回章节目录</Button>
              </div>
            </section>
          ) : null}

          {current && chapter ? (
            <section className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[var(--hub-highlight)] px-2.5 py-1 text-xs font-medium text-[var(--hub-accent)]">
                  {mode === "revision" ? "返修 · " : ""}
                  {chapter.label}
                </span>
                <span className="text-xs tabular-nums text-[var(--hub-secondary)]">
                  {mode === "revision" ? <>本章剩余 {revisionLeft} 题</> : <>本章第 {safeIndex + 1} / {chapter.total} 题</>}
                </span>
              </div>

              <h2 ref={questionHeading} tabIndex={-1} className="mt-3 font-serif-cn text-xl font-semibold leading-snug outline-none">{current.title}</h2>

              {current.lead ? (
                <p className="mt-2 text-sm leading-7 text-[var(--hub-secondary)]">{current.lead}</p>
              ) : null}
              {current.embed ? (
                <p className="mt-1 text-sm italic leading-7 text-[var(--hub-secondary)]">{current.embed}</p>
              ) : null}

              {current.image ? (
                <figure className="mt-3 rounded-md border border-[var(--hub-border)] bg-[var(--hub-background)] p-2">
                  <a href={current.image.src} target="_blank" rel="noopener noreferrer" title="打开原图">
                    <img
                      src={current.image.src}
                      alt={current.image.caption ?? "原文数据图"}
                      loading="lazy"
                      className="mx-auto max-h-[70vh] w-auto max-w-full rounded-sm"
                    />
                  </a>
                  {current.image.caption ? (
                    <figcaption className="mt-2 px-1 text-xs leading-5 text-[var(--hub-secondary)]">
                      {current.image.caption} · 点击图片查看原图
                    </figcaption>
                  ) : null}
                </figure>
              ) : current.data ? (
                <div className="mt-3 rounded-md border border-[var(--hub-border)] bg-[var(--hub-background)] p-3 text-sm leading-7">
                  <span className="mr-2 font-semibold text-[var(--hub-accent)]">题干数据</span>
                  {current.data}
                </div>
              ) : null}

              <p className="mt-4 whitespace-pre-line font-medium leading-7">{current.stem}</p>

              {current.kind === "single_choice" || current.kind === "data_choice" ? (
                <div className="mt-3 space-y-2" role="radiogroup" aria-label="选项">
                  {current.options.map((option) => {
                    const active = choice === option.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setChoice(option.key)}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-md border px-3 py-2.5 text-left text-sm leading-relaxed transition-colors",
                          active
                            ? "border-[var(--hub-accent)] bg-[var(--hub-highlight)]"
                            : "border-[var(--hub-border)] hover:bg-[var(--hub-highlight)]",
                        )}
                      >
                        <span className="mt-0.5 font-semibold tabular-nums text-[var(--hub-accent)]">
                          {option.key}
                        </span>
                        <span>{option.text}</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {current.kind === "chain_fill" ? (
                <div className="mt-4 space-y-2">
                  {(current.slots ?? []).map((slot, i) => (
                    <div key={slot.id} className="grid grid-cols-[4.8rem_minmax(0,1fr)] items-center gap-2">
                      <span className="text-sm text-[var(--hub-secondary)]">{slot.label}</span>
                      <select
                        value={slots[i] ?? ""}
                        onChange={(event) => {
                          const value = event.target.value;
                          setSlots((prev) => {
                            const copy = [...prev];
                            copy[i] = value;
                            return copy;
                          });
                        }}
                        className="w-full rounded-md border border-[var(--hub-border)] bg-[var(--hub-background)] px-2 py-1.5 text-sm"
                      >
                        <option value="">— 选择 —</option>
                        {(current.wordbank ?? []).map((word) => (
                          <option key={word} value={word}>
                            {word}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : null}

              {current.kind === "short_answer" ? (
                <div className="mt-4">
                  <Textarea
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    maxLength={500}
                    rows={5}
                    placeholder={current.grading === "reflection" ? "写下你的思考，提交后继续。" : "用自己的话回答，覆盖关键要素即可。"}
                    className="min-h-32 bg-[var(--hub-background)] leading-7"
                  />
                  <p className="mt-1 text-right text-xs tabular-nums text-[var(--hub-secondary)]">
                    {text.length}/500
                  </p>
                </div>
              ) : null}

              {error ? (
                <p className="mt-3 text-sm text-[var(--hub-danger,#b42318)]" role="alert">
                  {error}
                </p>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {!feedback ? (
                  <Button onClick={submit} disabled={busy}>
                    {busy ? "评审中…" : "提交"}
                  </Button>
                ) : feedback.passed || feedback.revealed ? (
                  <Button onClick={next}>
                    {chapter.finished ? "完成本章" : mode === "play" && chapter.answered === chapter.total ? "本章返修" : "下一题"}
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button onClick={retry} variant="outline">
                    再试一次
                  </Button>
                )}
                <Button variant="ghost" onClick={() => setMode("brief")} disabled={busy}>章节目录</Button>
              </div>

              {feedback ? (
                <div
                  ref={feedbackRef}
                  tabIndex={-1}
                  className={cn(
                    "mt-4 rounded-md border p-3 text-sm leading-7 outline-none",
                    feedback.correct
                      ? "border-[var(--hub-accent)] bg-[var(--hub-highlight)]"
                      : "border-[var(--hub-border)] bg-[var(--hub-background)]",
                  )}
                  aria-live="polite"
                >
                  <p className="mb-1 flex items-center gap-1.5 font-semibold">
                    {feedback.correct ? (
                      <>
                        <Check className="size-4 text-[var(--hub-accent)]" aria-hidden="true" /> {current.grading === "reflection" ? "思考已记录" : "通过"}
                      </>
                    ) : feedback.revealed ? (
                      <>
                        <X className="size-4" aria-hidden="true" /> 大修：正确答案
                      </>
                    ) : (
                      <>审稿意见</>
                    )}
                  </p>

                  {feedback.why ? (
                    <p className="mb-1">{feedback.why}</p>
                  ) : !feedback.correct && !feedback.revealed && !feedback.grade ? (
                    <p className="mb-1">{CNS_RETRY_HINT}</p>
                  ) : null}

                  {feedback.grade ? (
                    <div className="mb-2 space-y-1">
                      <p>{feedback.grade.feedback}</p>
                      {feedback.grade.miss.length > 0 && !feedback.passed ? (
                        <p className="text-[var(--hub-secondary)]">
                          还差：{feedback.grade.miss.join("；")}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {feedback.answerText ? (
                    <p className="font-medium">答案：{feedback.answerText}</p>
                  ) : feedback.reference ? <p className="font-medium">参考示例 · {feedback.reference}</p> : null}
                  {feedback.teach ? <p className="mt-1">{feedback.teach}</p> : null}
                  {feedback.newFlaw ? (
                    <p className="mt-1 text-[var(--hub-secondary)]">留下：{feedback.newFlaw}</p>
                  ) : null}
                  <CnsEvidenceLinks evidence={feedback.evidence} />
                </div>
              ) : null}
            </section>
          ) : null}
        </main>

        {mode !== "brief" && <aside>
          <nav aria-label="章节进度" className="rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)] p-3">
            <h3 className="mb-2 text-xs font-medium text-[var(--hub-secondary)]">章节进度</h3>
            <ol className="space-y-1">
              {chapterProgress.map((item) => (
                <li key={item.id}>
                  <button type="button" aria-current={item.id === chapterId ? "step" : undefined}
                    onClick={() => startChapter(item.id)} disabled={busy || (item.id === chapterId && Boolean(current))}
                    className={cn("flex w-full gap-2 rounded-md px-2 py-2 text-left text-xs leading-relaxed hover:bg-[var(--hub-highlight)]",
                      item.id === chapterId && "bg-[var(--hub-highlight)]")}>
                    {item.finished ? <Check className="size-3.5 shrink-0 text-[var(--hub-accent)]" aria-hidden="true" /> : null}
                    <span className="flex-1">{item.label}</span>
                    <span className="shrink-0 tabular-nums text-[var(--hub-secondary)]">{item.passed}/{item.total}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </aside>}

      </div>
    </div>
  );
}

function formatTime(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
