// 분기호의 시작 단계. 어느 분기의 어느 판(완성본, 진행 중인 판)을 쓸지, 쓸 것이 없는지 정한다. 분기 런북 1절.
//
//   node scripts/start-quarter.mjs           # 루틴이 돌 때
//   node scripts/start-quarter.mjs 2026-Q3   # 분기를 지정받았을 때

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isQuarter, lastQuarter, lastWeek, quarterOf, quarterWeeks, weekRange } from "./period.mjs";

export const MIN_WEEKS = 4;

// week     직전에 끝난 주
// weeks    발행된 주간호 주차 목록
// edition  분기 → 분기호가 없으면 undefined, 완성본이면 null, 진행 중인 판이면 그 through
// given    지정받은 분기
export function decide({ week, weeks, edition, given }) {
  const has = (w) => weeks.includes(w);
  const cur = quarterOf(week);
  const plan = (quarter, through) => {
    const all = quarterWeeks(quarter);
    const span = through ? all.slice(0, all.indexOf(through) + 1) : all;
    return { quarter, through, weeks: span, missing: span.filter((w) => !has(w)) };
  };
  const done = given ?? lastQuarter(week);
  const last = quarterWeeks(done).at(-1);

  if (given) {
    if (last <= week) return has(last) ? plan(given) : { why: `${given} 의 마지막 주간호 ${last} 가 없다` };
    if (given !== cur) return { why: `${given} 는 아직 시작하지 않았다` };
    return has(week) ? plan(given, week) : { why: `기준 주의 주간호 ${week} 가 없다` };
  }

  // 1. 완성본. 가장 최근에 끝난 분기의 마지막 주간호가 있고, 분기호가 없거나 진행 중인 판이다.
  if (has(last) && edition(done) !== null) return plan(done);
  // 2. 진행 중인 판. 직전에 끝난 주의 주간호가 있고, 그 분기 주간호가 넷 이상이고, 그 주를 기준으로 쓴 판이 없다.
  const n = weeks.filter((w) => quarterOf(w) === cur).length;
  if (!has(week)) return { why: `직전에 끝난 주의 주간호 ${week} 가 없다` };
  if (edition(cur) === null) return { why: `${cur} 완성본이 이미 있다` };
  if (n < MIN_WEEKS) return { why: `${cur} 주간호가 ${n}개다(${MIN_WEEKS}개부터 쓴다)` };
  if (edition(cur) === week) return { why: `${cur} 는 이미 ${week} 기준으로 썼다` };
  return plan(cur, week);
}

// 끝났는데 분기호가 아직 진행 중인 판인 분기. 마지막 주간호가 끝내 안 나오면 decide 는 다음 분기로 넘어가므로,
// 완성본과 연간호가 빠진 것을 따로 알린다.
export function unfinished({ week, weeks, edition }) {
  return [...new Set(weeks.map(quarterOf))].sort().filter((q) => quarterWeeks(q).at(-1) <= week && edition(q));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [given, ...more] = process.argv.slice(2);
  if (more.length || (given && !isQuarter(given))) {
    console.error("사용법: node scripts/start-quarter.mjs [<Y>-Q<분기>]");
    process.exit(2);
  }
  const week = lastWeek();
  const weeks = readdirSync("content/week").filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3));
  const edition = (q) => {
    const f = `content/quarter/${q}.md`;
    return existsSync(f) ? readFileSync(f, "utf8").match(/^through:\s*(\S+)/m)?.[1] ?? null : undefined;
  };
  const p = decide({ week, given, weeks, edition });
  console.log(`직전에 끝난 주 ${week}`);
  if (p.why) {
    console.log(`쓸 분기호가 없다: ${p.why}. 아무것도 하지 않고 끝낸다.`);
  } else {
    const [a, b] = [p.weeks[0], p.weeks.at(-1)];
    console.log(`쓸 분기호 ${p.quarter} ${p.through ? `진행 중인 판 (through: ${p.through})` : "완성본"}`);
    console.log(`period_start: ${weekRange(a).from}\nperiod_end: ${weekRange(b).to}`);
    console.log(`읽을 주간호 ${a}~${b} ${p.weeks.length - p.missing.length}개${p.missing.length ? `, 빠진 주차 ${p.missing.join(", ")}` : ""}`);
  }
  for (const q of unfinished({ week, weeks, edition })) {
    if (q === p.quarter) continue;
    const last = quarterWeeks(q).at(-1);
    console.log(`완성본이 없는 끝난 분기 ${q}: 마지막 주간호 ${last} 가 ${weeks.includes(last) ? "늦게 나왔다" : "없다"}. 이번 실행에서 만들지 않고 알림에 적는다.`);
  }
}
