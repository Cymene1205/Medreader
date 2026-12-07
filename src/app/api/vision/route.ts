import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resolveVisionConfig, callVisionLLM } from "@/lib/llm";
import { checkAndIncrement } from "@/lib/quota";
import { readerEvidence } from "@/lib/knowledge/search";
import { citedAnswer } from "@/lib/knowledge/shared";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const vcfg = resolveVisionConfig(req);
    const { prompt, image, history, paperContext, paperId, selection } = await req.json();
    if (!image || typeof image !== "string") {
      return NextResponse.json(
        { error: "image (base64 data URL) is required" },
        { status: 400 }
      );
    }

    let userId: string | null = null;
    let userRole: string | null = null;
    try {
      const session = await getServerSession(authOptions);
      userId = (session?.user as any)?.id ?? null;
      userRole = (session?.user as any)?.role ?? null;
    } catch {
      // ignore
    }
    const quota = await checkAndIncrement("vision", userId, req, userRole);
    if (!quota.ok) {
      return NextResponse.json(
        { error: `今日图片提问额度已用尽（${quota.count}/${quota.limit}）。明日重置。` },
        { status: 429 }
      );
    }

    const question = typeof prompt === "string" && prompt.trim() ? prompt : "请按照四段式结构解读这张科研图表。";
    const evidence = await readerEvidence(userId, typeof paperId === "string" ? paperId : null,
      [question, typeof selection === "string" ? selection.slice(0, 1800) : ""].filter(Boolean).join("\n"));
    const result = await callVisionLLM(
      vcfg,
      question,
      image,
      Array.isArray(history) ? history.filter((message) => message && (message.role === "user" || message.role === "assistant") && typeof message.content === "string") : [],
      typeof paperContext === "string" ? paperContext : undefined,
      { userId, action: "vision" },
      evidence.prompt,
    );

    const answer = citedAnswer(result, evidence.citations);
    return NextResponse.json({ answer: answer.text, citations: answer.citations });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
