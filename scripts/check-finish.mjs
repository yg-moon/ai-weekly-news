// 원고를 여러 개 고친 PR 이 마무리 점검의 결과를 본문에 적었는지 본다. 항목과 하는 법은 QUALITY_CHECKS 6절에 있다.
// 2026-12-25 지난 26주를 고친 뒤, 사용자가 묻기 전까지 화면 뒤쪽과 다른 문서의 숫자를 보지 않았다.
//
//   node scripts/check-finish.mjs --base origin/main --body pr.md    PR 을 열기 전에
//   PR_BODY=… node scripts/check-finish.mjs --base origin/main       PR 점검(finish.yml)
//
// 적었는지만 본다. 정말 했는지는 보지 못한다. 매주의 발행은 원고가 5개를 넘지 않아 걸리지 않는다.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MANY = 5;
export const ITEMS = ["글", "화면", "다른 곳", "남은 것"];

// 한국어판과 영문판은 한 원고로 센다.
export const manuscriptsOf = (files) => [...new Set(files.map((f) => f.match(/^content\/(?:en\/)?((?:week|quarter|year)\/[^/]+)\.md$/)?.[1]).filter(Boolean))].sort();

export function finishProblems(files, body) {
  if (manuscriptsOf(files).length < MANY) return [];
  const section = `\n${(body ?? "").replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "")}`.split(/\n## +마무리 점검 *\n/)[1]?.split(/\n#{1,2} /)[0];
  if (section === undefined) return ['PR 본문에 "## 마무리 점검" 이 없다'];
  return ITEMS.flatMap((name) => {
    const m = section.match(new RegExp(`^[-*] \\[([ xX])\\] \\*\\*${name}\\*\\*:?(.*)$`, "m"));
    if (!m) return [`"${name}" 항목이 없다`];
    if (m[1] === " ") return [`"${name}" 을 끝냈다는 표시([x])가 없다`];
    // 남은 것은 "없음" 한마디로 충분하다.
    return m[2].trim().length < (name === "남은 것" ? 2 : 10) ? [`"${name}" 의 결과가 없다. 무엇을 얼마나 봤는지 적는다`] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const files = execFileSync("git", ["diff", "--name-only", `${arg("--base") ?? "origin/main"}...HEAD`], { cwd: join(import.meta.dirname, ".."), encoding: "utf8" }).split("\n");
  const count = manuscriptsOf(files).length;
  const problems = finishProblems(files, arg("--body") ? readFileSync(arg("--body"), "utf8") : process.env.PR_BODY);
  if (problems.length) {
    console.error(`원고 ${count}개를 고쳤는데 마무리 점검이 끝나지 않았다(docs/QUALITY_CHECKS.md 6절):\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(count < MANY ? `원고 ${count}개. 마무리 점검은 ${MANY}개부터 본다` : `원고 ${count}개. 마무리 점검의 네 항목이 모두 있다`);
}
