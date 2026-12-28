// 출처 줄을 본다. 네 가지를 짚는다. 순서는 빌드가 맞추므로 보지 않는다.
//   - 그 분야의 주요 매체가 하나도 없는 것 (8절). 해외 항목에 국내 주요 매체만 있어도 걸린다.
//     AI 는 연구소 1차 출처도 주요 자리로 본다
//   - 원문을 받을 수 없는 매체를 쓴 것 (3절, 7절 차단 표)
//   - 독립 매체가 한 곳뿐인 것 (8절). 발표 주체의 1차 출처와 위키백과는 세지 않는다
//   - 국내 항목의 보수·진보 신문 수가 다른 것 (7절). 발행은 막지 않는다. 쌓인 것은 check-balance.mjs 가 분기마다 본다
//
//   node scripts/check-sources.mjs content/week/2026-W38.md
//
// 매체 분류는 source-order.mjs 가 RUNBOOK_WEEKLY 7절 표에서 읽는다.

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { BALANCE_FROM, baseName, blocked, mainBy, tier, unbalanced } from "./source-order.mjs";

const flags = [];
const primary = new Map();
for (const file of process.argv.slice(2)) {
  let field = "";
  const text = readFileSync(file, "utf8");
  if (basename(file, ".md") >= BALANCE_FROM)
    for (const m of unbalanced(text)) flags.push(`${file} [국내] 보수·진보 신문 수가 다름(7절): ${m}`);
  for (const line of text.split("\n")) {
    const h = line.match(/^## (\S+)/);
    if (h) field = h[1];
    if (!line.startsWith("- **출처**")) continue;
    const names = [];
    for (const m of line.matchAll(/\[([^\]]+)\]\(/g))
      if (!names.includes(m[1])) names.push(m[1]);
    const ranks = names.map(tier);
    names.forEach((n, i) => {
      if (ranks[i] === 0) primary.set(n, (primary.get(n) ?? 0) + 1);
    });
    // 주요 매체는 그 분야 것이어야 한다. AI 는 연구소 1차 출처가 주요 자리에 있다(7절 표).
    const own = mainBy[field];
    if (own && !names.some((n, i) => own.has(baseName(n)) || (field === "AI" && ranks[i] === 0)))
      flags.push(`${file} [${field}] ${field} 주요 매체 없음: ${names.join(" / ")}`);
    const outlets = names.filter((n, i) => ranks[i] !== 0 && !/Wikipedia/.test(n));
    if (outlets.length === 1) flags.push(`${file} [${field}] 독립 매체가 한 곳뿐: ${names.join(" / ")}`);
    // 위키백과 링크는 위키백과를 받은 것이라 인용된 매체가 막혀 있어도 해당하지 않는다.
    for (const n of names)
      if (blocked.has(n)) flags.push(`${file} [${field}] 받을 수 없는 매체: ${n}`);
  }
}
if (flags.length) {
  console.log("\n확인할 것 — 주요 매체에서 먼저 찾고, 한 곳뿐이면 다른 매체를 더 찾고(8절), 막힌 매체는 빼고 받아지는 원문으로 대조한다(3절)");
  for (const f of flags) console.log("  " + f);
}

console.log("\n발표 주체로 본 이름 — 매체가 섞여 있으면 7절 표 안의 매체로 바꾼다");
for (const [n, c] of [...primary].sort((a, b) => b[1] - a[1]))
  console.log(`  ${n} (${c}회)`);
