import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { open, type FileHandle } from "node:fs/promises";

export function pdfDigest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function digestPdfFile(file: FileHandle) {
  const hash = createHash("sha256");
  for await (const chunk of file.createReadStream({ autoClose: false, start: 0 })) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

// A digest in the library identifies the paper, but its file may have been
// moved, truncated or left behind during migration to another computer.
export async function storedPdfMatches(filePath: string, size: number, digest: string) {
  if (!filePath) return false;
  try {
    const path = resolve(process.env.MEDREADER_PROJECT_ROOT || process.env.PWD || ".", filePath);
    const file = await open(/* turbopackIgnore: true */ path, "r");
    try {
      const info = await file.stat();
      return info.isFile() && info.size === size && (await digestPdfFile(file)) === digest;
    } finally {
      await file.close();
    }
  } catch {
    return false;
  }
}
