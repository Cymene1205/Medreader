import { z } from "zod";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { resolveLLMConfig } from "@/lib/llm";
import { trackEvent } from "@/lib/track";
import { findAttempt, updateAttemptTrack } from "@/lib/cns/attempt";
import { answerDisplay, ownedEvidencePaper, questionEvidence } from "@/lib/cns/evidence";
import { gradeShortAnswer } from "@/lib/cns/grade";
import { ensureCnsSeeded, parseJson, parseQuestions, questionsForTrack } from "@/lib/cns/seed";
import { CNS_RETRY_HINT, EMPTY_Q_STATE, judgeChain, judgeChoice, questionPassed, readAttemptState } from "@/lib/cns/score";
import type { CnsAnswerResponse, CnsAttemptState, CnsGrade, CnsQState, CnsTier } from "@/lib/cns/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const submission = z.object({
  slug: z.string().min(1).max(160),
  qid: z.string().min(1).max(80),
  track: z.enum(["full", "quick"]).default("full"),
  choice: z.string().max(80).nullish(),
  text: z.string().max(600).optional(),
  slots: z.array(z.string().max(160)).max(40).optional(),
  elapsedMs: z.number().finite().optional(),
  expectedAttempts: z.number().int().nonnegative().optional(),
  runId: z.string().max(80).nullish(),
});

const failure = (error: string, status: number) => Response.json({ error }, { status });
const stale = () => failure("这道题的进度已在其他窗口更新，请刷新后继续。", 409);

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return failure("请先登录", 401);
  const submitted = submission.safeParse(await request.json().catch(() => null));
  if (!submitted.success) return failure("作答参数无效", 400);
  const body = submitted.data;

  await ensureCnsSeeded();
  const cnsCase = await db.cnsCase.findUnique({ where: { slug: body.slug } });
  if (!cnsCase || cnsCase.status !== "published") return failure("案例不存在", 404);
  const questions = questionsForTrack(cnsCase.slug, parseQuestions(cnsCase.questionsJson, cnsCase.slug), body.track);
  const question = questions.find((item) => item.id === body.qid);
  if (!question) return failure("该练习中没有这道题", 404);

  const current = await findAttempt(user.id, cnsCase.id);
  const snapshot = readAttemptState(current?.stateJson, body.track);
  const previous = snapshot.states[question.id] ?? EMPTY_Q_STATE;
  if (questionPassed(question, previous) ||
      (body.expectedAttempts !== undefined && body.expectedAttempts !== previous.attempts) ||
      (body.runId !== undefined && body.runId !== (snapshot.runId ?? null))) return stale();

  const tiers = parseJson<CnsTier[]>(cnsCase.tiersJson, []);
  const save = (change: (state: CnsQState) => CnsQState) => updateAttemptTrack(user.id, cnsCase.id, body.track, questions, tiers,
    (state: CnsAttemptState) => {
      const before = state.states[question.id] ?? EMPTY_Q_STATE;
      if (state.runId !== snapshot.runId || before.attempts !== previous.attempts || questionPassed(question, before)) return null;
      return { ...state, states: { ...state.states, [question.id]: change(before) } };
    });

  const choice = body.choice ?? undefined;
  const text = body.text?.trim();
  const slots = body.slots;
  let correct: boolean;
  let grade: CnsGrade | null = null;
  if (question.kind === "short_answer") {
    if (!text || text.length < 2) return failure("请先作答", 400);
    if (question.grading === "reflection") {
      correct = true;
    } else {
      let error = "评分服务暂时不可用。答案已保存，可以稍后重试。";
      try {
        grade = await gradeShortAnswer({
          cfg: resolveLLMConfig(request),
          stem: question.stem, lead: question.lead, reference: question.reference, rubric: question.rubric,
          answer: text, userId: user.id, signal: request.signal,
        });
      } catch {
        error = "请先在「模型与 API」配置评分模型。答案已保存，可以配置后重试。";
      }
      if (!grade) {
        const saved = await save((state) => ({ ...state, draftText: text }));
        return saved ? failure(error, 503) : stale();
      }
      correct = grade.verdict === "pass";
    }
  } else if (question.kind === "chain_fill") {
    if (!slots || slots.length !== question.slots?.length || slots.some((slot) => !slot.trim())) return failure("请填写每一环", 400);
    correct = judgeChain(question, slots);
  } else {
    if (!choice || !question.options.some((option) => option.key === choice)) return failure("请选择一个选项", 400);
    correct = judgeChoice(question, choice);
  }

  const attempts = previous.attempts + 1;
  const elapsedMs = Math.min(3_600_000, Math.max(0, Math.round(body.elapsedMs ?? 0)));
  const firstFeedback = grade?.feedback || (choice ? question.why[choice] : null) || CNS_RETRY_HINT;
  const saved = await save((state) => ({
    ...state,
    attempts,
    passed: correct,
    correctFirst: state.correctFirst || (correct && attempts === 1 && question.grading !== "reflection"),
    revealed: state.revealed || (!correct && attempts >= 2),
    ms: (state.ms ?? 0) + elapsedMs,
    lastChoice: choice,
    lastText: question.kind === "short_answer" ? text : undefined,
    lastSlots: question.kind === "chain_fill" ? slots : undefined,
    lastGrade: grade ?? undefined,
    draftText: undefined,
    firstMistake: !correct && attempts === 1 ? {
      choice, text: question.kind === "short_answer" ? text : undefined,
      slots: question.kind === "chain_fill" ? slots : undefined,
      feedback: firstFeedback,
    } : state.firstMistake,
  }));
  if (!saved) return stale();

  const { summary } = saved;
  const state = saved.state.states[question.id];
  const reveal = correct || state.revealed;
  const paperId = await ownedEvidencePaper(user.id, cnsCase.paperId, [question]);
  const payload: CnsAnswerResponse = {
    correct,
    revealed: state.revealed,
    passed: state.passed,
    answerText: reveal && (question.grading !== "reflection" || question.rubric.length > 0) ? answerDisplay(question) : null,
    reference: reveal && question.kind === "short_answer" ? question.reference : null,
    teach: reveal ? question.teach : "",
    why: !correct && attempts === 1 && !grade ? firstFeedback : null,
    newFlaw: reveal ? question.newFlaw : null,
    grade,
    evidence: questionEvidence(question, paperId),
    state,
    reveal: summary.finished ? parseJson<CnsAnswerResponse["reveal"]>(cnsCase.sourceJson, null) : null,
    finishedAt: saved.state.finishedAt,
    answeredCount: summary.answered,
    firstPassCount: summary.firstPass,
    total: summary.total,
    finished: summary.finished,
  };

  void db.cnsQuestionEvent.create({
    data: {
      attemptId: saved.id, caseId: cnsCase.id, qId: question.id,
      chosen: question.kind === "short_answer" ? grade?.verdict ?? null : choice ?? null,
      correct, attemptNo: attempts, ms: elapsedMs,
    },
  }).catch(() => undefined);
  void trackEvent(user.id, "cns_answer", `${cnsCase.slug}:${body.track}:${question.id}:${correct ? "1" : "0"}`);
  return Response.json(payload);
}
