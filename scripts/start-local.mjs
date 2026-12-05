import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { envPath, prepareFolderTool, projectRoot, readLocalSettings, stateDirectory } from "./installation-local.mjs";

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

function ownsProcess(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  const command = spawnSync("/bin/ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" }).stdout?.trim();
  const cwd = spawnSync("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { encoding: "utf8" }).stdout;
  return cwd?.split("\n").includes(`n${dirname(server)}`) && (command?.includes(server) || command?.startsWith("next-server "));
}

async function responds() {
  return fetch(probe, { signal: AbortSignal.timeout(650) }).then(() => true).catch(() => false);
}

async function waitUntilReady() {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await responds() && ownsProcess(readPid())) return;
    await delay(300);
  }
  throw new Error(`MedReader 启动失败，请查看 ${join(state, "local-server.log")}`);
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
      if (owner > 0 && spawnSync("/bin/ps", ["-p", String(owner)], { stdio: "ignore" }).status !== 0) {
        rmSync(lockFile, { force: true });
        return start();
      }
    }
    return waitUntilReady();
  }
  try {
    writeFileSync(lock, String(process.pid));
    if (ownsProcess(readPid())) return await waitUntilReady();
    if (await responds()) throw new Error("3000 端口已被其他服务占用");
    if (!existsSync(envPath) || !existsSync(server)) throw new Error("请先运行 npm run setup:local");
    const native = prepareFolderTool(settings, state);
    const log = openSync(join(state, "local-server.log"), "a", 0o600);
    try {
      const child = spawn(process.execPath, [`--env-file=${envPath}`, server], {
        cwd: projectRoot,
        env: { ...process.env, ...native, PORT: "3000", HOSTNAME: "127.0.0.1", NODE_ENV: "production" },
        detached: true,
        stdio: ["ignore", log, log],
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
      process.kill(pid, "SIGTERM");
      for (let attempt = 0; attempt < 30 && ownsProcess(pid); attempt++) await delay(200);
      if (ownsProcess(pid)) throw new Error("MedReader 仍在运行，请稍后再试");
      rmSync(pidFile, { force: true });
      console.log("本地 MedReader 已停止");
    } else {
      console.log("本地服务当前未运行");
    }
  } else {
    await start();
    console.log(`MedReader 已启动：${entry}`);
    if (!process.argv.includes("--no-open")) spawnSync("/usr/bin/open", [entry]);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
