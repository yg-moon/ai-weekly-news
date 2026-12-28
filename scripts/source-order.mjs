// 출처의 종류와 순서. build.mjs 가 화면의 출처를 정렬하고, check-sources.mjs 가 종류를 읽는다.
//
// 1차 출처 → 주요 매체 → 보조 매체 순이고, 같은 종류 안에서는 이름의 가나다·알파벳순이다.
// 종류는 RUNBOOK_WEEKLY 7절 표를 읽어서 정한다. 목록을 여기에 한 번 더 적으면
// 7절을 고칠 때마다 두 곳이 어긋난다.

import { readFileSync } from "node:fs";
import { OUTLETS_EN } from "./outlets-en.mjs";

const section = readFileSync(new URL("../docs/RUNBOOK_WEEKLY.md", import.meta.url), "utf8")
  .split("### 7. 매체")[1]
  .split("### 8.")[0];

// 표 칸 하나를 매체 이름 목록으로 바꾼다. "(15곳)" 같은 괄호는 이름이 아니다.
const cell = (s) =>
  s.split("·").map((x) => x.replace(/\([^)]*\)/g, "").trim()).filter(Boolean);

const main = new Set();
const sub = new Set();
export const mainBy = {};
export const blocked = new Set();
for (const line of section.split("\n")) {
  const c = line.split("|").map((x) => x.trim());
  if (c.length < 4) continue;
  if (["국내", "해외", "AI"].includes(c[1])) {
    mainBy[c[1]] = new Set();
    for (const n of cell(c[2])) if (!n.includes("1차 출처")) main.add(n), mainBy[c[1]].add(n);
    for (const n of cell(c[3])) sub.add(n);
  }
  // 차단 표의 매체도 매체다. 주요 목록에 없으면 보조로 본다.
  // 막힌 쪽(둘째 칸)은 원문을 대조할 수 없으므로 따로 모아 둔다.
  if (/\(40[13]|연결 실패|챌린지|봇 확인/.test(line)) {
    for (const n of [...cell(c[1]), ...cell(c[2])]) sub.add(n);
    for (const n of cell(c[2])) blocked.add(n);
  }
}

// 국내 출처의 균형. 보수와 진보 신문을 같은 수로 인용한다(RUNBOOK_WEEKLY 7절). 다른 매체는 어느 쪽으로도 세지 않는다.
const CAMPS = { 보수: ["조선일보", "중앙일보", "동아일보"], 진보: ["한겨레", "경향신문"] };
export const BALANCE_FROM = "2026-W53";

// 국내 항목마다 두 쪽에서 인용한 신문을 돌려준다. 같은 신문의 기사 여러 건은 한 곳이다.
export function camps(body) {
  const korea = body.split(/^## /m).find((s) => s.startsWith("국내")) ?? "";
  return korea.split(/^### /m).slice(1).map((it) => {
    const line = it.match(/^- \*\*출처\*\*.*$/m)?.[0] ?? "";
    const names = new Set([...line.matchAll(/\[([^\]]+)\]\(/g)].map((m) => m[1]));
    const [right, left] = Object.values(CAMPS).map((c) => c.filter((n) => names.has(n)));
    return { title: it.split("\n")[0].trim(), right, left };
  });
}

// 두 쪽의 신문 수가 다른 항목의 제목과 수.
export const unbalanced = (body) =>
  camps(body).filter((i) => i.right.length !== i.left.length)
    .map((i) => `"${i.title}" 보수 ${i.right.length}곳, 진보 ${i.left.length}곳`);

export const baseName = (n) => n.replace(/\s*\(Wikipedia\)$/, "");
const KO = Object.fromEntries(Object.entries(OUTLETS_EN).map(([ko, en]) => [en, ko]));

// 0 은 1차 출처, 1 은 주요, 2 는 보조다. 표 어디에도 없는 이름은 발표 주체의 1차 출처다.
export function tier(name) {
  const n = baseName(name);
  const ko = KO[n] ?? n;
  return main.has(ko) ? 1 : sub.has(ko) ? 2 : 0;
}

// 기사 주소에 든 날짜나 기사 번호. 같은 매체 안에서는 큰 쪽이 나중 기사다.
export function articleKey(url) {
  const d = url.match(/\/(20\d{2})\/(\d{1,2})\/(\d{1,2})\//);
  if (d) return Number(d[1] + d[2].padStart(2, "0") + d[3].padStart(2, "0"));
  const n = url.match(/article\/(?:newspaper\/)?\d+\/(\d+)|-b(\d{6,})\.html|theverge\.com\/[^/]+\/(\d{5,})/);
  return n ? Number(n[1] ?? n[2] ?? n[3]) : null;
}

// [[이름, [주소, ...]], ...] 를 정렬해 돌려준다. 주소 하나라도 앞뒤를 알 수 없으면 그 매체는 쓴 순서를 둔다.
export function sortSources(groups, lang = "ko") {
  const { compare } = new Intl.Collator(lang);
  return groups
    .map(([name, urls]) => {
      const keys = new Map(urls.map((u) => [u, articleKey(u)]));
      return [name, [...keys.values()].includes(null) ? urls : [...urls].sort((a, b) => keys.get(a) - keys.get(b))];
    })
    .sort(([a], [b]) => tier(a) - tier(b) || compare(a, b));
}
