// 눈으로 보는 점검. 주요 페이지를 폰·데스크톱 폭으로 찍는다.
// 테스트와 화면 점검(check-layout.mjs)은 미리 정한 것만 잡는다. 예상하지 못한 깨짐은 사람이나
// 에이전트가 화면을 직접 봐야 잡힌다(2026-12-08 홈 목록 사고). 다 보면 비싸므로 볼 곳을 줄인다.
//
//   node scripts/screens.mjs [--out 폴더]              지금 site/ 를 찍기만 한다(발행 전 확인)
//   node scripts/screens.mjs --base origin/main [--out 폴더]
//                                                      그 커밋을 따로 빌드해 같은 페이지를 찍고 견준다.
//                                                      달라진 화면만 전후를 나란히 붙인 그림으로 남긴다.
//
// 찍는 페이지: 홈, 최신 주간호, 최신 분기호, 최신 연간호(있으면), 영문 홈, 영문 최신 주간호. --base 면 기준 커밋과
// 지금 사이에 바뀐 원고의 페이지를 더한다. --pages a/,b/ 로 더할 수 있다.
// 바닥글의 마지막 업데이트 시각은 커밋마다 달라 가리고 찍는다.
// 결과 목록은 <폴더>/summary.txt 에 쓰고 화면에도 낸다. 달라진 화면이 있어도 종료 코드는 0 이다.
// 볼지 말지는 사람이 정한다.

import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = join(import.meta.dirname, "..");
const SITE = join(ROOT, "site");
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const BASE = arg("--base");
const OUT = arg("--out") ?? join(ROOT, "screens");
const WIDTHS = [390, 1280];

const { chromium } = await import("playwright").catch(() => import("/opt/node22/lib/node_modules/playwright/index.mjs"));
const executablePath = process.env.CHROMIUM_PATH ?? (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);

if (!existsSync(SITE)) {
  console.error("site/ 가 없다. 먼저 npm run build 를 돌린다.");
  process.exit(1);
}

const latest = (site, dir) => {
  const d = join(site, dir);
  return existsSync(d) ? readdirSync(d).filter((f) => statSync(join(d, f)).isDirectory()).sort().pop() : null;
};
const pages = new Set(["", `week/${latest(SITE, "week")}/`, `quarter/${latest(SITE, "quarter")}/`, "en/", `en/week/${latest(SITE, "en/week")}/`]);
if (latest(SITE, "year")) pages.add(`year/${latest(SITE, "year")}/`);
for (const p of (arg("--pages") ?? "").split(",").filter(Boolean)) pages.add(p);

// 기준 커밋을 따로 빌드한다. 지금 작업 폴더는 건드리지 않는다.
let baseSite, worktree;
if (BASE) {
  worktree = mkdtempSync(join(tmpdir(), "screens-base-"));
  execFileSync("git", ["worktree", "add", "--detach", worktree, BASE], { cwd: ROOT, stdio: "ignore" });
  symlinkSync(join(ROOT, "node_modules"), join(worktree, "node_modules"));
  execFileSync("node", ["scripts/build.mjs"], { cwd: worktree, stdio: "ignore", env: { ...process.env, LIVE_VERSION_URL: "" } });
  baseSite = join(worktree, "site");
  const changed = execFileSync("git", ["diff", "--name-only", BASE, "--", "content"], { cwd: ROOT }).toString().split("\n");
  for (const f of changed) {
    const m = f.match(/^content\/(en\/)?(week|quarter|year)\/([^/]+)\.md$/);
    if (m) pages.add(`${m[1] ?? ""}${m[2]}/${m[3]}/`);
  }
}

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const serve = (dir) => new Promise((ok) => {
  const s = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = join(dir, p);
    // 본문이 비면 크롬이 오류로 멈춘다. 기준에 없는 새 페이지는 아래에서 '새 페이지' 로 적는다.
    if (!f.startsWith(dir) || !existsSync(f)) return res.writeHead(404).end("404");
    res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
  }).listen(0, () => ok(s));
});

