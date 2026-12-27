// 주간호의 시작 단계. 대상 주를 정하고 그 주의 헤드라인을 /tmp/<WEEK>/ 에 받는다. 주간 런북 1·2절.
//
//   node scripts/start-week.mjs                    # 직전에 끝난 주
//   node scripts/start-week.mjs 2026-W40           # 주차를 지정받았을 때
//   node scripts/start-week.mjs 2026-W40 --again   # 이미 발행한 주를 다시 낼 때
//   node scripts/start-week.mjs 2026-W40 front cnn # 못 받은 소스만 다시 받을 때
//
// 이미 발행된 주면 받지 않고 끝난다. 받기는 collect-headlines.mjs 가 소스마다 따로 한다. 한 소스가 실패하거나
// 한 건도 안 받아져도 나머지는 받고, 끝에 다시 받을 명령을 낸다. 경고(stderr)는 그대로 화면에 나온다.
// 앞선 주 가운데 주간호가 없는 주가 있으면 알린다. 루틴은 직전에 끝난 주만 보므로, 한 번 거른 주는 알리지
// 않으면 아무도 모르고 지나간다.

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isWeek, lastWeek, skippedWeeks, weekRange } from "./period.mjs";

export const SOURCES = ["domestic", "front", "world", "tech", "ai", "aimedia", "cnn"];

export function parseArgs(args, now) {
  const again = args.includes("--again");
  const rest = args.filter((a) => a !== "--again");
  const sources = rest.filter((a) => SOURCES.includes(a));
  const ids = rest.filter((a) => !SOURCES.includes(a));
  if (ids.length > 1 || (ids.length && !isWeek(ids[0]))) return null;
  // 소스를 짚어 다시 받는 것은 발행하던 주의 보충이다.
  return { week: ids[0] ?? lastWeek(now), again: again || sources.length > 0, sources: sources.length ? sources : SOURCES };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const got = parseArgs(process.argv.slice(2));
  if (!got) {
    console.error(`사용법: node scripts/start-week.mjs [<WEEK>] [--again] [${SOURCES.join("|")} ...]`);
    process.exit(2);
  }
  const { week, again, sources } = got;
  const { from, to } = weekRange(week);
  console.log(`대상 주 ${week} (월요일 ${from}, 일요일 ${to})`);
  const skipped = skippedWeeks(readdirSync("content/week").filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)), week);
  if (skipped.length) console.log(`주간호가 없는 앞선 주 ${skipped.join(", ")}. 이번 실행에서 만들지 않고 알림에 적는다.`);
  if (!again && existsSync(`content/week/${week}.md`)) {
    console.log(`이미 발행된 주다(content/week/${week}.md). 받지 않고 끝낸다.`);
    process.exit(0);
  }

  const dir = `/tmp/${week}`;
  mkdirSync(dir, { recursive: true });
  const count = (f) => readFileSync(f, "utf8").split("\n").filter((l) => l.startsWith("- ")).length;
  const failed = [];
  for (const s of sources) {
    const file = `${dir}/${s}.md`;
    const fd = openSync(file, "w");
    // papers.md 는 front 를 받을 때 같은 응답에서 나온다.
    const papers = s === "front" ? ["--papers", `${dir}/papers.md`] : [];
    const r = spawnSync("node", ["scripts/collect-headlines.mjs", from, to, s, ...papers], { stdio: ["ignore", fd, "inherit"] });
    closeSync(fd);
    // 한 주에 한 건도 없는 소스는 없다. 받는 쪽이 죽지 않았어도 0건이면 못 받은 것으로 본다.
    let ok = r.status === 0;
    for (const f of papers.length && r.status === 0 ? [file, papers[1]] : [file]) {
      const n = count(f);
      console.log(`${r.status !== 0 ? "실패" : n ? "받음" : "비었음"}  ${f}  ${n}건`);
      if (!n) ok = false;
    }
    if (!ok) failed.push(s);
  }
  if (failed.length) {
    console.log(`\n받지 못한 소스가 있다. 다시 받는다: node scripts/start-week.mjs ${week} ${failed.join(" ")}`);
    process.exit(1);
  }
}
