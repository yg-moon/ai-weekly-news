// 화면 점검. 빌드한 site/ 를 브라우저로 열어 모든 종류의 페이지를 같은 기준으로 잰다.
// 빌드 검사와 달리 브라우저가 필요해 배포에서는 돌리지 않는다. 화면을 고친 뒤 돌린다.
//
//   node scripts/check-layout.mjs                      종류마다 가장 나중 페이지를 잰다
//   node scripts/check-layout.mjs --base origin/main   그 커밋과 견줘 달라진 페이지도 모두 잰다
//   node scripts/check-layout.mjs --all                모든 페이지를 잰다. 재는 기준을 고쳤을 때 돌린다
//
// 지난 호를 고치면 --base 를 준다. PR 점검은 늘 준다. 2026-12-25 지난 26주를 고친 PR 이 가장 나중 호만
// 재고 통과했다.
//
// 보는 것
// - 머리말: 로고·사이트 이름·오른쪽 도구가 모든 페이지에서 같은 자리·같은 크기인지(폰·데스크톱)
// - 머리말 줄: 로고·검색·테마·언어 선택이 한 중앙선에 있고, 버튼 셋의 높이가 같은지
// - 빈 곳: 폰에서 글자·상자 사이가 GAP_MAX 를 넘는 곳
// - 본문 폭: 폰에서 배경·테두리가 있는 상자가 본문 폭 밖으로 나가는지
// - 화면 폭: 340·768·1280px 에서 화면이 옆으로 넘치는지
// - 목차 버튼: 주간호에서 아래로 읽을 때는 숨고, 목차를 지나 위로 스크롤하면 나타나고, 데스크톱에는 없는지
// - 옆 목차: 데스크톱에서 주간호·분기호의 목차가 옆으로 넘쳐 좌우 스크롤이 생기는지,
//   낮은 화면에서 끝 항목을 읽을 때 지금 읽는 항목이 목차 안에 보이는지, 높은 화면에서 맨 아래까지 내리면
//   끝 항목이 지금 읽는 항목인지
// - 어절 안 줄바꿈: 한국어 주간호·분기호에서 여는 괄호 앞, 닫는 괄호와 조사 사이, 가운뎃점 앞, 물결표 앞뒤, %·㎞ 같은 단위의 앞과 조사 사이에서 줄이 바뀌는지
// - 보정 span·말줄임: 줄바꿈 보정 span(.nw)이 inline 인지, 줄 수를 자르는 글이 그 줄 수 안에 드는지
// - 글꼴: 모든 페이지가 사이트의 글꼴 파일을 받아 쓰는지. 이 컴퓨터에 설치된 글꼴로는 통과하지 않는다
// 걸린 것이 있으면 종료 코드 1 로 끝난다. --shots <폴더> 를 주면 주요 페이지 스크린샷을 남긴다.

import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SITE, allPages, buildAt, changedPages, launch, openPage, pool, serve } from "./site-tools.mjs";

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const BASE = arg("--base"), SHOTS = arg("--shots");
const GAP_MAX = 30;
// 일부러 비워 둔 곳. 검색어가 없을 때 결과 수 줄 자리는 비어 있다.
const GAP_ALLOWED = [{ page: "search/", from: "INPUT" }, { page: "en/search/", from: "INPUT" }];
// 일부러 본문 폭 밖으로 내민 상자. 지금은 없다.
const OUTSIDE_ALLOWED = [];

if (!existsSync(SITE)) {
  console.error("site/ 가 없다. 먼저 npm run build 를 돌린다.");
  process.exit(1);
}

// 페이지 종류마다 하나씩 고른다. 가장 나중 것을 쓴다.
const latest = (dir) => {
  const d = join(SITE, dir);
  return existsSync(d) ? readdirSync(d).filter((f) => statSync(join(d, f)).isDirectory()).sort().pop() : null;
};
const years = readdirSync(SITE).filter((f) => /^\d{4}$/.test(f)).sort();
const y = years.at(-1);
const quarters = y ? readdirSync(join(SITE, y)).filter((f) => /^Q\d$/.test(f)).sort() : [];
const PAGES = [
  "", y && `${y}/${quarters.at(-1)}/`, y && quarters.length > 1 && `${y}/${quarters.at(-2)}/`,
  `week/${latest("week")}/`, `quarter/${latest("quarter")}/`, latest("year") && `year/${latest("year")}/`,
  "stats/", y && `stats/${y}/`, y && `stats/${y}/${quarters.at(-1)}/`, "stats/quality/",
  "about/", "search/", "search/?q=종부세", "404.html",
  "en/", `en/week/${latest("en/week")}/`, `en/quarter/${latest("en/quarter")}/`, "en/stats/", "en/stats/quality/", "en/about/",
].filter((p) => p !== false && p !== null && !/null|undefined/.test(p));

