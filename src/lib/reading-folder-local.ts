import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

function configuration() {
  const directory = process.env.MEDREADER_READING_DIR;
  const native = process.platform === "darwin" && process.env.MEDREADER_FOLDER_TOOL && process.env.MEDREADER_FOLDER_BOOKMARK
    ? { executable: process.env.MEDREADER_FOLDER_TOOL, bookmark: process.env.MEDREADER_FOLDER_BOOKMARK }
    : null;
  return { directory, native };
}

export function readingFolderEnabled(hostname: string) {
  const { directory, native } = configuration();
  return loopback.has(hostname) && Boolean(native || (directory && isAbsolute(directory)));
}

export function nativeLibraryAvailable() {
  return Boolean(configuration().native);
}

export async function resolveReadingFolder() {
  const { directory, native } = configuration();
  if (native) {
    const hasBookmark = await stat(native.bookmark).then(() => true).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
    if (hasBookmark) {
      const resolved = await run(native.executable, ["resolve", native.bookmark], { timeout: 5000 });
      const folder = resolved.stdout.replace(/\n$/, "");
      if (isAbsolute(folder)) return folder;
      throw new Error("文件夹书签无效");
    }
  }
  if (!directory || !isAbsolute(directory) || !(await stat(directory)).isDirectory()) throw new Error("找不到原文献文件夹");
  return directory;
}

export async function chooseReadingFolder() {
  const native = configuration().native;
  if (!native) throw new Error("请使用桌面快捷方式启动 MedReader 后再选择文件夹");
  const result = await run(native.executable, ["choose", native.bookmark], { timeout: 180000 });
  return result.stdout.replace(/\n$/, "") || null;
}

export async function trashReadingFile(filePath: string) {
  const native = configuration().native;
  if (!native) throw new Error("请使用桌面快捷方式启动 MedReader 后再移到废纸篓");
  await run(native.executable, ["trash", filePath], { timeout: 12000 });
}
