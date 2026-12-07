import { db } from "@/lib/db";
import { emptyAttempt, pickTier, readAttemptProgress, selectTrack, summarize } from "./score";
import type { CnsAttemptState, CnsQuestion, CnsTier, CnsTrack } from "./types";

export async function findAttempt(userId: string, caseId: string) {
  return db.cnsAttempt.findUnique({ where: { userId_caseId: { userId, caseId } } });
}

export async function updateAttemptTrack(
  userId: string,
  caseId: string,
  track: CnsTrack,
  questions: CnsQuestion[],
  tiers: CnsTier[],
  change: (state: CnsAttemptState) => CnsAttemptState | null,
) {
  let attempt = await db.cnsAttempt.upsert({
    where: { userId_caseId: { userId, caseId } },
    create: { userId, caseId, stateJson: JSON.stringify(emptyAttempt()) },
    update: {},
  });
  for (let retry = 0; retry < 5; retry++) {
    const progress = readAttemptProgress(attempt.stateJson);
    const state = change(selectTrack(progress, track));
    if (!state) return null;
    const summary = summarize(questions, state);
    state.finishedAt = summary.finished ? state.finishedAt ?? new Date().toISOString() : undefined;
    const updated = track === "quick" ? { ...progress, quick: state } : { ...state, quick: progress.quick };

    // Both tracks share one row. Check the previously read JSON before saving either.
    const result = await db.cnsAttempt.updateMany({
      where: { id: attempt.id, stateJson: attempt.stateJson },
      data: {
        stateJson: JSON.stringify(updated),
        ...(track === "full" ? {
          answeredCount: summary.answered,
          firstPassCount: summary.firstPass,
          accuracy: summary.answered ? summary.accuracy : null,
          tier: summary.finished ? pickTier(summary.accuracy, tiers)?.journal ?? null : null,
          finishedAt: state.finishedAt ? new Date(state.finishedAt) : null,
        } : {}),
      },
    });
    if (result.count) return { id: attempt.id, state, summary };
    const latest = await findAttempt(userId, caseId);
    if (!latest) return null;
    attempt = latest;
  }
  return null;
}
