import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { envPath, isWindows, prepareFolderTool, projectRoot, readLocalSettings, stateDirectory } from "./installation-local.mjs";

const settings = readLocalSettings();
const state = stateDirectory(settings);
const pidFile = join(state, "server.pid");
const lockFile = join(state, "startup.lock");
const server = join(projectRoot, ".next", "standalone", "server.js");
const probe = "http://127.0.0.1:3000/login";
const entry = "http://localhost:3000/login";

function readPid() {
  return existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
}

function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function windowsCommandLine(pid) {
  const result = spawnSync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-Command",
    `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction SilentlyContinue).CommandLine`,
  ], { encoding: "utf8", windowsHide: true });
  return result.stdout?.trim() || "";
}

function ownsProcess(pid) {
  if (!alive(pid)) return false;
  if (isWindows) {
    const command = windowsCommandLine(pid).replaceAll("\\", "/");
    return command.includes(server.replaceAll("\\", "/"));
  }
  const command = spawnSync("/bin/ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" }).stdout?.trim();
  const cwd = spawnSync("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { encoding: "utf8" }).stdout;
  return Boolean(cwd?.split("\n").includes(`n${dirname(server)}`)) && Boolean(command?.includes(server) || command?.startsWith("next-server "));
}

async function responds() {
  return fetch(probe, { signal: AbortSignal.timeout(650) }).then(() => true).catch(() => false);
}

async function waitUntilReady() {
  for (let attempt = 0; attempt < 100; attempt++) {
    // Windows 上 ownsProcess 要起 PowerShell，循环里只查 pid 存活，避免拖慢启动。
    const owned = isWindows ? alive(readPid()) : ownsProcess(readPid());
    if (await responds() && owned) return;
    await delay(300);
  }
  throw new Error(`MedReader 启动失败，请查看 ${join(state, "local-server.log")}`);
}

function openBrowser(url) {
  if (isWindows) {
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    return;
  }
  const opener = process.platform === "darwin" ? "/usr/bin/open" : "xdg-open";
  spawnSync(opener, [url]);
}

async function start() {
  mkdirSync(state, { recursive: true, mode: 0o700 });
  let lock;
  try {
    lock = openSync(lockFile, "wx");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (existsSync(lockFile)) {
      const owner = Number(readFileSync(lockFile, "utf8"));
      if (owner > 0 && !alive(owner)) {
        rmSync(lockFile, { force: true });
        return start();
      }
    }
    return waitUntilReady();
  }
  try {
    writeFileSync(lock, String(process.pid));
    const pid = readPid();
    if (pid && !alive(pid)) rmSync(pidFile, { force: true });
    if (ownsProcess(pid)) return await waitUntilReady();
    // 已经有服务（例如 npm run dev）占着 3000：直接复用，不要报错退出。
    if (await responds()) {
      console.log("3000 端口已有 MedReader 在运行，直接打开现有页面。");
      return;
    }
    if (!existsSync(envPath) || !existsSync(server)) {
      throw new Error("本地包还没构建：请先在项目目录运行 npm run build；日常开发直接用 npm run dev。");
    }
    const native = prepareFolderTool(settings, state);
    const log = openSync(join(state, "local-server.log"), "a", 0o600);
    try {
      const child = spawn(process.execPath, [`--env-file=${envPath}`, server], {
        cwd: projectRoot,
        env: { ...process.env, ...native, PORT: "3000", HOSTNAME: "127.0.0.1", NODE_ENV: "production" },
        detached: true,
        stdio: ["ignore", log, log],
        windowsHide: true,
      });
      child.on("error", (error) => console.error(error.message));
      child.unref();
      writeFileSync(pidFile, String(child.pid), { mode: 0o600 });
    } finally {
      closeSync(log);
    }
    await waitUntilReady();
  } finally {
    closeSync(lock);
    rmSync(lockFile, { force: true });
  }
}

try {
  if (process.argv[2] === "stop") {
    const pid = readPid();
    if (ownsProcess(pid)) {
      if (isWindows) {
        spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      } else {
        process.kill(pid, "SIGTERM");
      }
      for (let attempt = 0; attempt < 30 && (isWindows ? alive(pid) : ownsProcess(pid)); attempt++) await delay(200);
      if (isWindows ? alive(pid) : ownsProcess(pid)) throw new Error("MedReader 仍在运行，请稍后再试");
      rmSync(pidFile, { force: true });
      console.log("本地 MedReader 已停止");
    } else {
      console.log("本地服务当前未运行");
    }
  } else {
    await start();
    console.log(`MedReader 已启动：${entry}`);
    if (!process.argv.includes("--no-open")) openBrowser(entry);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
