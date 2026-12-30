import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { callLLM, resolveLLMConfig } from "@/lib/llm";
import { checkAndIncrement } from "@/lib/quota";
import {
  checkTranslation,
  parseTranslations,
  translationPrompt,
  MAX_CHARS,
  MAX_PARAGRAPHS,
  type Translation,
} from "@/lib/reading-translation";

export const runtime = "nodejs";
export const maxDuration = 120;

const schema = z.object({
  paperId: z.string().min(1).max(128),
  cacheOnly: z.boolean().default(false),
  rows: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]{1,80}$/i),
        text: z.string().trim().min(1).max(MAX_CHARS),
      }),
    )
    .min(1)
    .max(100),
});

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// Older local installations start directly from standalone without running
// setup again. Add just the cache table, never reset or push the user's DB.
let ready: Promise<unknown> | undefined;
function ensureCache() {
  return (ready ??= db.$executeRaw`CREATE TABLE IF NOT EXISTS "SentenceTranslation" (
    "key" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "paperId" TEXT NOT NULL, "zh" TEXT NOT NULL,
    CONSTRAINT "SentenceTranslation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SentenceTranslation_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`.catch((e) => {
    ready = undefined;
    throw e;
  }));
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user?.id) return error("请登录后使用段落翻译", 401);
  const input = schema.safeParse(await req.json().catch(() => null));
  if (!input.success) return error("段落格式或长度无效", 400);
  const { paperId, rows, cacheOnly } = input.data;
  if (
    new Set(rows.map((r) => r.id)).size !== rows.length ||
    (!cacheOnly && (rows.length > MAX_PARAGRAPHS || rows.reduce((n, r) => n + r.text.length, 0) > MAX_CHARS))
  ) {
    return error("请缩小翻译范围或检查段落编号", 400);
  }
  if (req.headers.get("x-llm-base-url") && !req.headers.get("x-llm-api-key")?.trim()) {
    return error("自定义接口需同时配置模型密钥", 400);
  }
  try {
    const cfg = resolveLLMConfig(req, true);
    const paper = await db.paper.findUnique({ where: { id: paperId }, select: { id: true } });
    if (!paper) return error("未找到论文", 404);
    await ensureCache();
    const prefix = [user.id, paperId, cfg.provider, cfg.baseUrl, cfg.model, translationPrompt];
    const keyed = rows.map((r) => ({
      ...r,
      key: createHash("sha256")
        .update(JSON.stringify([...prefix, r.text]))
        .digest("hex"),
    }));
    const saved = await db.$queryRaw<{ key: string; zh: string }[]>`
      SELECT "key","zh" FROM "SentenceTranslation" WHERE "userId"=${user.id} AND "paperId"=${paperId}
      AND "key" IN (${Prisma.join(keyed.map((r) => r.key))})`;
    const known = new Map(saved.map((r) => [r.key, r.zh]));
    const missing = [...new Map(keyed.filter((r) => !known.has(r.key)).map((r) => [r.key, r])).values()];
    const fresh = new Map<string, string>();
    if (!cacheOnly && missing.length) {
      if (!cfg.apiKey || !cfg.model) return error("请在模型设置中补全 API Key 和模型名称", 422);
      const quota = await checkAndIncrement("translate", user.id, req, user.role);
      if (!quota.ok) return error("今日翻译额度已用尽，已缓存的译文仍可阅读", 429);
      const data = missing.map(({ id, text }) => ({ id, text }));
      const result = await callLLM(
        cfg,
        [
          { role: "system", content: translationPrompt },
          { role: "user", content: JSON.stringify(data) },
        ],
        {
          temperature: 0.1,
          maxTokens: 3800,
          usage: { userId: user.id, action: "translate" },
          signal: AbortSignal.any([req.signal, AbortSignal.timeout(90000)]),
        },
      );
      const translations = parseTranslations(result, data);
      for (const row of missing) {
        const zh = translations.get(row.id);
        if (zh) fresh.set(row.key, zh);
      }
      if (fresh.size) {
        const values = Array.from(fresh, ([key, zh]) => Prisma.sql`(${key},${user.id},${paperId},${zh})`);
        await db.$executeRaw`INSERT OR IGNORE INTO "SentenceTranslation" ("key","userId","paperId","zh")
          VALUES ${Prisma.join(values)}`;
      }
    }
    const entries: Translation[] = [];
    for (const { id, text, key } of keyed) {
      const zh = known.get(key) ?? fresh.get(key);
      if (zh) entries.push({ id, zh, cached: known.has(key), warnings: checkTranslation(text, zh) });
    }
    return NextResponse.json({ entries, model: cfg.model }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (/LLM error (401|403)|API key|Base URL/.test(message))
      return error("模型鉴权失败，请检查模型设置中的 API Key 和接口地址", 422);
    if (/LLM error 429/.test(message)) return error("模型服务繁忙或额度不足，请稍后重试", 429);
    if (/timeout|aborted/i.test(message)) return error("翻译请求超时或已停止，可继续未完成的段落", 504);
    // Provider errors may embed parts of credentials or source text.
    return error("暂时无法读取或翻译，请检查本地数据库和模型服务后重试", 502);
  }
}
