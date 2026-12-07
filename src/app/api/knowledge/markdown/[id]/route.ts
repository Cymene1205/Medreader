import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
  const { id } = await params;
  const document = id.startsWith("personal-")
    ? await db.knowledgeDocument.findFirst({ where: { id, ownerId: user.id, kind: "reference" }, select: { title: true, originalText: true } })
    : await db.paper.findFirst({ where: { id, userId: user.id, parseStatus: "done" }, select: { title: true, markdown: true, parsedText: true } });
  const markdown = document && ("originalText" in document ? document.originalText : document.markdown || document.parsedText);
  if (!document || !markdown) return Response.json({ error: "没有可下载的正文" }, { status: 404 });
  const filename = document.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\.pdf$/i, "").slice(0, 100).toWellFormed();
  const encoded = encodeURIComponent(`${filename || "paper"}.md`).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
  return new Response(markdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="paper.md"; filename*=UTF-8''${encoded}`,
      "Cache-Control": "private, no-store",
    },
  });
}
