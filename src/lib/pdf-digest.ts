import { createHash } from "node:crypto";
import type { FileHandle } from "node:fs/promises";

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