// 달라진 페이지. 견줄 커밋을 따로 빌드해 찾는다. 원고를 고치지 않았어도 딸려 바뀐 페이지까지 나온다.
let CHANGED = [];
if (BASE) {
  const old = buildAt(BASE);
  try { CHANGED = changedPages(old.site, SITE).pages.filter((p) => !PAGES.includes(p)); } finally { old.remove(); }
}
if (process.argv.includes("--all")) CHANGED = allPages(SITE).filter((p) => !PAGES.includes(p));
const ALL = [...PAGES, ...CHANGED];
// 주간호·분기호·연간호 본문. 목차와 줄바꿈을 본다.
const ISSUES = ALL.filter((p) => /^(en\/)?(week|quarter|year)\/./.test(p));

const server = await serve(SITE);
const base = server.base;
const browser = await launch();
const problems = [];

async function open(path, width, height) {
  const { page } = await openPage(browser, base, path, { width, height });
  if (path.includes("?q=")) await page.waitForSelector("#results li", { timeout: 5000 }).catch(() => {});
  return page;
}
// 페이지마다 재는 것은 여기에 모아 두고 한꺼번에 돌린다. 폰과 데스크톱으로 한 번씩만 열고 폭을 바꿔 가며
// 재서, 달라진 페이지가 수십 쪽이어도 1분 안팎에 끝난다.
const checks = [];
const each = (paths, widths, run) => checks.push({ paths: new Set(paths), widths, run });
async function runChecks() {
  const phone = (w) => w < 500;
  const jobs = [...new Set(checks.flatMap((c) => [...c.paths]))].flatMap((path) => [true, false].map((isPhone) => {
    const mine = checks.filter((c) => c.paths.has(path));
    return { path, mine, widths: [...new Set(mine.flatMap((c) => c.widths))].filter((w) => phone(w) === isPhone).sort((a, b) => a - b) };
  })).filter((j) => j.widths.length);
  problems.push(...(await pool(jobs, async ({ path, mine, widths }) => {
    const page = await open(path, widths[0]), found = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const c of mine) if (c.widths.includes(width)) found.push(...await c.run(page, path, width));
    }
    await page.close();
    return found;
  })).flat());
}

// 1. 머리말
for (const width of [390, 1280]) {
  const boxes = await pool(PAGES, async (path) => {
    const page = await open(path, width);
    const box = await page.evaluate(() => ["header.site .brand", "header.site .logo", "header.site .tools"].map((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      return r ? [r.left, r.top, r.width, r.height].map(Math.round).join(",") : "없음";
    }).join(" | "));
    await page.close();
    return { path, box };
  });
  const first = boxes[0];
  for (const { path, box } of boxes) if (box !== first.box) problems.push(`머리말 ${width}px: ${path || "/"} 가 ${first.path || "/"} 와 다르다 (${box} ≠ ${first.box})`);
}

// 1-1. 머리말 줄. 높이가 다르거나 중앙선이 어긋나면 이유 모를 이질감이 났다(2026-10-05).
// 언어 선택의 높이를 폭마다 다르게 두므로 그 경계 양쪽을 잰다.
for (const width of [340, 390, 1280]) {
  const page = await open("", width);
  const m = await page.evaluate(() => Object.fromEntries(["logo", "search-link", "theme-toggle", "lang"].map((c) => {
    const r = document.querySelector(`header.site .${c}`).getBoundingClientRect();
    return [c, { mid: r.top + r.height / 2, h: r.height }];
  })));
  await page.close();
  const mids = Object.values(m).map((v) => v.mid), hs = ["search-link", "theme-toggle", "lang"].map((c) => m[c].h);
  if (Math.max(...mids) - Math.min(...mids) > 1) problems.push(`머리말 ${width}px: 중앙선이 어긋난다 (${Object.entries(m).map(([c, v]) => `${c} ${v.mid.toFixed(1)}`).join(", ")})`);
  if (Math.max(...hs) - Math.min(...hs) > 1) problems.push(`머리말 ${width}px: 버튼 높이가 다르다 (검색 ${hs[0]}, 테마 ${hs[1]}, 언어 ${hs[2]})`);
}

