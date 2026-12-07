import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { findAttempt } from "@/lib/cns/attempt";
import { ensureCnsSeeded, parseJson, parseQuestions, quickCase } from "@/lib/cns/seed";
import { pickTier, readAttemptState, summarize } from "@/lib/cns/score";
import { toPublicCase } from "@/lib/cns/public";
import type { CnsTier } from "@/lib/cns/types";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "请先登录", code: "UNAUTHORIZED" }, { status: 401 });
  await ensureCnsSeeded();

  const { slug } = await params;
  const cnsCase = await db.cnsCase.findUnique({ where: { slug } });
  if (!cnsCase || cnsCase.status !== "published") return Response.json({ error: "案例不存在" }, { status: 404 });

  const track = new URL(request.url).searchParams.get("track") === "quick" ? "quick" : "full";
  const fullQuestions = parseQuestions(cnsCase.questionsJson, slug);
  const quick = track === "quick" ? quickCase(slug, fullQuestions) : null;
  if (track === "quick" && !quick) return Response.json({ error: "快速体验不存在" }, { status: 404 });

  const questions = quick?.questions ?? fullQuestions;
  const attempt = await findAttempt(user.id, cnsCase.id);
  const state = readAttemptState(attempt?.stateJson, track);
  const summary = summarize(questions, state);
  const tiers = parseJson<CnsTier[]>(cnsCase.tiersJson, []);
  return Response.json({
    case: toPublicCase({
      ...cnsCase,
      questions,
      estimatedMinutes: quick?.estimatedMinutes ?? cnsCase.estimatedMinutes,
      revealSource: summary.finished,
    }),
    track,
    attempt: {
      state,
      accuracy: summary.answered ? summary.accuracy : null,
      tier: summary.finished && track === "full" ? pickTier(summary.accuracy, tiers)?.journal ?? null : null,
      finishedAt: summary.finished ? state.finishedAt ?? (track === "full" ? attempt?.finishedAt : null) ?? null : null,
    },
  });
}
