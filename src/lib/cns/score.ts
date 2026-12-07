import type {
  CnsAttemptState,
  CnsQState,
  CnsQuestion,
  CnsTier,
  CnsTrack,
} from "./types";

type QuestionForProgress = Pick<CnsQuestion, "id" | "grading">;
export type CnsAttemptProgress = CnsAttemptState & { quick?: CnsAttemptState };
export const CNS_RETRY_HINT = "回到题干，核对这一步需要回答的问题，再检查你的结论是否有相应的证据支持。";

export function doiLink(doi?: string) {
  return doi && /^10\.\d{4,9}\/[\w.():\/-]+$/i.test(doi) ? `https://doi.org/${doi}` : undefined;
}

export function cnsCaseHref(slug: string, track: CnsTrack, review = false) {
  const params = new URLSearchParams();
  if (track === "quick") params.set("track", track);
  if (review) params.set("review", "1");
  return `/app/cns/${encodeURIComponent(slug)}${params.size ? `?${params}` : ""}`;
}
export const EMPTY_Q_STATE: CnsQState = {
  attempts: 0,
  correctFirst: false,
  revealed: false,
  passed: false,
};

export function emptyAttempt(): CnsAttemptState {
  return { states: {}, startedAt: new Date().toISOString() };
}

function readTrackState(value?: CnsAttemptState): CnsAttemptState {
  if (!value?.states || typeof value.states !== "object" || Array.isArray(value.states)) return emptyAttempt();
  const { states, startedAt, finishedAt, runId } = value;
  return { states, startedAt: startedAt || new Date().toISOString(), finishedAt, runId };
}

export function readAttemptProgress(raw: string | null | undefined): CnsAttemptProgress {
  if (!raw) return emptyAttempt();
  try {
    const parsed = JSON.parse(raw) as CnsAttemptProgress | null;
    return { ...readTrackState(parsed ?? undefined), ...(parsed?.quick ? { quick: readTrackState(parsed.quick) } : {}) };
  } catch {
    return emptyAttempt();
  }
}

export function readAttemptState(raw: string | null | undefined, track: CnsTrack = "full"): CnsAttemptState {
  return selectTrack(readAttemptProgress(raw), track);
}

export function selectTrack(progress: CnsAttemptProgress, track: CnsTrack): CnsAttemptState {
  return track === "quick" ? progress.quick ?? emptyAttempt() : readTrackState(progress);
}

export function questionPassed(q: QuestionForProgress, state?: CnsQState) {
  return Boolean(state?.passed || (q.grading === "reflection" && state?.attempts));
}

export function summarize(questions: QuestionForProgress[], state: Pick<CnsAttemptState, "states">) {
  const total = questions.length;
  const graded = questions.filter((q) => q.grading !== "reflection");
  const passed = questions.filter((q) => questionPassed(q, state.states[q.id])).length;
  const answered = questions.filter((q) => (state.states[q.id]?.attempts ?? 0) > 0).length;
  const firstPass = graded.filter((q) => state.states[q.id]?.correctFirst).length;
  const revisionIds = questions.filter((q) => !questionPassed(q, state.states[q.id])).map((q) => q.id);
  const roundedAccuracy = graded.length ? Math.round((firstPass / graded.length) * 100) : 0;
  return {
    total,
    answered,
    passed,
    firstPass,
    gradedTotal: graded.length,
    revisionIds,
    accuracy: firstPass < graded.length ? Math.min(99, roundedAccuracy) : roundedAccuracy,
    finished: total > 0 && passed === total,
  };
}

export function pickTier(accuracy: number, tiers: CnsTier[]): CnsTier | undefined {
  const sorted = [...tiers].sort((a, b) => b.min - a.min);
  return sorted.find((t) => accuracy >= t.min) ?? sorted[sorted.length - 1];
}

/** 判定单选 / 数据题 */
export function judgeChoice(question: CnsQuestion, choice: string | undefined) {
  if (!choice) return false;
  return question.answer === choice;
}

/** 判定链式填空：逐空严格匹配 */
export function judgeChain(question: CnsQuestion, slots: string[] | undefined) {
  const expected = question.chainAnswer ?? [];
  if (!slots || slots.length !== expected.length) return false;
  return expected.every((value, i) => normalize(slots[i]) === normalize(value));
}

function normalize(value: string | undefined) {
  return (value ?? "")
    .replace(/\s+/g, "")
    .replace(/[【】()（）·,，。.;；:：/／]/g, "")
    .trim();
}

/** 下一题在 play 模式下的下标 */
export function firstUnansweredIndex(questions: CnsQuestion[], state: CnsAttemptState) {
  const idx = questions.findIndex((q) => (state.states[q.id]?.attempts ?? 0) === 0);
  return idx === -1 ? questions.length : idx;
}
