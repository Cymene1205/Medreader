import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { ensureCnsSeeded, parseJson, parseQuestions, quickCase } from "@/lib/cns/seed";
import { pickTier, readAttemptState, summarize } from "@/lib/cns/score";
import type { CnsTier } from "@/lib/cns/types";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "请先登录", code: "UNAUTHORIZED" }, { status: 401 });
  await ensureCnsSeeded();

  const cases = await db.cnsCase.findMany({
    where: { status: "published" },
    orderBy: { createdAt: "asc" },
    select: { id: true, slug: true, title: true, subtitle: true, summary: true, estimatedMinutes: true,
      questionCount: true, journal: true, questionsJson: true, tiersJson: true },
  });
  const attempts = await db.cnsAttempt.findMany({
    where: { userId: user.id, caseId: { in: cases.map((c) => c.id) } },
    select: { caseId: true, stateJson: true, finishedAt: true },
  });
  const byCase = new Map(attempts.map((record) => [record.caseId, record]));

  return Response.json({
    cases: cases.map(({ id, questionsJson, tiersJson, ...item }) => {
      const record = byCase.get(id);
      const questions = parseQuestions(questionsJson, item.slug);
      const fullState = readAttemptState(record?.stateJson);
      const full = summarize(questions, fullState);
      const quick = quickCase(item.slug, questions);
      const quickProgress = quick ? summarize(quick.questions, readAttemptState(record?.stateJson, "quick")) : null;
      return {
        ...item,
        attempt: record && full.answered ? {
          caseId: id,
          accuracy: full.accuracy,
          tier: full.finished ? pickTier(full.accuracy, parseJson<CnsTier[]>(tiersJson, []))?.journal ?? null : null,
          finishedAt: full.finished ? fullState.finishedAt ?? record.finishedAt : null,
          answeredCount: full.answered,
          firstPassCount: full.firstPass,
        } : null,
        quick: quick && quickProgress ? {
          estimatedMinutes: quick.estimatedMinutes,
          questionCount: quick.questions.length,
          answeredCount: quickProgress.answered,
          passedCount: quickProgress.passed,
          finished: quickProgress.finished,
        } : null,
      };
    }),
  });
}
