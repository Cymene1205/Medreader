import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { trackEvent } from "@/lib/track";
import { ensurePaperParsing } from "@/lib/paper-parse";
import { pdfDigest } from "@/lib/pdf-digest";
import { MAX_UPLOAD_BYTES } from "@/lib/pdf-upload";
import { checkAndIncrement } from "@/lib/quota";

export const runtime = "nodejs";
export const maxDuration = 300;

const uploadsDir = process.env.UPLOADS_DIR || "/home/z/my-project/uploads";

class ParseQuotaExceeded extends Error {
  constructor(readonly quota: { count: number; limit: number }) {
    super(`今日 PDF 解析额度已用尽（${quota.count}/${quota.limit}）。明日 0:00 (UTC+8) 重置。`);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as { id?: string; role?: string } | undefined;
    const userId = user?.id;
    if (!userId) {
      return NextResponse.json({ error: "请先登录后再上传 PDF", code: "UNAUTHORIZED" }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json({ error: "请选择 PDF 文件" }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），单文件上限 50 MB。`, code: "FILE_TOO_LARGE" },
        { status: 413 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const identity = { userId_pdfDigest: { userId, pdfDigest: pdfDigest(bytes) } };
    const match = await db.paperPdfIdentity.findUnique({
      where: identity,
      select: { paper: { select: { id: true, parseStatus: true } } },
    });
    const existing = match?.paper;
    if (existing && existing.parseStatus !== "error") {
      return NextResponse.json({ paperId: existing.id, reused: true });
    }

    await mkdir(uploadsDir, { recursive: true });
    const storedPath = join(uploadsDir, `${randomUUID()}.pdf`);
    let saved = false;
    try {
      await writeFile(storedPath, bytes, { flag: "wx" });
      let result;
      try {
        result = await db.$transaction(async (tx) => {
          let paperId: string;
          if (existing) {
            const claimed = await tx.paper.updateMany({
              where: { id: existing.id, parseStatus: "error" },
              data: { filePath: storedPath, parseStatus: "pending", parseMessage: null, mineruTaskId: null },
            });
            if (!claimed.count) return null;
            paperId = existing.id;
          } else {
            const paper = await tx.paper.create({
              data: { title: file.name, filePath: storedPath, userId },
              select: { id: true },
            });
            paperId = paper.id;
            await tx.paperPdfIdentity.create({ data: { ...identity.userId_pdfDigest, paperId } });
          }

          const quota = await checkAndIncrement("mineru_parse", userId, req, user.role, tx);
          if (!quota.ok) throw new ParseQuotaExceeded(quota);
          return { paperId, quota: { count: quota.count, limit: quota.limit } };
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
        // Another upload committed the same account + PDF while this one was writing.
      }
      if (!result) {
        const winner = await db.paperPdfIdentity.findUniqueOrThrow({ where: identity, select: { paperId: true } });
        return NextResponse.json({ paperId: winner.paperId, reused: true });
      }
      saved = true;

      trackEvent(userId, "upload_pdf", file.name).catch(() => {});
      ensurePaperParsing(result.paperId, storedPath).catch((error) => {
        console.error(`[upload] background parse crashed for ${result.paperId}:`, error);
      });
      return NextResponse.json({
        ...result,
        reused: false,
        parseMode: process.env.PDF_PARSE_MODE === "local" ? "local" : "mineru",
        uploadUrl: storedPath,
      });
    } finally {
      if (!saved) await rm(storedPath, { force: true }).catch(console.error);
    }
  } catch (error) {
    if (error instanceof ParseQuotaExceeded) {
      return NextResponse.json({ error: error.message, quota: error.quota }, { status: 429 });
    }
    console.error("[upload] failed:", error);
    return NextResponse.json({ error: "无法导入 PDF，请稍后重试" }, { status: 500 });
  }
}
