// 화면 스크립트들이 함께 쓰는 것. 다른 커밋을 따로 빌드하고, 두 사이트에서 달라진 페이지를 찾고,
// 만든 사이트를 브라우저로 연다. diff-site.mjs, screens.mjs, check-layout.mjs 가 쓴다.

import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import { VERSION_FILE } from "./site-version.mjs";

export const ROOT = join(import.meta.dirname, "..");
export const SITE = join(ROOT, "site");

// 그 커밋을 임시 작업 트리에 꺼내 빌드한다. 지금 작업 폴더는 건드리지 않는다.
export function buildAt(ref) {
  const tmp = mkdtempSync(join(tmpdir(), "site-at-")), old = join(tmp, "old");
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
  const remove = () => { git("worktree", "remove", "--force", old); rmSync(tmp, { recursive: true, force: true }); };
  git("worktree", "add", "--detach", old, ref);
  try {
    symlinkSync(join(ROOT, "node_modules"), join(old, "node_modules"));
    execFileSync("node", ["scripts/build.mjs"], { cwd: old, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, LIVE_VERSION_URL: "" } });
  } catch (e) { remove(); throw e; }
  return { site: join(old, "site"), remove };
}

// 배포 시각이 든 version.json 은 커밋마다 달라 뺀다.
export const siteFiles = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile()).map((d) => relative(dir, join(d.parentPath, d.name))).filter((f) => f !== VERSION_FILE).sort();

// 견줄 때 쓰는 페이지 본문. 모든 페이지에 똑같이 든 <style> 과 바닥글의 업데이트 시각은 뺀다.
export const styleOf = (html) => html.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? "";
export const bodyOf = (html) => html.replace(styleOf(html), "").replace(/<p class="updated">[^<]*<\/p>/, '<p class="updated"></p>');

const urlOf = (file) => file.replace(/(^|\/)index\.html$/, "$1");
// 사이트의 페이지 파일. 검색 엔진의 소유 확인 파일(google….html)처럼 페이지가 아닌 것은 뺀다.
const pageFiles = (dir) => siteFiles(dir).filter((f) => f.endsWith(".html") && /<html/i.test(readFileSync(join(dir, f), "utf8")));
export const allPages = (dir) => pageFiles(dir).map(urlOf);

// 태그마다 줄을 나눠 더해지거나 빠진 줄만 모은다. 머리말처럼 모든 페이지가 똑같이 바뀌면 이 값이 같다.
export function changeOf(a, b) {
  const lines = (h) => h.replace(/>/g, ">\n").split("\n").map((l) => l.trim()).filter(Boolean);
  const [x, y] = [lines(a), lines(b)], [sx, sy] = [new Set(x), new Set(y)];
  const gone = x.filter((l) => !sy.has(l)), came = y.filter((l) => !sx.has(l));
  return [...new Set(gone.map((l) => `-${l}`).concat(came.map((l) => `+${l}`)))].sort().join("\n") || "순서만 바뀜";
}

// 두 사이트에서 달라진 페이지. 원고를 고치지 않았어도 통계처럼 딸려 바뀐 페이지까지 나온다.
// 여러 페이지가 똑같이 바뀌었으면 앞의 SAME 쪽만 보고 나머지는 same 에 센다.
const SAME = 3;
export function changedPages(before, after) {
  const old = new Set(pageFiles(before)), now = pageFiles(after);
  const pages = [], seen = new Map();
  let same = 0;
  for (const f of now) {
    if (!old.has(f)) { pages.push(urlOf(f)); continue; }
    const [a, b] = [before, after].map((d) => bodyOf(readFileSync(join(d, f), "utf8")));
    if (a === b) continue;
    const key = changeOf(a, b), n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n <= SAME) pages.push(urlOf(f)); else same++;
  }
  const have = new Set(now);
  return { pages, same, removed: [...old].filter((f) => !have.has(f)).map(urlOf) };
}

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".xml": "application/xml", ".woff2": "font/woff2" };
export const serve = (dir) => new Promise((ok) => {
  const s = createServer((req, res) => {
    // 404.html 은 어느 깊이에서나 열려 /ai-weekly-news/ 로 시작하는 주소를 쓴다.
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/ai-weekly-news(?=\/)/, "");
    if (p.endsWith("/")) p += "index.html";
    const f = join(dir, p);
    // 본문이 비면 크롬이 오류로 멈춘다.
    if (!f.startsWith(dir) || !existsSync(f)) return res.writeHead(404).end("404");
    res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
  }).listen(0, () => ok({ base: `http://localhost:${s.address().port}/`, close: () => s.close() }));
});

export async function launch() {
  const { chromium } = await import("playwright").catch(() => import("/opt/node22/lib/node_modules/playwright/index.mjs"));
  const executablePath = process.env.CHROMIUM_PATH ?? (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
  return chromium.launch({ executablePath });
}

// 페이지를 연다. 바깥 요청(방문 통계)은 막는다. 화면과 상관없고, 기다리느라 점검이 몇 배 느려진다.
export async function openPage(browser, base, path, { width, height = 900 }) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
  await page.route((url) => !url.href.startsWith(base), (r) => r.abort());
  const res = await page.goto(base + path, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready); // 글꼴이 바뀌는 도중에 재거나 찍지 않는다
  return { page, status: res?.status() };
}

// 일을 몇 개씩 함께 돌린다. 결과는 넣은 순서대로 돌려준다.
export async function pool(jobs, run, size = Math.max(2, Math.min(6, availableParallelism()))) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < jobs.length) { const i = next++; out[i] = await run(jobs[i], i); } }));
  return out;
}
