import { z } from "zod";
import { currentUser } from "@/lib/current-user";
import { addPersonalKnowledge } from "@/lib/knowledge/indexing";
import { KNOWLEDGE_CONTENT_LIMIT, knowledgeLink } from "@/lib/knowledge/shared";

export const runtime = "nodejs";

const singleLine = (max: number, label: string) => z.string().trim()
  .min(1, `请填写${label}`).max(max, `${label}最多 ${max} 个字符`)
  .refine((value) => !/[\r\n\u0000]/.test(value), `${label}请填写在一行内`);

const sourceUrl = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}, "请填写有效的 HTTP 或 HTTPS 来源网址").default("");

const metadata = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("dictionary"),
    term: singleLine(160, "英文术语"),
    translation: singleLine(160, "中文释义"),
    aliases: z.array(singleLine(80, "别名")).max(20, "最多添加 20 个缩写或别名").default([]),
    definition: z.string().trim().max(1200, "用法说明最多 1,200 个字符").default(""),
  }),
  z.object({
    kind: z.literal("reference"),
    title: singleLine(180, "资料标题"),
    content: z.string().trim().min(1, "请填写资料正文")
      .max(KNOWLEDGE_CONTENT_LIMIT, "资料正文最多 120,000 个字符")
      .refine((value) => !value.includes("\0"), "资料正文必须是纯文本"),
    sourceUrl,
  }),
]);

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "请使用 JSON 提交资料" }, { status: 415 });
  }
  if (Number(request.headers.get("content-length")) > 1_000_000) {
    return Response.json({ error: "资料内容过长" }, { status: 413 });
  }

  const data = metadata.safeParse(await request.json().catch(() => null));
  if (!data.success) {
    const issue = data.error.issues[0];
    return Response.json({
      error: issue.code === "invalid_type" || issue.path[0] === "kind" ? "资料类型或字段格式无效" : issue.message,
    }, { status: 400 });
  }

  try {
    const id = await addPersonalKnowledge(user.id, data.data);
    return Response.json({ id, href: knowledgeLink(id) }, { status: 201 });
  } catch (error) {
    console.error("[knowledge] save failed:", error instanceof Error ? error.message : String(error));
    return Response.json({ error: "保存资料失败，请重试" }, { status: 500 });
  }
}
