// 발행물 기계 검사가 어긴 원고를 잡는지, 배포 확인이 어긋난 페이지를 잡는지 본다. 네트워크는 쓰지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as c from "./check-issue.mjs";
import { SITE, checkLive, pathsOf } from "./check-live.mjs";

const item = (n, { date = "12월 15일 (화)", what = "하나다.", src = "[KBS](https://n.news.naver.com/article/056/1)" } = {}) =>
  `### ${n}. 제목\n\n- **날짜**: ${date}\n- **무슨 일**: ${what}\n- **왜 중요한가**: 이유다.\n- **출처**: ${src}\n`;
const issue = (...items) => `---\nweek: 2026-W51\n---\n\n## 국내\n\n${items.join("\n")}`;

test("건수와 빠진 칸", () => {
  assert.deepEqual(c.counts(issue(item(1), item(2)) + "\n## 해외\n"), [{ field: "국내", n: 2 }, { field: "해외", n: 0 }]);
  assert.deepEqual(c.missingParts(issue(item(1), item(2).replace("**출처**", "출처"))), ["누락: 2. 제목 → 출처"]);
});

test("문단을 나누지 않은 본문과 날짜순 연표", () => {
  const five = "가다. 나다. 다다. 라다. 마다.";
  assert.deepEqual(c.unsplit(issue(item(1, { what: five }))), ["문단 미분리: 1. 제목 (5문장)"]);
  assert.deepEqual(c.unsplit(issue(item(1, { what: five.replace("다다. ", "다다.\n\n  ") }))), []);
  assert.deepEqual(c.chronicles(issue(item(1, { what: "15일 가다.\n\n  16일 나다." }))), ["연표: 1. 제목 (날짜로 시작하는 문단 2개)"]);
});

test("출처 라벨: 다른 매체와 받지 못한 페이지를 가른다", () => {
  const page = (name) => () => `<meta property="og:article:author" content="${name} | 네이버">`;
  const md = issue(item(1));
  assert.deepEqual(c.naverLabels(md, page("KBS")), []);
  assert.deepEqual(c.naverLabels(md, page("SBS")), ["불일치: KBS / 실제 SBS / https://n.news.naver.com/article/056/1"]);
  assert.deepEqual(c.naverLabels(md, () => ""), ["확인 못 함: KBS / https://n.news.naver.com/article/056/1"]);
  assert.equal(c.dashLabels("[KBS — 단독](u)").length, 1);
  assert.deepEqual(c.otherLinks("[BBC](https://www.bbc.com/news/a) / [KBS](https://n.news.naver.com/article/056/1)"), ["BBC → https://www.bbc.com/news"]);
});

test("표현 검사는 줄 번호와 함께 낸다", () => {
  assert.deepEqual(c.cliches("가\n이 일이 분수령이다"), ["2:분수령"]);
  assert.equal(c.outletTalk("외교부 발표에 따르면 그렇다").length, 1);
  assert.equal(c.makerTalk("헤드라인에서 많이 반복됐다").length, 1);
  assert.equal(c.relativeDates("최근 늘었다").length, 1);
  assert.equal(c.relativeDates("12월 15일 늘었다").length, 0);
});

test("대상 주를 벗어난 날짜: 해를 넘는 주도 본다", () => {
  assert.deepEqual(c.outsideWeek(issue(item(1, { what: "12월 31일까지다." })), "2026-W51"), ["주 이후: 12월 31일"]);
  assert.deepEqual(c.outsideWeek(issue(item(1, { date: "12월 13일–15일 (일–화)" })), "2026-W51"), ["날짜 칸이 주 밖: 12월 13일–15일 (일–화)"]);
  assert.deepEqual(c.outsideWeek(issue(item(1, { date: "12월 31일–1월 2일 (목–토)" })), "2026-W53"), []);
  const what = "12월 30일과 1월 3일에 있었고 1월 5일 시행된다.";
  assert.deepEqual(c.outsideWeek(issue(item(1, { what, date: "1월 2일 (토)" })), "2026-W53"), ["주 이후: 1월 5일"]);
  assert.deepEqual(c.outsideWeek(issue(item(1, { what, date: "1월 6일 (수)" })), "2027-W01"), []);
});

test("검사 번호와 이름이 QUALITY_CHECKS 3절의 소제목과 같다", () => {
  const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const doc = [...read("../docs/QUALITY_CHECKS.md").matchAll(/^### (3\.\S+ .+)$/gm)].map((m) => m[1].replace(" (네트워크 필요)", ""));
  const code = [...read("./check-issue.mjs").matchAll(/(?:show|script)\(["`](3\.\S+ [^"`]+?)(?: \(\$\{| —|["`])/g)].map((m) => m[1]);
  assert.deepEqual(doc.filter((t) => !code.includes(t)), []);
  assert.deepEqual(code.filter((t) => !doc.includes(t) && !/네이버 외 링크/.test(t)), []);
});

test("배포 확인: 경로와 어긋난 값", () => {
  assert.deepEqual(pathsOf("2026-W53"), { page: "week/2026-W53/", list: "2026/Q4/" });
  assert.deepEqual(pathsOf("2026-Q4"), { page: "quarter/2026-Q4/", list: "2026/Q4/" });
  assert.deepEqual(pathsOf("2026"), { page: "year/2026/", list: "2026/annual/" });
  assert.equal(pathsOf("W53"), null);
  const items = '<article class="item"\n'.repeat(15);
  const get = (url) => ({ code: 200, html: url === `${SITE}/2026/Q4/` ? 'href="../../week/2026-W52/"' : items });
  assert.ok(checkLive("2026-W52", get).every((r) => r.ok));
  assert.deepEqual(checkLive("2026-W52", (u) => (u.includes("/en/") ? { code: 404, html: "" } : get(u))).filter((r) => !r.ok).map((r) => r.name), ["영문 응답", "영문 항목"]);
});