const browser = await chromium.launch({ executablePath });
async function shot(server, path, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width < 500, hasTouch: width < 500 });
  const res = await page.goto(`http://localhost:${server.address().port}/${path}`, { waitUntil: "networkidle" });
  if (!res || res.status() !== 200) { await page.close(); return null; }
  await page.addStyleTag({ content: "footer .updated { visibility:hidden !important; }" });
  const png = await page.screenshot({ fullPage: true });
  await page.close();
  return png;
}

// 두 그림을 브라우저 캔버스로 견준다. 달라진 줄의 위아래를 잘라 전후를 나란히 붙인다.
async function compare(before, after, label) {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  const r = await page.evaluate(async ([a, b, label]) => {
    const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
    const px = (img) => { const c = new OffscreenCanvas(w, h), x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
    const da = px(ia), db = px(ib);
    let top = -1, bottom = -1, diff = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) { diff++; if (top < 0) top = y; bottom = y; }
    }
    if (!diff) return { diff: 0 };
    // 달라진 곳 위아래로 조금 더 보이고, 너무 길면 처음 1600px 만 붙인다.
    const y0 = Math.max(0, top - 120), y1 = Math.min(h, Math.max(bottom + 120, y0 + 300), y0 + 1600);
    const gap = 16, head = 28, c = new OffscreenCanvas(w * 2 + gap, y1 - y0 + head), x = c.getContext("2d");
    x.fillStyle = "#888"; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(ia, 0, y0, w, y1 - y0, 0, head, w, y1 - y0);
    x.drawImage(ib, 0, y0, w, y1 - y0, w + gap, head, w, y1 - y0);
    x.fillStyle = "#fff"; x.font = "bold 16px sans-serif";
    x.fillText(`전 · ${label}`, 8, 20); x.fillText(`후 · ${label}`, w + gap + 8, 20);
    const blob = await c.convertToBlob({ type: "image/png" });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { diff, ratio: diff / (w * h), top, bottom, height: h, png: btoa(s), cut: y1 - y0 < bottom - top + 240 };
  }, [`data:image/png;base64,${before.toString("base64")}`, `data:image/png;base64,${after.toString("base64")}`, label]);
  await page.close();
  return r;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const name = (path, width) => `${(path || "home").replace(/\/$/, "").replace(/\//g, "_")}-${width}`;
const lines = [];
const head = await serve(SITE);
const base = baseSite && (await serve(baseSite));
for (const path of pages) for (const width of WIDTHS) {
  const after = await shot(head, path, width);
  if (!after) { lines.push(`없음  ${path || "/"} ${width}px`); continue; }
  if (!base) {
    writeFileSync(join(OUT, `${name(path, width)}.png`), after);
    lines.push(`찍음  ${path || "/"} ${width}px → ${name(path, width)}.png`);
    continue;
  }
  const before = await shot(base, path, width);
  if (!before) { writeFileSync(join(OUT, `${name(path, width)}-new.png`), after); lines.push(`새 페이지  ${path || "/"} ${width}px → ${name(path, width)}-new.png`); continue; }
  const r = await compare(before, after, `${path || "/"} ${width}px`);
  if (!r.diff) { lines.push(`같음  ${path || "/"} ${width}px`); continue; }
  writeFileSync(join(OUT, `${name(path, width)}-diff.png`), Buffer.from(r.png, "base64"));
  lines.push(`달라짐  ${path || "/"} ${width}px (${(r.ratio * 100).toFixed(2)}%, ${r.top}~${r.bottom}px${r.cut ? ", 길어서 앞부분만" : ""}) → ${name(path, width)}-diff.png`);
}
await browser.close();
head.close();
base?.close();
if (worktree) execFileSync("git", ["worktree", "remove", "--force", worktree], { cwd: ROOT, stdio: "ignore" });

const changed = lines.filter((l) => /^(달라짐|새 페이지)/.test(l)).length;
lines.push(BASE ? `\n달라진 화면 ${changed}개. 이 그림들을 열어 의도한 변경인지 본다.` : `\n${OUT} 의 그림을 열어 본다.`);
writeFileSync(join(OUT, "summary.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