// 2~3. 폰에서 빈 곳과 본문 폭
each(ALL, [390], async (page, path) => {
  const found = await page.evaluate((GAP_MAX) => {
    const visible = (e) => {
      const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      return r.width && r.height && cs.visibility !== "hidden" && cs.display !== "none";
    };
    const boxed = (cs) => parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderBottomWidth) > 0 || cs.backgroundColor !== "rgba(0, 0, 0, 0)";
    const els = [...document.querySelectorAll("body *")].filter((e) => {
      if (!visible(e) || e.closest("svg") && e.tagName !== "svg") return false;
      const hasText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      return hasText || boxed(getComputedStyle(e)) || ["IMG", "INPUT", "svg"].includes(e.tagName);
    });
    const name = (e) => (typeof e.className === "string" && e.className ? `.${e.className.split(" ")[0]}` : e.tagName);
    const spans = els.map((e) => { const r = e.getBoundingClientRect(); return [r.top + scrollY, r.bottom + scrollY, e]; }).sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let [, bottom, prev] = spans[0];
    for (const [top, bt, e] of spans.slice(1)) {
      if (top - bottom > GAP_MAX) gaps.push({ gap: Math.round(top - bottom), from: prev.tagName, text: `${name(prev)} → ${name(e)} "${(e.textContent || "").trim().slice(0, 16)}"` });
      if (bt > bottom) { bottom = bt; prev = e; }
    }
    const col = document.querySelector(".wrap").getBoundingClientRect();
    const scrolls = (e) => { for (let a = e.parentElement; a; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX)) return true; return false; };
    const outside = els.filter((e) => boxed(getComputedStyle(e)) && !e.matches("html, body, .wrap") && !scrolls(e))
      .filter((e) => { const r = e.getBoundingClientRect(); return r.left < col.left - 0.5 || r.right > col.right + 0.5; })
      .map((e) => name(e));
    return { gaps, outside: [...new Set(outside)] };
  }, GAP_MAX);
  return [
    ...found.gaps.filter((g) => !GAP_ALLOWED.some((a) => a.page === path && a.from === g.from)).map((g) => `빈 곳 ${path || "/"}: ${g.gap}px ${g.text}`),
    ...found.outside.filter((o) => !OUTSIDE_ALLOWED.includes(o)).map((o) => `본문 폭 밖 ${path || "/"}: ${o}`),
  ];
});

// 4. 화면 폭. 옆으로 넘치는지와 좁은 폰에서 머리말이 한 줄인지
each(ALL, [340, 768, 1280], async (page, path, width) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const lines = await page.evaluate(() => Math.round(document.querySelector("header.site .masthead").getBoundingClientRect().height));
  return [over > 0 && `${width}px 에서 옆으로 ${over}px 넘친다: ${path || "/"}`, width < 500 && lines > 40 && `${width}px 에서 머리말이 두 줄이다: ${path || "/"}`].filter(Boolean);
});
// 340px 만 보면 사이 폭을 놓친다. 375~390px 에서 이름이 두 줄이 된 적이 있다(2026-12-07).
each(["", "en/"], [320, 360, 375, 390, 412, 430], async (page, path, width) => {
  const h = await page.evaluate(() => Math.round(document.querySelector("header.site .masthead").getBoundingClientRect().height));
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  return [h > 40 && `${width}px 에서 머리말이 두 줄이다: ${path || "/"}`, over > 0 && `${width}px 에서 옆으로 ${over}px 넘친다: ${path || "/"}`].filter(Boolean);
});

