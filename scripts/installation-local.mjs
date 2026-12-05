import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";

export const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
export const envPath = join(projectRoot, ".env");
export const applicationData = join(homedir(), "Library", "Application Support", "MedReader");
export const desktop = join(homedir(), "Desktop");

export function readLocalSettings() {
  const file = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
  return { ...file, ...process.env };
}

export function stateDirectory(settings) {
  return settings.MEDREADER_LOCAL_STATE_DIR || join(projectRoot, "data");
}

export function runLocal(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: projectRoot, stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} 执行失败`);
  return result;
}

export function prepareFolderTool(settings, state) {
  mkdirSync(state, { recursive: true, mode: 0o700 });
  if (process.platform !== "darwin") return {};
  const executable = join(state, "macos-library");
  const source = join(projectRoot, "scripts", "macos-library.swift");
  if (!existsSync(executable) || statSync(executable).mtimeMs < statSync(source).mtimeMs) {
    const temporary = `${executable}.${randomUUID()}.tmp`;
    try {
      const toolchain = spawnSync("/usr/bin/xcrun", ["--find", "swiftc"], { stdio: "ignore" });
      if (toolchain.status !== 0) throw new Error("请先安装 macOS 命令行开发工具（xcode-select --install）");
      runLocal("/usr/bin/xcrun", ["swiftc", source, "-o", temporary]);
      renameSync(temporary, executable);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  const bookmark = join(state, "reading-folder.bookmark");
  const directory = settings.MEDREADER_READING_DIR;
  if (!existsSync(bookmark) && directory && existsSync(directory)) {
    runLocal(executable, ["remember", bookmark, directory]);
  }
  return { MEDREADER_FOLDER_TOOL: executable, MEDREADER_FOLDER_BOOKMARK: bookmark };
}

function shellQuote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function installDesktopShortcuts() {
  const runner = join(projectRoot, "scripts", "start-local.mjs");
  const launch = `exec ${shellQuote(process.execPath)} ${shellQuote(runner)}`;
  for (const [name, argument] of [["启动MedReader.command", ""], ["停止MedReader.command", " stop"]]) {
    const destination = join(desktop, name);
    writeFileSync(destination, `#!/bin/sh\n${launch}${argument}\n`, { mode: 0o755 });
    chmodSync(destination, 0o755);
  }
}
