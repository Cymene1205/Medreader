import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { CnsEvidenceLinks } from "./cns-evidence";
import { answerDisplay, questionEvidence } from "@/lib/cns/evidence";
import { CNS_RETRY_HINT, cnsCaseHref, doiLink, summarize } from "@/lib/cns/score";
import type { CnsAnswerResponse, CnsAttemptState, CnsQuestion, CnsQState, CnsStage, CnsTrack } from "@/lib/cns/types";

const panel = "min-w-0 rounded-lg border border-[var(--hub-border)] bg-[var(--hub-surface)] p-4 sm:p-5";

function submittedAnswer(question: CnsQuestion, submission?: { choice?: string; text?: string; slots?: string[] }) {
  if (submission?.text) return submission.text;
  if (submission?.slots?.length) return submission.slots.join(" → ");
  const option = question.options.find(({ key }) => key === submission?.choice);
  return option ? `${option.key}. ${option.text}` : submission?.choice;
}

function ReviewItem({ question, state, stage, paperId, missed, expanded }: {
  question: CnsQuestion;
  state: CnsQState;
  stage: string;
  paperId: string | null;
  missed: boolean;
  expanded?: boolean;
}) {
  const attempt = submittedAnswer(question, { choice: state.lastChoice, text: state.lastText, slots: state.lastSlots });
  const first = submittedAnswer(question, state.firstMistake);
  const feedback = state.firstMistake?.feedback || (state.firstMistake?.choice ? question.why[state.firstMistake.choice] : "") || state.lastGrade?.feedback || (missed ? CNS_RETRY_HINT : "");
  const answer = question.grading === "reflection" && !question.rubric.length ? "" : answerDisplay(question);
  return (
    <details className={panel} open={expanded}>
      <summary className="cursor-pointer font-medium leading-relaxed">
        <span className="mr-2 text-xs text-[var(--hub-accent)]">{stage}</span>{question.title}
      </summary>
      <div className="mt-4 space-y-3 border-t border-[var(--hub-border)] pt-3 text-sm leading-7">
        <p>{question.stem}</p>
        {question.image ? (
          <figure className="rounded-md border border-[var(--hub-border)] p-2">
            <a href={question.image.src} target="_blank" rel="noopener noreferrer">
              <img
                src={question.image.src}
                alt={question.image.caption ?? "原文数据图"}
                loading="lazy"
                className="mx-auto max-h-[60vh] w-auto max-w-full"
              />
            </a>
            {question.image.caption ? <figcaption className="mt-1 text-xs text-[var(--hub-secondary)]">{question.image.caption}</figcaption> : null}
          </figure>
        ) : question.data ? (
          <p className="text-[var(--hub-secondary)]">{question.data}</p>
        ) : null}
        {first && <div><h3 className="font-semibold">你的首答</h3><p className="whitespace-pre-wrap break-words">{first}</p></div>}
        {attempt && (!first || first !== attempt) && <div><h3 className="font-semibold">{missed ? "最后保存的作答" : "你的作答"}</h3><p className="whitespace-pre-wrap break-words">{attempt}</p></div>}
        {feedback && <div><h3 className="font-semibold">审稿反馈</h3><p>{feedback}</p></div>}
        {answer && <div className="rounded-md bg-[var(--hub-highlight)] p-3"><h3 className="font-semibold">参考解析</h3><p>{answer}</p></div>}
        {question.teach && <p>{question.teach}</p>}
        {question.newFlaw && <p className="text-[var(--hub-secondary)]">{question.newFlaw}</p>}
        <CnsEvidenceLinks evidence={questionEvidence(question, paperId)} />
      </div>
    </details>
  );
}

export function CnsReview({ slug, title, questions, stages, state, track, source, paperId }: {
  slug: string;
  title: string;
  questions: CnsQuestion[];
  stages: CnsStage[];
  state: CnsAttemptState;
  track: CnsTrack;
  source: CnsAnswerResponse["reveal"];
  paperId: string | null;
}) {
  const summary = summarize(questions, state);
  const missed = questions.filter((q) => q.grading !== "reflection" && !state.states[q.id]?.correctFirst);
  const missedIds = new Set(missed.map((q) => q.id));
  const other = questions.filter((q) => !missedIds.has(q.id));
  const href = doiLink(source?.doi);

  return (
    <div className="space-y-6">
      <Link href={cnsCaseHref(slug, track)} className="inline-flex items-center gap-1.5 text-sm text-[var(--hub-secondary)] hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> 返回成就页
      </Link>
      <header>
        <h1 className="font-serif-cn text-3xl font-semibold">作答复盘</h1>
        <p className="mt-2 text-sm text-[var(--hub-secondary)]">{title} · 首次通过率 {summary.accuracy}%</p>
      </header>
      {source && (
        <section className={panel} aria-label="案例原文">
          <p className="text-sm font-semibold">{source.title}</p>
          <p className="mt-1 text-sm text-[var(--hub-secondary)]">{source.journal} · {source.year}</p>
          {href && <a href={href} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm text-[var(--hub-accent)] hover:underline">
            打开原文 <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>}
        </section>
      )}
      <section className="space-y-2" aria-labelledby="missed-cns-title">
        <h2 id="missed-cns-title" className="font-serif-cn text-xl font-semibold">首答失误 · {missed.length} 题</h2>
        {!missed.length && <p className="text-sm text-[var(--hub-secondary)]">计分题首答全部通过。</p>}
        {missed.map((question, index) => <ReviewItem key={question.id} question={question} state={state.states[question.id]}
          stage={stages.find((stage) => stage.id === question.stage)?.label ?? question.stage} paperId={paperId} missed expanded={index === 0} />)}
      </section>
      <section className="space-y-2" aria-labelledby="other-cns-title">
        <h2 id="other-cns-title" className="font-serif-cn text-xl font-semibold">其余题目</h2>
        {other.map((question) => <ReviewItem key={question.id} question={question} state={state.states[question.id]}
          stage={stages.find((stage) => stage.id === question.stage)?.label ?? question.stage} paperId={paperId} missed={false} />)}
      </section>
    </div>
  );
}
