import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";

export const isWindows = process.platform === "win32";
export const isMac = process.platform === "darwin";

export const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
export const envPath = join(projectRoot, ".env");

export const applicationData = isWindows
  ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "MedReader")
  : join(homedir(), "Library", "Application Support", "MedReader");

function desktopDirectory() {
  if (isWindows) {
    // Ask the shell for the real Desktop path: OneDrive / 企业策略可能把它重定向到别处。
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command", "[Environment]::GetFolderPath('Desktop')",
    ], { encoding: "utf8", windowsHide: true });
    const value = result.stdout?.trim();
    if (result.status === 0 && value) return value;
  }
  return join(homedir(), "Desktop");
}

export const desktop = desktopDirectory();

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
  if (!isMac) return {};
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

function installWindowsShortcuts(runner) {
  const script = join(projectRoot, "scripts", "create-windows-shortcuts.ps1");
  const result = spawnSync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script,
  ], {
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      MEDREADER_SHORTCUT_DESKTOP: desktop,
      MEDREADER_SHORTCUT_NODE: process.execPath,
      MEDREADER_SHORTCUT_RUNNER: runner,
      MEDREADER_SHORTCUT_CWD: projectRoot,
      MEDREADER_SHORTCUT_START: "启动MedReader",
      MEDREADER_SHORTCUT_STOP: "停止MedReader",
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("创建桌面快捷方式失败（PowerShell 返回非 0）");
}

export function installDesktopShortcuts() {
  const runner = join(projectRoot, "scripts", "start-local.mjs");
  if (isWindows) {
    installWindowsShortcuts(runner);
    return;
  }
  const launch = `exec ${shellQuote(process.execPath)} ${shellQuote(runner)}`;
  for (const [name, argument] of [["启动MedReader.command", ""], ["停止MedReader.command", " stop"]]) {
    const destination = join(desktop, name);
    writeFileSync(destination, `#!/bin/sh\n${launch}${argument}\n`, { mode: 0o755 });
    chmodSync(destination, 0o755);
  }
}
