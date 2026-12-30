import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { copyFile, link, open, readdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/current-user";
import { db } from "@/lib/db";
import { chooseReadingFolder, nativeLibraryAvailable, readingFolderEnabled, resolveReadingFolder, trashReadingFile } from "@/lib/reading-folder-local";
import { digestPdfFile, pdfDigest, storedPdfMatches } from "@/lib/pdf-digest";
import { hasPdfHeader, INVALID_PDF_MESSAGE, MAX_UPLOAD_BYTES } from "@/lib/pdf-upload";

export const runtime = "nodejs";
const privateHeaders = { "Cache-Control": "private, no-store" };
const openFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const digests = new Map<string, { version: string; digest: string }>();

function fileVersion(info: Stats) {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(":");
}

function isPdfName(name: string) {
  return name === basename(name) && !name.includes("\0") && name.toLowerCase().endsWith(".pdf");
}

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: privateHeaders });
}

function isSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  // Next.js may normalize the internal URL to localhost independently of the browser's Host header.
  try {
    const url = new URL(origin);
    return url.protocol === req.nextUrl.protocol && url.host === req.headers.get("host");
  } catch {
    return false;
  }
}

async function folderEntry(path: string, wantDigest: boolean) {
  const file = await open(path, openFlags);
  try {
    const info = await file.stat();
    if (!info.isFile()) return null;
    const version = fileVersion(info);
    if (!wantDigest || info.size > MAX_UPLOAD_BYTES) return { version, digest: null };
    const cached = digests.get(path);
    if (cached?.version === version) return cached;
    const digest = await digestPdfFile(file);
    if (fileVersion(await file.stat()) !== version) return null;
    if (digests.size >= 1024) digests.clear();
    const result = { version, digest };
    digests.set(path, result);
    return result;
  } finally {
    await file.close();
  }
}

