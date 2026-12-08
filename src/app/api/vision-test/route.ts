import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { resolveVisionConfig, callVisionLLM } from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/vision-test
 * Tests connectivity to the user-configured Vision endpoint with a tiny
 * embedded test image (a 32×32 dark-blue square). Records token usage as
 * action="llm_test" so it appears in the admin dashboard alongside LLM
 * connection tests.
 *
 * The endpoint does NOT consume the user's daily vision quota — connection
 * tests should be free.
 */
export async function POST(req: NextRequest) {
  try {
    const vcfg = resolveVisionConfig(req);
    let userId: string | null = null;
    try {
      const session = await getServerSession(authOptions);
      userId = (session?.user as any)?.id ?? null;
    } catch {
      // ignore
    }
    // 128×128 PNG (base64): dark-blue背景 + 白色方块。小到所有服务商都收，
    // 又大到不会被"图片尺寸过小"拒绝；内容简单，模型能描述出"蓝色/白色方块"。
    const TEST_IMAGE_BASE64 =
      "iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAA5klEQVR42u3UwQ2AIBBFQddQBHcb4E5jXDhZG2XYi0WQSAzzGiD5kyVyaYfWdZoAAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAABorvTNM8/of1znqrcL8AUJAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAIAAABACAAAAQAgAAAEAAAAgBAAAAAEAAAAgBAAAAIAAAB2KfIpVnBBQAQAAACAEAAAAgAAAEAIAAABACAAAAQAAACAEAAAAgAAAEAIAAABACAJnoB6NcFgZaFyxEAAAAASUVORK5CYII=";
    const result = await callVisionLLM(
      vcfg,
      "请用一句话描述这张图片的颜色和形状。",
      TEST_IMAGE_BASE64,
      [],
      undefined,
      { userId, action: "llm_test" }
    );
    return NextResponse.json({
      ok: true,
      model: vcfg.model,
      baseUrl: vcfg.baseUrl,
      answer: (result || "").slice(0, 200),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
