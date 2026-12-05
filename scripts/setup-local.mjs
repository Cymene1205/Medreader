import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { applicationData, desktop, envPath, installDesktopShortcuts, isMac, isWindows, prepareFolderTool, projectRoot, readLocalSettings, runLocal, stateDirectory } from "./installation-local.mjs";

const npmCli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");

function runNpm(args) {
  if (existsSync(npmCli)) return runLocal(process.execPath, [npmCli, ...args]);
  return runLocal(isWindows ? "npm.cmd" : "npm", args, isWindows ? { shell: true } : {});
}

try {
  if (!isMac && !isWindows) throw new Error("本地一键安装支持 macOS 和 Windows 10/11；Linux 请使用 Docker 部署");
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error("请使用 Node.js 22.13 或更高版本");

  if (!existsSync(envPath)) {
    const directory = join(desktop, "MedReader 文献");
    const uploads = join(applicationData, "uploads");
    mkdirSync(directory, { recursive: true });
    mkdirSync(uploads, { recursive: true, mode: 0o700 });
    // Node 的 .env 解析器不会还原反斜杠，Windows 路径统一写成正斜杠：
    // Node/Prisma/fs 在 Windows 上都接受 C:/Users/... 这种形式。
    const slash = (value) => value.replaceAll("\\", "/");
    const values = {
      DATABASE_URL: `file:${slash(join(applicationData, "local.db"))}`,
      UPLOADS_DIR: slash(uploads),
      MEDREADER_LOCAL_STATE_DIR: slash(applicationData),
      MEDREADER_READING_DIR: slash(directory),
      NEXTAUTH_URL: "http://localhost:3000",
      NEXTAUTH_SECRET: randomBytes(32).toString("hex"),
      PDF_PARSE_MODE: "local",
    };
    writeFileSync(envPath, Object.entries(values).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join("\n") + "\n", { mode: 0o600, flag: "wx" });
  }

  const settings = readLocalSettings();
  const state = stateDirectory(settings);
  prepareFolderTool(settings, state);
  runLocal(process.execPath, ["scripts/start-local.mjs", "stop"]);
  if (!existsSync(join(projectRoot, "node_modules", "next", "package.json"))) runNpm(["ci"]);
  runLocal(process.execPath, [join(projectRoot, "node_modules", "prisma", "build", "index.js"), "db", "push"]);
  runLocal(process.execPath, ["--env-file=.env", "--import", "tsx", "scripts/index-paper-pdfs.ts"]);
  runNpm(["run", "build"]);
  try {
    installDesktopShortcuts();
  } catch (error) {
    console.warn(`桌面快捷方式创建失败：${error.message}`);
    console.warn("可以稍后手动运行 npm run start:local 启动。");
  }
  runLocal(process.execPath, ["scripts/start-local.mjs", ...process.argv.slice(2)]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