export async function GET(req: NextRequest) {
  const name = req.nextUrl.searchParams.get("file");
  if (!readingFolderEnabled(req.nextUrl.hostname)) {
    return name === null
      ? NextResponse.json({ directory: null, files: [] }, { headers: privateHeaders })
      : errorResponse("待读文献文件夹未启用", 404);
  }
  const user = await currentUser();
  if (!user) return errorResponse("请先登录", 401);

  const native = nativeLibraryAvailable();
  const directory = await resolveReadingFolder().catch(() => null);
  if (!directory) {
    const error = "找不到文献文件夹，请重新选择";
    return name === null
      ? NextResponse.json({ directory: null, files: [], native, error }, { headers: privateHeaders })
      : errorResponse(error, 404);
  }
  if (name === null) {
    if (req.nextUrl.searchParams.get("availability") === "1") {
      return NextResponse.json({ directory, files: [], native }, { headers: privateHeaders });
    }
    try {
      const entries = await readdir(directory, { withFileTypes: true });
      const names = entries.filter((entry) => entry.isFile() && isPdfName(entry.name))
        .map((entry) => entry.name).sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
      const saved = await db.paperPdfIdentity.findMany({
        where: { userId: user.id },
        select: { pdfDigest: true, paper: { select: { parseStatus: true } } },
      });
      const statusByDigest = new Map(saved.map(({ pdfDigest, paper }) => [pdfDigest, paper.parseStatus]));
      const files: { name: string; status: string | null; version: string }[] = [];
      for (const name of names) {
        const entry = await folderEntry(join(directory, name), saved.length > 0).catch(() => null);
        if (entry) files.push({ name, version: entry.version, status: entry.digest ? statusByDigest.get(entry.digest) ?? null : null });
      }
      return NextResponse.json({ directory, files, native }, { headers: privateHeaders });
    } catch {
      return NextResponse.json(
        { directory, files: [], native, error: "无法读取文献文件夹，请确认该文件夹仍可访问" },
        { status: 500, headers: privateHeaders },
      );
    }
  }

  const notFound = () => errorResponse("找不到该 PDF，请刷新文件列表", 404);
  if (!isPdfName(name)) return notFound();
  try {
    const file = await open(join(directory, name), openFlags);
    try {
      const info = await file.stat();
      if (!info.isFile()) return notFound();
      if (info.size > MAX_UPLOAD_BYTES) return errorResponse("单个 PDF 文件上限为 50 MB", 413);

      // Limit the read to the observed size if the file is being copied into the folder.
      const bytes = new Uint8Array(info.size);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      if (offset !== info.size || fileVersion(await file.stat()) !== fileVersion(info)) {
        return errorResponse("PDF 正在更新，请稍后重新选择", 409);
      }
      if (!hasPdfHeader(bytes)) return errorResponse(INVALID_PDF_MESSAGE, 400);
      const digest = pdfDigest(bytes);
      const match = await db.paperPdfIdentity.findUnique({
        where: { userId_pdfDigest: { userId: user.id, pdfDigest: digest } },
        select: { paperId: true, paper: { select: { parseStatus: true, filePath: true } } },
      });
      // If the managed copy is gone, pass the original through the normal upload repair path.
      if (match && match.paper.parseStatus !== "error" &&
          await storedPdfMatches(match.paper.filePath, bytes.length, digest)) {
        return NextResponse.json({ paperId: match.paperId }, { headers: privateHeaders });
      }
      return new NextResponse(bytes, {
        headers: { ...privateHeaders, "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff", "Content-Disposition": "attachment" },
      });
    } finally {
      await file.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ELOOP" ? notFound() : errorResponse("无法读取该 PDF", 500);
  }
}

export async function POST(req: NextRequest) {
  if (!readingFolderEnabled(req.nextUrl.hostname)) return errorResponse("文献文件夹未启用", 404);
  if (!isSameOrigin(req)) return errorResponse("请从 MedReader 界面操作", 403);
  if (!(await currentUser())) return errorResponse("请先登录", 401);
  if (req.headers.get("Content-Type")?.startsWith("application/json")) {
    const input = await req.json().catch(() => null);
    if (input?.action !== "choose") return errorResponse("未知的文件夹操作", 400);
    if (!nativeLibraryAvailable()) return errorResponse("请使用桌面快捷方式启动 MedReader 后再选择文件夹", 501);
    try {
      return NextResponse.json({ directory: await chooseReadingFolder() }, { headers: privateHeaders });
    } catch {
      return errorResponse("无法选择文件夹，请重试", 500);
    }
  }

  const directory = await resolveReadingFolder().catch(() => null);
  if (!directory) return errorResponse("请先选择文献文件夹", 404);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !isPdfName(file.name)) return errorResponse("请选择 PDF 文件", 400);
  if (file.size > MAX_UPLOAD_BYTES) return errorResponse("单个 PDF 文件上限为 50 MB", 413);
  if (!hasPdfHeader(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))) return errorResponse(INVALID_PDF_MESSAGE, 400);

  const temporary = join(directory, `.medreader-${randomUUID()}.tmp`);
  const destination = join(directory, file.name);
  try {
    await writeFile(temporary, new Uint8Array(await file.arrayBuffer()), { flag: "wx" });
    try {
      await link(temporary, destination);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EPERM" && code !== "ENOTSUP" && code !== "EOPNOTSUPP") throw error;
      await copyFile(temporary, destination, constants.COPYFILE_EXCL);
    }
    return NextResponse.json({ name: file.name }, { status: 201, headers: privateHeaders });
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EEXIST"
      ? errorResponse("同名文件已在文献文件夹里，请重命名后再添加", 409)
      : errorResponse("无法将 PDF 保存到文献文件夹", 500);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

export async function DELETE(req: NextRequest) {
  if (!readingFolderEnabled(req.nextUrl.hostname)) return errorResponse("文献文件夹未启用", 404);
  if (!isSameOrigin(req)) return errorResponse("请从 MedReader 界面操作", 403);
  if (!(await currentUser())) return errorResponse("请先登录", 401);
  if (!nativeLibraryAvailable()) return errorResponse("请使用桌面快捷方式启动 MedReader 后再移到废纸篓", 501);

  const directory = await resolveReadingFolder().catch(() => null);
  const name = req.nextUrl.searchParams.get("file");
  const version = req.nextUrl.searchParams.get("version");
  if (!directory || !name || !isPdfName(name) || !version) return errorResponse("找不到该 PDF，请刷新文件列表", 404);
  const path = join(directory, name);
  const entry = await folderEntry(path, false).catch(() => null);
  if (!entry || entry.version !== version) return errorResponse("文件已变化，请刷新列表后再操作", 409);
  try {
    await trashReadingFile(path);
    return new NextResponse(null, { status: 204, headers: privateHeaders });
  } catch {
    return errorResponse("无法移到废纸篓，请确认文件夹权限", 500);
  }
}
