// 눈으로 보는 점검. 주요 페이지를 폰·데스크톱 폭으로 찍는다.
// 테스트와 화면 점검(check-layout.mjs)은 미리 정한 것만 잡는다. 예상하지 못한 깨짐은 사람이나
// 에이전트가 화면을 직접 봐야 잡힌다(2026-12-08 홈 목록 사고). 다 보면 비싸므로 볼 곳을 줄인다.
//
//   node scripts/screens.mjs [--out 폴더]              지금 site/ 를 찍기만 한다(발행 전 확인)
//   node scripts/screens.mjs --base origin/main [--out 폴더]
//                                                      그 커밋을 따로 빌드해 같은 페이지를 찍고 견준다.
//                                                      달라진 곳만 전후를 나란히 붙인 그림으로 남긴다.
//
// 찍는 페이지: 홈, 최신 주간호, 최신 분기호, 최신 연간호(있으면), 영문 홈, 영문 최신 주간호. --base 면 만든
// 사이트가 달라진 페이지를 모두 더한다. 통계처럼 원고를 따라 바뀐 페이지도 들어간다. 여러 페이지가 똑같이
// 바뀌었으면 세 쪽만 찍는다. --pages a/,b/ 로 더할 수 있다.
// 달라진 곳은 페이지 끝까지 찾는다. 앞에서 한 줄이 늘어 아래가 밀린 것은 달라진 것으로 치지 않는다.
// 2026-12-25 까지는 긴 페이지의 앞 1600px 만 남겨, 지난 호를 고친 PR 에서 뒤쪽을 아무도 보지 못했다.
// 긴 페이지는 열로 나눠 붙이고, 한 장을 넘으면 -1, -2 를 붙여 잇는다.
// 바닥글의 마지막 업데이트 시각은 커밋마다 달라 가리고 찍는다.
// 결과 목록은 <폴더>/summary.txt 에 쓰고 화면에도 낸다. 달라진 화면이 있어도 종료 코드는 0 이다.
// 볼지 말지는 사람이 정한다.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, SITE, buildAt, changedPages, launch, openPage, pool, serve } from "./site-tools.mjs";
import { columnsOf, hunksOf, stripsOf } from "./screen-diff.mjs";

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const BASE = arg("--base");
const OUT = arg("--out") ?? join(ROOT, "screens");
const WIDTHS = [390, 1280];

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

const old = BASE && buildAt(BASE);
const lines = [];
if (old) {
  const { pages: changed, same, removed } = changedPages(old.site, SITE);
  for (const p of changed) pages.add(p);
  for (const p of removed) lines.push(`없어진 페이지  ${p}`);
  if (same) lines.push(`똑같이 바뀌어 찍지 않은 페이지 ${same}쪽`);
}

const browser = await launch();
async function shot(server, path, width) {
  const { page, status } = await openPage(browser, server.base, path, { width });
  try {
    if (status !== 200) return null;
    await page.addStyleTag({ content: "footer .updated { visibility:hidden !important; }" });
    return await page.screenshot({ fullPage: true });
  } finally { await page.close(); }
}

