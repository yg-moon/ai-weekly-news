// 배포된 페이지를 받아 본다. CI 성공은 빌드가 끝났다는 뜻이지 페이지가 제대로 나왔다는 뜻이 아니다.
//
//   node scripts/check-live.mjs 2026-W52     # 주간호
//   node scripts/check-live.mjs 2026-Q4      # 분기호
//   node scripts/check-live.mjs 2026         # 연간호
//
// 한국어판과 영문판이 응답 200 에 항목 15건이고, 기간 목록에 그 호가 한 줄 있어야 한다. 다르면 exit 1 이다.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isQuarter, isWeek, quarterOf } from "./period.mjs";

export const SITE = "https://yg-moon.github.io/ai-weekly-news";
const ITEMS = 15;

// 발행물의 경로와 그 호가 놓이는 목록의 경로(주간 런북 "제목과 경로 규약").
export function pathsOf(id) {
  if (isWeek(id)) return { page: `week/${id}/`, list: `${quarterOf(id).replace("-", "/")}/` };
  if (isQuarter(id)) return { page: `quarter/${id}/`, list: `${id.replace("-", "/")}/` };
  if (/^\d{4}$/.test(id)) return { page: `year/${id}/`, list: `${id}/annual/` };
  return null;
}

const lines = (html, s) => html.split("\n").filter((l) => l.includes(s)).length;

// get(url) 은 { code, html } 을 준다.
export function checkLive(id, get) {
  const { page, list } = pathsOf(id);
  const ko = get(`${SITE}/${page}`), en = get(`${SITE}/en/${page}`), li = get(`${SITE}/${list}`);
  return [
    ["응답", ko.code, 200],
    ["항목", lines(ko.html, '<article class="item"'), ITEMS],
    ["목록", lines(li.html, page), 1],
    ["영문 응답", en.code, 200],
    ["영문 항목", lines(en.html, '<article class="item"'), ITEMS],
  ].map(([name, got, want]) => ({ name, got, want, ok: got === want }));
}

function curl(url) {
  try {
    const out = execFileSync("curl", ["-s", "-m", "30", "-w", "\n@@@%{http_code}", url], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const i = out.lastIndexOf("\n@@@");
    return { code: Number(out.slice(i + 4)), html: out.slice(0, i) };
  } catch {
    return { code: 0, html: "" };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const id = process.argv[2] ?? "";
  if (process.argv.length !== 3 || !pathsOf(id)) {
    console.error("사용법: node scripts/check-live.mjs <WEEK|QUARTER|YEAR>");
    process.exit(2);
  }
  const got = checkLive(id, curl);
  for (const r of got) console.log(`${r.name}: ${r.got}${r.ok ? "" : `  ← ${r.want} 이어야 한다`}`);
  process.exit(got.every((r) => r.ok) ? 0 : 1);
}
