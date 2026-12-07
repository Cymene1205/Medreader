/**
 * dev 模式第一次打开某个页面时才会编译，冷启动 30-100 秒很常见。
 * 这个脚本用 demo 账号登录后把常用页面各访问一次，之后都是秒开。
 *
 *   npm run warm                 # 默认 http://127.0.0.1:3000
 *   MEDREADER_URL=http://127.0.0.1:3001 npm run warm
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const base = process.env.MEDREADER_URL || "http://127.0.0.1:3000";
const slug = process.env.MEDREADER_CNS_SLUG || "case-07-mechanical-load";
const routes = ["/login", "/app", "/app/cns", `/app/cns/${slug}`, "/app/knowledge", "/app/library"];

const jar = new Map();
const cookie = () => [...jar].map(([key, value]) => `${key}=${value}`).join("; ");

function absorb(response) {
  for (const line of response.headers.getSetCookie?.() ?? []) {
    const pair = line.split(";")[0];
    const at = pair.indexOf("=");
    if (at > 0) jar.set(pair.slice(0, at), pair.slice(at + 1));
  }
}

async function visit(path) {
  const started = Date.now();
  const response = await fetch(base + path, { redirect: "manual", headers: { cookie: cookie() } });
  absorb(response);
  await response.arrayBuffer().catch(() => {});
  return { status: response.status, ms: Date.now() - started };
}

async function login() {
  const file = join(root, "data/demo-login.json");
  if (!existsSync(file)) return false;
  const { email, password } = JSON.parse(readFileSync(file, "utf8"));
  const csrf = await fetch(`${base}/api/auth/csrf`, { headers: { cookie: cookie() } });
  absorb(csrf);
  const { csrfToken } = await csrf.json();
  const body = new URLSearchParams({ csrfToken, email, password, callbackUrl: `${base}/app` });
  const response = await fetch(`${base}/api/auth/callback/credentials`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie: cookie() },
    body,
  });
  absorb(response);
  return [...jar.keys()].some((key) => key.includes("session-token"));
}

const loggedIn = await login().catch(() => false);
if (!loggedIn) console.log("未找到 data/demo-login.json 或登录失败，仅预热公开页面。");

let total = 0;
for (const path of routes) {
  try {
    const { status, ms } = await visit(path);
    total += ms;
    const note = status === 307 && path !== "/login" ? "（未登录，未触发页面编译）" : "";
    console.log(`${String(ms).padStart(7)}ms  ${status}  ${path} ${note}`);
  } catch (error) {
    console.log(`  失败  ${path}  ${error.message}`);
  }
}
console.log(`合计 ${(total / 1000).toFixed(1)}s；再次访问应该都在 1s 内。`);
