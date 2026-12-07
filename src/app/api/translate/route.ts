import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resolveLLMConfig, callLLM } from "@/lib/llm";
import { checkAndIncrement } from "@/lib/quota";
import { readerEvidence } from "@/lib/knowledge/search";
import { citedAnswer } from "@/lib/knowledge/shared";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  try {
    const cfg = resolveLLMConfig(req);
    const { text, target = "中文", paperId } = await req.json();
    if (!text || typeof text !== "string") {
      return NextResponse.json({ error: "text is required" }, { status: 400 });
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
    const quota = await checkAndIncrement("translate", userId, req, userRole);
    if (!quota.ok) {
      return NextResponse.json(
        { error: `今日翻译额度已用尽（${quota.count}/${quota.limit}）。明日重置。` },
        { status: 429 }
      );
    }

    const evidence = await readerEvidence(userId, typeof paperId === "string" ? paperId : null, text, "translation");
    const result = await callLLM(
      cfg,
      [
        {
          role: "system",
          content:
            "你是一位专业的科技文献翻译。把用户给定的英文（或其它语言）片段翻译成" +
            target +
            "。保留专业术语的原文括注，句子通顺、忠于原文，不补充背景或解释。" +
            (evidence.prompt
              ? `\n\n${evidence.prompt}\n用资料辨别术语、缩写和当前语境，仅在使用某项资料确定译法后，于译文最后另起一行写对应的【资料1】等标记，不添加标题或其他说明。`
              : "只输出译文。"),
        },
        { role: "user", content: text },
      ],
      {
        temperature: 0.2,
        maxTokens: 2000,
        usage: { userId, action: "translate" },
      }
    );

    const answer = citedAnswer(result, evidence.citations);
    return NextResponse.json({
      translation: answer.text.replace(/【资料\s*\d+】/g, "").trim(),
      citations: answer.citations,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
