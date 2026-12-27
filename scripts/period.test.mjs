// 주차와 분기 계산, 시작 단계의 판정을 본다. 파일과 네트워크는 쓰지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isWeek, lastQuarter, lastWeek, quarterOf, quarterWeeks, skippedWeeks, weekOf, weekRange, weeksIn } from "./period.mjs";
import { SOURCES, parseArgs } from "./start-week.mjs";
import { decide, unfinished } from "./start-quarter.mjs";

const at = (kst) => Date.parse(`${kst}+09:00`);

test("직전에 끝난 주: 일요일 밤에는 아직 안 끝난 이번 주가 아니라 지난주다", () => {
  assert.equal(lastWeek(at("2026-12-27T23:59:00")), "2026-W51");
  assert.equal(lastWeek(at("2026-12-28T00:01:00")), "2026-W52");
  assert.equal(lastWeek(at("2026-12-28T06:05:00")), "2026-W52"); // UTC 로는 아직 일요일이다
  assert.equal(lastWeek(at("2027-01-04T06:05:00")), "2026-W53");
  assert.equal(lastWeek(at("2027-01-11T06:05:00")), "2027-W01");
});

test("주차의 기간은 해를 넘는 주에서도 맞는다", () => {
  assert.deepEqual(weekRange("2026-W36"), { from: "2026-08-31", to: "2026-09-06" });
  assert.deepEqual(weekRange("2026-W53"), { from: "2026-12-28", to: "2027-01-03" });
  assert.deepEqual(weekRange("2026-W01"), { from: "2025-12-29", to: "2026-01-04" });
  for (const w of ["2026-W01", "2026-W53", "2027-W01", "2027-W52"]) assert.equal(weekOf(weekRange(w).to), w);
  assert.deepEqual([2026, 2027, 2032].map(weeksIn), [53, 52, 53]);
  assert.deepEqual(["2026-W53", "2027-W53", "2026-W00"].map(isWeek), [true, false, false]);
});

test("분기는 13주이고 53주인 해의 4분기만 14주다", () => {
  assert.equal(quarterWeeks("2026-Q4").length, 14);
  assert.equal(quarterWeeks("2027-Q4").length, 13);
  assert.deepEqual([quarterOf("2026-W13"), quarterOf("2026-W14"), quarterOf("2026-W40")], ["2026-Q1", "2026-Q2", "2026-Q4"]);
  assert.deepEqual([lastQuarter("2026-W52"), lastQuarter("2026-W53"), lastQuarter("2027-W01")], ["2026-Q3", "2026-Q4", "2026-Q4"]);
});

test("start-week 인자: 소스를 짚으면 이미 쓰던 주도 다시 받는다", () => {
  assert.deepEqual(parseArgs([], at("2026-12-28T06:05:00")), { week: "2026-W52", again: false, sources: SOURCES });
  assert.deepEqual(parseArgs(["2026-W40", "front", "cnn"]), { week: "2026-W40", again: true, sources: ["front", "cnn"] });
  assert.equal(parseArgs(["2026-W40", "--again"]).again, true);
  assert.equal(parseArgs(["2027-W53"]), null);
  assert.equal(parseArgs(["fronts"]), null);
});

const until = (last) => ["2026-Q2", "2026-Q3", "2026-Q4", "2027-Q1"].flatMap(quarterWeeks).filter((w) => w <= last);
const editions = (e) => (q) => e[q];

test("분기호 판정: 분기 도중에는 넷째 주간호부터 매주 진행 중인 판이다", () => {
  const e = { "2026-Q3": null };
  assert.match(decide({ week: "2026-W42", weeks: until("2026-W42"), edition: editions(e) }).why, /3개/);
  const p = decide({ week: "2026-W43", weeks: until("2026-W43"), edition: editions(e) });
  assert.deepEqual([p.quarter, p.through, p.weeks.length], ["2026-Q4", "2026-W43", 4]);
  assert.equal(decide({ week: "2026-W44", weeks: until("2026-W44"), edition: editions({ ...e, "2026-Q4": "2026-W43" }) }).through, "2026-W44");
  assert.match(decide({ week: "2026-W44", weeks: until("2026-W44"), edition: editions({ ...e, "2026-Q4": "2026-W44" }) }).why, /이미/);
});

test("분기호 판정: 분기가 끝나면 진행 중인 판을 완성본으로 바꾸고, 완성본은 다시 쓰지 않는다", () => {
  const e = { "2026-Q3": null, "2026-Q4": "2026-W52" };
  const p = decide({ week: "2026-W53", weeks: until("2026-W53"), edition: editions(e) });
  assert.deepEqual([p.quarter, p.through, p.weeks.length, p.missing], ["2026-Q4", undefined, 14, []]);
  // 주간 발행이 늦었으면 쓰지 않고, 다음 주에 완성본으로 잡힌다.
  assert.match(decide({ week: "2026-W53", weeks: until("2026-W52"), edition: editions(e) }).why, /2026-W53/);
  assert.deepEqual([decide({ week: "2027-W01", weeks: until("2027-W01"), edition: editions(e) })].map((x) => [x.quarter, x.through]), [["2026-Q4", undefined]]);
  assert.match(decide({ week: "2026-W53", weeks: until("2026-W53"), edition: editions({ ...e, "2026-Q4": null }) }).why, /완성본이 이미/);
});

test("분기호 판정: 지정받은 분기와 빠진 주차", () => {
  const weeks = until("2026-W52").filter((w) => w !== "2026-W30");
  const edition = editions({ "2026-Q3": null, "2026-Q4": "2026-W52" });
  assert.deepEqual(decide({ week: "2026-W52", weeks, edition, given: "2026-Q3" }).missing, ["2026-W30"]);
  assert.equal(decide({ week: "2026-W52", weeks, edition, given: "2026-Q4" }).through, "2026-W52");
  assert.match(decide({ week: "2026-W52", weeks, edition, given: "2027-Q1" }).why, /시작하지/);
});

test("거른 주와 완성본이 없는 끝난 분기를 알린다", () => {
  const skip = (last, gone) => until(last).filter((w) => w !== gone);
  assert.deepEqual(skippedWeeks(until("2026-W52"), "2026-W53"), []);
  assert.deepEqual(skippedWeeks(skip("2026-W52", "2026-W52"), "2026-W52"), []); // 이번에 만들 주는 거른 주가 아니다
  assert.deepEqual(skippedWeeks(skip("2027-W01", "2026-W53"), "2027-W02"), ["2026-W53"]);
  assert.deepEqual(skippedWeeks([], "2026-W52"), []);
  // W53 이 끝내 안 나오면 판정은 새 분기로 넘어간다. 완성본이 빠진 것은 unfinished 가 알린다.
  const edition = editions({ "2026-Q2": null, "2026-Q3": null, "2026-Q4": "2026-W52" });
  const late = { week: "2027-W01", weeks: skip("2027-W01", "2026-W53"), edition };
  assert.match(decide(late).why, /2027-Q1/);
  assert.deepEqual(unfinished(late), ["2026-Q4"]);
  assert.deepEqual(unfinished({ week: "2026-W52", weeks: until("2026-W52"), edition }), []); // 아직 안 끝난 분기
  assert.deepEqual(unfinished({ ...late, edition: editions({ "2026-Q2": null, "2026-Q3": null, "2026-Q4": null }) }), []);
});
