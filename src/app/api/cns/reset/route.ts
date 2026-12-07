import { randomUUID } from "node:crypto";
import { z } from "zod";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { updateAttemptTrack } from "@/lib/cns/attempt";
import { emptyAttempt } from "@/lib/cns/score";
import { parseQuestions, questionsForTrack } from "@/lib/cns/seed";

export const runtime = "nodejs";

const resetBody = z.object({
  slug: z.string().min(1).max(160),
  track: z.enum(["full", "quick"]).default("full"),
});

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
  const parsed = resetBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "参数无效" }, { status: 400 });
  const { slug, track } = parsed.data;
  const cnsCase = await db.cnsCase.findUnique({ where: { slug } });
  if (!cnsCase || cnsCase.status !== "published") return Response.json({ error: "案例不存在" }, { status: 404 });
  const questions = questionsForTrack(slug, parseQuestions(cnsCase.questionsJson, slug), track);
  if (!questions.length) return Response.json({ error: "练习不存在" }, { status: 404 });
  const state = { ...emptyAttempt(), runId: randomUUID() };
  const saved = await updateAttemptTrack(user.id, cnsCase.id, track, questions, [], () => state);
  if (!saved) return Response.json({ error: "进度正在更新，请重试" }, { status: 409 });
  return Response.json({ ok: true, state: saved.state });
}