// 두 그림을 가로줄마다 견줘 달라진 곳을 찾고, 그곳만 잘라 전후를 나란히 붙인다. 어디가 달라졌는지는 screen-diff.mjs 가 정한다.
const rowDiff = (a, b) => {
  const d = mkdtempSync(join(tmpdir(), "screens-rows-"));
  for (const [n, rows] of [["a", a], ["b", b]]) writeFileSync(join(d, n), rows.join("\n") + "\n");
  try { return execFileSync("diff", [join(d, "a"), join(d, "b")], { encoding: "utf8", maxBuffer: 1e9 }); }
  catch (e) { if (e.status !== 1) throw e; return e.stdout; } // diff 는 차이가 있으면 1 로 끝난다
  finally { rmSync(d, { recursive: true, force: true }); }
};
async function compare(before, after, label) {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  try {
    const [a, b] = await page.evaluate(async (srcs) => {
      window.imgs = await Promise.all(srcs.map((src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; })));
      // 가로줄마다 값 하나. 한 색뿐인 빈 줄은 앞에 = 을 붙인다.
      return imgs.map((img) => {
        const c = new OffscreenCanvas(img.width, img.height), x = c.getContext("2d");
        x.drawImage(img, 0, 0);
        const px = new Uint32Array(x.getImageData(0, 0, img.width, img.height).data.buffer), rows = [];
        for (let y = 0; y < img.height; y++) {
          let h = 2166136261, blank = true;
          const s = y * img.width;
          for (let i = s; i < s + img.width; i++) { h = Math.imul(h ^ px[i], 16777619); h ^= h >>> 15; if (px[i] !== px[s]) blank = false; }
          rows.push(`${blank ? "=" : ""}${h >>> 0}`);
        }
        return rows;
      });
    }, [before, after].map((p) => `data:image/png;base64,${p.toString("base64")}`));
    const hunks = hunksOf(rowDiff(a, b), a, b);
    const files = [];
    for (const strips of stripsOf(hunks, a.length, b.length)) files.push(Buffer.from(await page.evaluate(async ([strips, label]) => {
      const w = Math.max(...imgs.map((i) => i.width)), gap = 16, bar = 28;
      const c = new OffscreenCanvas(w * 2 + gap, strips.reduce((s, r) => s + bar + r.h, 0)), x = c.getContext("2d");
      x.fillStyle = "#888"; x.fillRect(0, 0, c.width, c.height); x.font = "bold 16px sans-serif";
      let y = 0;
      for (const { a, b, h } of strips) {
        x.fillStyle = "#fff"; x.fillText(`전 · ${label} · ${a[0]}px`, 8, y + 20); x.fillText(`후 · ${label} · ${b[0]}px`, w + gap + 8, y + 20);
        y += bar;
        [[imgs[0], a, 0], [imgs[1], b, w + gap]].forEach(([img, [p, q], left]) => { if (q > p) x.drawImage(img, 0, p, img.width, q - p, left, y, img.width, q - p); });
        y += h;
      }
      const bytes = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
      let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, [strips, label]), "base64"));
    return { count: hunks.length, files };
  } finally { await page.close(); }
}

// 긴 화면을 열로 나눠 붙인 그림들. 나눌 것이 없으면 그대로 한 장이다.
async function fold(png) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), images = columnsOf(width, height);
  if (images.length === 1 && images[0].length === 1) return [png];
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  try {
    const out = await page.evaluate(async ([src, images, width]) => {
      const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; });
      return Promise.all(images.map(async (cols) => {
        const c = new OffscreenCanvas(cols.length * (width + 16) - 16, Math.max(...cols.map(([p, q]) => q - p))), x = c.getContext("2d");
        x.fillStyle = "#888"; x.fillRect(0, 0, c.width, c.height);
        cols.forEach(([p, q], i) => x.drawImage(img, 0, p, width, q - p, i * (width + 16), 0, width, q - p));
        const bytes = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
        let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(s);
      }));
    }, [`data:image/png;base64,${png.toString("base64")}`, images, width]);
    return out.map((b) => Buffer.from(b, "base64"));
  } finally { await page.close(); }
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const name = (path, width) => `${(path || "home").replace(/\/$/, "").replace(/\//g, "_")}-${width}`;
const save = (stem, pngs) => pngs.map((png, i) => { const file = `${stem}${pngs.length > 1 ? `-${i + 1}` : ""}.png`; writeFileSync(join(OUT, file), png); return file; }).join(", ");
const head = await serve(SITE), base = old && (await serve(old.site));
let changed = 0, saved = 0;
lines.push(...await pool([...pages].flatMap((p) => WIDTHS.map((w) => [p, w])), async ([path, width]) => {
  const at = `${path || "/"} ${width}px`, after = await shot(head, path, width);
  if (!after) return `없음  ${at}`;
  if (!base) return `찍음  ${at} → ${save(name(path, width), await fold(after))}`;
  const before = await shot(base, path, width);
  if (!before) { const files = await fold(after); changed++; saved += files.length; return `새 페이지  ${at} → ${save(`${name(path, width)}-new`, files)}`; }
  const { count, files } = await compare(before, after, at);
  if (!count) return `같음  ${at}`;
  changed++; saved += files.length;
  return `달라짐  ${at} (${count}곳) → ${save(`${name(path, width)}-diff`, files)}`;
}));
await browser.close();
head.close();
base?.close();
old?.remove();

lines.push(BASE ? `\n달라진 화면 ${changed}개, 그림 ${saved}장. 이 그림들을 모두 열어 의도한 변경인지 본다.` : `\n${OUT} 의 그림을 열어 본다.`);
writeFileSync(join(OUT, "summary.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
