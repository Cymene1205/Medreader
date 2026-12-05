import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const standalone = join(projectRoot, ".next", "standalone");

const child = spawn(process.execPath, ["server.js"], {
  cwd: standalone,
  stdio: "inherit",
  env: {
    ...process.env,
    PORT: process.env.PORT || "3000",
    HOSTNAME: process.env.HOSTNAME || "127.0.0.1",
    NODE_ENV: "production",
  },
});

child.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});

// Ctrl+C / kill 掉启动器时，把信号转给真正的 Next 服务，避免 3000 端口被遗留进程占住。
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", (code) => {
  // 不要在这里重新给自己发信号：SIGINT/SIGTERM 已有转发 handler，会拦下默认退出行为。
  process.exit(code ?? 1);
});