// 5. 목차 버튼. 주간호를 폰에서 열어 위아래로 옮겨 가며 버튼이 보이는지 본다.
{
  const path = `week/${latest("week")}/`;
  const page = await open(path, 390);
  const at = async (y) => {
    await page.evaluate((y) => scrollTo(0, y), y);
    await page.waitForTimeout(300);
    return page.evaluate(() => getComputedStyle(document.querySelector(".toc-fab")).visibility === "visible");
  };
  const end = await page.evaluate(() => document.getElementById("toc").getBoundingClientRect().bottom + scrollY);
  const steps = [
    [end + 2000, false, "아래로 읽을 때 보인다"],
    [end + 1800, true, "목차를 지나 위로 스크롤해도 안 나온다"],
    [end + 2400, false, "다시 아래로 읽어도 남아 있다"],
    [0, false, "목차가 보이는 곳에서 나온다"],
  ];
  for (const [y, want, msg] of steps) if ((await at(y)) !== want) problems.push(`목차 버튼 ${path}: ${msg}`);
  await page.close();
  const desk = await open(path, 1280);
  if (await desk.evaluate(() => getComputedStyle(document.querySelector(".toc-fab")).display) !== "none") problems.push(`목차 버튼 ${path}: 데스크톱에 있다`);
  await desk.close();
}

// 6. 옆 목차. 데스크톱의 목차는 세로 스크롤 상자라, 줄이 상자보다 넓으면 좌우 스크롤이 생긴다.
each(ISSUES, [1280], async (page, path) => {
  const over = await page.evaluate(() => { const t = document.getElementById("toc"); return t ? t.scrollWidth - t.clientWidth : 0; });
  return over > 0 ? [`옆 목차 ${path}: 옆으로 ${over}px 넘친다`] : [];
});
for (const path of [`week/${latest("week")}/`, `quarter/${latest("quarter")}/`]) {
  // 작은 노트북 높이. 목차가 화면보다 길어 안에서 스크롤된다.
  const low = await open(path, 1280, 600);
  const hidden = await low.evaluate(async () => {
    const t = document.getElementById("toc"), last = [...t.querySelectorAll("a")].pop();
    const e = document.getElementById(last.hash.slice(1));
    scrollTo(0, e.getBoundingClientRect().top + scrollY - 100);
    await new Promise((r) => setTimeout(r, 300));
    const c = t.querySelector("[aria-current]");
    if (c !== last) return "끝 항목이 지금 읽는 항목으로 표시되지 않는다";
    const box = t.getBoundingClientRect(), r = c.getBoundingClientRect();
    // 목차를 끝까지 내리면 끝 항목이 상자 아래 끝에 닿는다. 글꼴에 따라 0.2px 쯤 넘쳐 걸려서 1px 은 봐준다(2026-12-07).
    return r.top >= box.top - 1 && r.bottom <= box.bottom + 1 ? "" : "지금 읽는 항목이 목차 밖에 있다";
  });
  if (hidden) problems.push(`옆 목차 ${path}: 낮은 화면에서 ${hidden}`);
  await low.close();
  // 큰 모니터 높이. 끝의 짧은 항목은 화면 위쪽 3분의 1 선까지 못 올라와, 맨 아래에서도 강조가
  // 그 앞 항목에 머물렀다(2026-10-08).
  const tall = await open(path, 1280, 1440);
  const stuck = await tall.evaluate(async () => {
    scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 300));
    return document.querySelector("#toc [aria-current]") !== [...document.querySelectorAll("#toc a")].pop();
  });
  if (stuck) problems.push(`옆 목차 ${path}: 높은 화면에서 맨 아래까지 내려도 끝 항목이 지금 읽는 항목으로 표시되지 않는다`);
  await tall.close();
}

