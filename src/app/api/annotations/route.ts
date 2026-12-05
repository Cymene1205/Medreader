import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  MAX_ANNOTATION_NOTE,
  MAX_ANNOTATION_QUOTE,
  MAX_ANNOTATION_RECTS,
  type AnnotationRect,
} from "@/lib/pdf-annotations";

const identifier = z.string().cuid();
const noteText = z.string().trim().max(MAX_ANNOTATION_NOTE).nullable();
const rect = z.object({
  page: z.number().int().positive(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
}).refine((value) => value.x + value.width <= 1.000001 && value.y + value.height <= 1.000001);
const newAnnotation = z.object({
  paperId: identifier,
  quote: z.string().trim().min(1).max(MAX_ANNOTATION_QUOTE),
  rectangles: z.array(rect).min(1).max(MAX_ANNOTATION_RECTS),
  note: noteText,
});
const editAnnotation = z.object({ id: identifier, note: noteText });
const fields = { id: true, quote: true, rectangles: true, note: true } as const;

async function currentUserId() {
  const session = await getServerSession(authOptions);
  return (session?.user as { id?: string } | undefined)?.id;
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function serialize(row: { id: string; quote: string; rectangles: string; note: string | null }) {
  return { ...row, rectangles: JSON.parse(row.rectangles) as AnnotationRect[] };
}

export async function GET(req: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return fail("请先登录", 401);
  const paperId = identifier.safeParse(req.nextUrl.searchParams.get("paperId"));
  if (!paperId.success) return fail("论文编号无效", 400);

  const rows = await db.pdfAnnotation.findMany({
    where: { paperId: paperId.data, userId },
    select: fields,
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json(rows.map(serialize), { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return fail("请先登录", 401);
  const input = newAnnotation.safeParse(await req.json().catch(() => null));
  if (!input.success) return fail("标注内容或位置无效", 400);
  const { paperId, quote, rectangles, note } = input.data;
  const paper = await db.paper.findUnique({ where: { id: paperId }, select: { pageCount: true } });
  if (!paper) return fail("找不到该论文", 404);
  const { pageCount } = paper;
  if (pageCount && rectangles.some((region) => region.page > pageCount)) {
    return fail("标注页码超出 PDF 范围", 400);
  }

  const row = await db.pdfAnnotation.create({
    data: { userId, paperId, quote, rectangles: JSON.stringify(rectangles), note: note || null },
    select: fields,
  });
  return NextResponse.json(serialize(row), { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return fail("请先登录", 401);
  const input = editAnnotation.safeParse(await req.json().catch(() => null));
  if (!input.success) return fail("批注内容无效", 400);

  const [row] = await db.pdfAnnotation.updateManyAndReturn({
    where: { id: input.data.id, userId },
    data: { note: input.data.note || null },
    select: fields,
  });
  return row ? NextResponse.json(serialize(row)) : fail("找不到该标注", 404);
}

export async function DELETE(req: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return fail("请先登录", 401);
  const id = identifier.safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return fail("标注编号无效", 400);
  const deleted = await db.pdfAnnotation.deleteMany({ where: { id: id.data, userId } });
  return deleted.count ? new NextResponse(null, { status: 204 }) : fail("找不到该标注", 404);
}
