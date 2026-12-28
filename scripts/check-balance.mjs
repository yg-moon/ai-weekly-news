// 한 분기의 국내 출처가 보수·진보 한쪽으로 기울었는지 본다. 분기호 완성본을 낼 때 한 번 돌린다(RUNBOOK_QUARTERLY 8절).
// 한 호의 어긋남은 check-sources.mjs 가 알리고, 여기서는 쌓인 것을 본다. 기울어도 발행을 막지 않으므로 늘 exit 0 이다.
//
//   node scripts/check-balance.mjs 2027-Q1

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isQuarter, quarterWeeks } from "./period.mjs";
import { BALANCE_FROM, camps } from "./source-order.mjs";

// 이보다 크면 기운 것으로 본다.
const MAX_SHARE = 55; // 두 쪽 인용 가운데 많은 쪽의 비율(%)
const MAX_ONE_SIDED = 20; // 한쪽 신문만 인용한 항목의 비율(%)

export function balance(bodies) {
  const items = bodies.flatMap(camps);
  const right = items.flatMap((i) => i.right), left = items.flatMap((i) => i.left);
  const papers = {};
  for (const n of [...right, ...left]) papers[n] = (papers[n] ?? 0) + 1;
  const oneSided = items.filter((i) => !i.right.length !== !i.left.length).length;
  const pct = (n, of) => (of ? (n / of) * 100 : 0);
  const share = pct(Math.max(right.length, left.length), right.length + left.length);
  const oneSidedShare = pct(oneSided, items.length);
  const tilted = [
    ...(share > MAX_SHARE ? [`${right.length > left.length ? "보수" : "진보"} 신문이 두 쪽 인용의 ${share.toFixed(1)}% (기준 ${MAX_SHARE}%)`] : []),
    ...(oneSidedShare > MAX_ONE_SIDED ? [`한쪽 신문만 인용한 항목이 ${oneSidedShare.toFixed(1)}% (기준 ${MAX_ONE_SIDED}%)`] : []),
  ];
  return { items: items.length, right: right.length, left: left.length, oneSided, papers, tilted };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const quarter = process.argv[2] ?? "";
  if (!isQuarter(quarter)) {
    console.error("사용법: node scripts/check-balance.mjs <Y>-Q<분기>");
    process.exit(2);
  }
  const weeks = quarterWeeks(quarter).filter((w) => existsSync(`content/week/${w}.md`));
  const b = balance(weeks.map((w) => readFileSync(`content/week/${w}.md`, "utf8")));
  console.log(`${quarter} 주간호 ${weeks.length}개, 국내 ${b.items}건`);
  console.log(`  인용: 보수 ${b.right}, 진보 ${b.left}`);
  console.log(`  신문별: ${Object.entries(b.papers).sort((x, y) => y[1] - x[1]).map(([n, c]) => `${n} ${c}`).join(", ")}`);
  console.log(`  한쪽만 인용한 항목: ${b.oneSided}건`);
  if (quarterWeeks(quarter)[0] < BALANCE_FROM) console.log(`판정하지 않음: ${BALANCE_FROM} 에 시작한 규칙이라 분기 전체에 적용되지 않았다`);
  else console.log(b.tilted.length ? `기울었음: ${b.tilted.join(", ")}` : "기준 안");
}
