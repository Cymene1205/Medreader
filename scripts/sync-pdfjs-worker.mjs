import { cpSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const source = join(process.cwd(), "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs");
const target = join(process.cwd(), "public", "pdf.worker.js");

if (!existsSync(source)) {
  console.error("找不到 pdfjs-dist 的 worker，请先运行 npm ci");
  process.exit(1);
}

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);

// Also ship the decoder, color profiles, CMaps and fonts for offline PDFs.
for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  cpSync(join(process.cwd(), "node_modules", "pdfjs-dist", folder),
    join(dirname(target), "pdfjs", folder), { recursive: true });
}
