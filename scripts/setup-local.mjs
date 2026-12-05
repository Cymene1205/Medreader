import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { applicationData, desktop, envPath, installDesktopShortcuts, prepareFolderTool, projectRoot, readLocalSettings, runLocal, stateDirectory } from "./installation-local.mjs";

try {
  if (process.platform !== "darwin") throw new Error("桌面快捷方式安装脚本适用于 macOS");
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error("请使用 Node.js 22.13 或更高版本");
  if (!existsSync(envPath)) {
    const directory = join(desktop, "MedReader 文献");
    const uploads = join(applicationData, "uploads");
    mkdirSync(directory, { recursive: true });
    mkdirSync(uploads, { recursive: true, mode: 0o700 });
    const values = {
      DATABASE_URL: `file:${join(applicationData, "local.db")}`,
      UPLOADS_DIR: uploads,
      MEDREADER_LOCAL_STATE_DIR: applicationData,
      MEDREADER_READING_DIR: directory,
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
  if (!existsSync(join(projectRoot, "node_modules", ".bin", "next"))) runLocal("npm", ["ci"]);
  runLocal("npm", ["exec", "--", "prisma", "db", "push"]);
  runLocal(process.execPath, ["--env-file=.env", "--import", "tsx", "scripts/index-paper-pdfs.ts"]);
  runLocal("npm", ["run", "build"]);
  installDesktopShortcuts();
  runLocal(process.execPath, ["scripts/start-local.mjs", ...process.argv.slice(2)]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
