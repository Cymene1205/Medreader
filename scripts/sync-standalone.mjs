import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");

if (!existsSync(standalone)) {
  console.error("找不到 .next/standalone，请先运行 next build");
  process.exit(1);
}

// `next build` 在 standalone 模式下不会自动带上静态资源和 public，
// 官方推荐手动复制；这里用 Node 的 cpSync，避免 Windows 没有 cp -r。
cpSync(join(root, ".next", "static"), join(standalone, ".next", "static"), { recursive: true });
cpSync(join(root, "public"), join(standalone, "public"), { recursive: true });