// 7. 한국어 어절 안 줄바꿈. 여는 괄호 앞, 닫는 괄호와 조사 사이, 가운뎃점 앞, 물결표 앞뒤, 단위의 앞과 조사 사이에서 줄이 바뀌면 안 된다.
// "혐의⏎(일반이적 등)" 처럼 끊겼다(2026-12-07). 막는 처리는 linebreak.mjs 에 있다.
each(ISSUES.filter((p) => !p.startsWith("en/")), [340, 360, 390, 412, 768], async (page, path, width) => {
  const breaks = await page.evaluate(() => {
    const out = [], r = document.createRange();
    const top = (n, i) => { r.setStart(n, i); r.setEnd(n, i + 1); return r.getClientRects()[0]?.top; };
    const tw = document.createTreeWalker(document.querySelector("main") || document.body, NodeFilter.SHOW_TEXT);
    const nodes = []; for (let n; (n = tw.nextNode());) if (n.textContent) nodes.push(n);
    // 텍스트 노드가 span 경계에서 갈리므로 글자를 한 줄로 이어 놓고 이웃 글자를 본다.
    // 화면에서 한 덩어리로 흐르는 글끼리만 본다. CSS 로 블록이 된 span 도 경계다.
    const block = (n) => { let e = n.parentElement; while (e && getComputedStyle(e).display.startsWith("inline")) e = e.parentElement; return e; };
    const chars = nodes.flatMap((n) => [...n.textContent].map((c, i) => ({ c, n, i, b: block(n) })));
    for (let k = 1; k < chars.length; k++) {
      const a = chars[k - 1], b = chars[k];
      if (a.b !== b.b || /\s/.test(a.c) || /\s/.test(b.c)) continue;
      const bad = b.c === "(" || b.c === "·" || a.c === "~" || b.c === "~" || (a.c === ")" && !/[.,:;!?)\]]/.test(b.c)) || /[㎀-㏟]/.test(b.c) || (/[%㎀-㏟]/.test(a.c) && /[가-힣]/.test(b.c));
      if (!bad) continue;
      const ta = top(a.n, a.i), tb = top(b.n, b.i);
      if (ta !== undefined && tb !== undefined && tb > ta + 2) out.push(chars.slice(Math.max(0, k - 6), k).map((x) => x.c).join("") + "⏎" + chars.slice(k, k + 6).map((x) => x.c).join(""));
    }
    return out;
  });
  return breaks.map((b) => `어절 안 줄바꿈 ${path} ${width}px: ${b}`);
});

// 8. 보정 span 과 말줄임. 줄바꿈 보정 span(.nw)은 글 사이에 끼는 inline 이어야 한다. 다른 규칙이
// 이 span 을 잡아 블록으로 만들면 글자 묶음마다 줄이 갈린다(2026-12-08 사고: .top span 이 .nw 를 잡아
// 홈 목록이 깨졌다). 줄 수를 자르는 요소(-webkit-line-clamp)는 정한 줄 수 안에 들어가야 한다.
each(ALL, [390, 1280], async (page, path, width) => {
  const found = await page.evaluate(() => {
    const out = [];
    const nw = [...document.querySelectorAll(".nw")].filter((e) => getComputedStyle(e).display !== "inline");
    if (nw.length) out.push(`줄바꿈 보정 span 이 inline 이 아니다 ${nw.length}곳 (${getComputedStyle(nw[0]).display}: "${nw[0].textContent}")`);
    for (const e of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(e), n = parseInt(cs.webkitLineClamp);
      if (!n || !e.getClientRects().length) continue;
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
      const h = e.getBoundingClientRect().height;
      if (h > n * lh + 2) { out.push(`${n}줄로 자르는 글이 ${Math.round(h / lh)}줄이다: "${e.textContent.trim().slice(0, 30)}"`); break; }
    }
    return out;
  });
  return found.map((f) => `${path || "/"} ${width}px: ${f}`);
});

// 9. 글꼴. 이름만 적고 파일을 보내지 않아, 설치한 사람에게만 Pretendard 로 보였다(2026-12-29).
each(ALL, [390], async (page, path) => {
  const { family, loaded } = await page.evaluate(() => ({
    family: getComputedStyle(document.body).fontFamily.split(",")[0].replace(/"/g, ""),
    loaded: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")),
  }));
  return loaded.includes(family) ? [] : [`글꼴 ${path || "/"}: ${family} 파일을 받지 못했다`];
});

await runChecks();

// --shots <폴더> 면 주요 페이지를 폰·데스크톱 폭으로 찍어 둔다. PR 점검이 산출물로 올려 사람이 본다.
if (SHOTS) {
  mkdirSync(SHOTS, { recursive: true });
  for (const path of ["", `week/${latest("week")}/`, `quarter/${latest("quarter")}/`, "en/"]) for (const width of [390, 1280]) {
    const page = await open(path, width);
    await page.screenshot({ path: join(SHOTS, `${(path || "home").replace(/\/$/, "").replace(/\//g, "_")}-${width}.png`), fullPage: false });
    await page.close();
  }
}

await browser.close();
server.close();
console.log(`페이지 ${PAGES.length}개: ${PAGES.map((p) => p || "/").join(", ")}`);
if (BASE || CHANGED.length) console.log(`${BASE ? `${BASE} 와 달라 ` : ""}더 잰 페이지 ${CHANGED.length}개: ${CHANGED.join(", ") || "없음"}`);
if (problems.length) {
  console.log(problems.join("\n"));
  process.exit(1);
}
console.log("걸린 것 없음");
