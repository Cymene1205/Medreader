import { open } from "node:fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { digestPdfFile } from "@/lib/pdf-digest";

const progressUpdate = z.object({ paperId: z.string().cuid(), read: z.boolean().optional() });

async function hashStoredPdf(filePath: string) {
  const file = await open(filePath, "r");
  try {
    return await digestPdfFile(file);
  } finally {
    await file.close();
  }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  const input = progressUpdate.safeParse(await req.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: "阅读记录无效" }, { status: 400 });

  const paper = await db.paper.findUnique({
    where: { id: input.data.paperId },
    select: { id: true, filePath: true, pdfIdentity: { select: { pdfDigest: true } } },
  });
  if (!paper) return NextResponse.json({ error: "找不到该论文" }, { status: 404 });

  const digest = paper.pdfIdentity?.pdfDigest ?? await hashStoredPdf(paper.filePath).catch(() => null);
  const ownedCopy = digest ? await db.paperPdfIdentity.findUnique({
    where: { userId_pdfDigest: { userId: user.id, pdfDigest: digest } },
    select: { paperId: true },
  }) : null;
  const documentKey = digest ?? paper.id;
  const paperId = ownedCopy?.paperId ?? paper.id;
  const now = new Date();
  const { read } = input.data;
  const progress = await db.readingProgress.upsert({
    where: { userId_documentKey: { userId: user.id, documentKey } },
    create: { userId: user.id, documentKey, paperId, lastOpenedAt: now, readAt: read ? now : null },
    update: read === undefined ? { paperId, lastOpenedAt: now } : { readAt: read ? now : null },
    select: { readAt: true },
  });
  return NextResponse.json(progress);
}
