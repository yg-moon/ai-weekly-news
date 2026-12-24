// 품질 페이지의 셈을 작은 선정 기록으로 본다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { topFive, qualityWeeks, published, coverRate, missedOf, factChecks, namesMissing } from "./quality.mjs";

const list = (f) => [1, 2, 3, 4, 5].map((rank) => ({ topic: `t${rank}`, rank, ...f(6 - rank) }));
const korea = list((n) => ({ outlets: n, days: n, click: [0, 0] }));
const world = list((n) => ({ score: n * 10, papers: n }));
const ai = list((n) => ({ articles: n, outlets: 1, days: 1 }));
const run = (week, over = {}) => ({ week, selection: { korea, world, ai, ...over } });

test("상위 다섯: 중복은 자리를 차지하지 않고, 같은 값이면 실린 사안이 먼저다", () => {
  const big = { topic: "x", score: 90, papers: 1, out: "국면 없음" };
  assert.deepEqual(topFive("world", [...world, big]).map((t) => t.topic), ["x", "t1", "t2", "t3", "t4"]);
  assert.equal(published(topFive("world", [...world, { ...big, out: "중복" }])), 5);
  assert.equal(published(topFive("world", [{ topic: "x", score: 10, papers: 1, out: "단발" }, ...world])), 5);
  assert.equal(published(topFive("ai", [...ai, { topic: "x", articles: 1, outlets: 2, days: 1, out: "단발" }])), 4);
});

test("지금 방식으로 센 값이 없는 분야는 비우고 비율에서도 뺀다", () => {
  const old = world.map(({ score, papers, ...t }) => ({ ...t, days: 1, outlets: 3 }));
  assert.equal(topFive("world", old), null);
  const weeks = qualityWeeks([run("2026-W52", { world: old }), run("2026-W53", { world: [...world, { topic: "x", score: 90, out: "단발" }] })]);
  assert.equal(coverRate(weeks, "world"), 80);
  assert.equal(coverRate(weeks.slice(0, 1), "world"), null);
});

test("다시 센 값이 있으면 실행 기록 대신 쓰고, 국내는 기록 그대로다", () => {
  const out = { topic: "큰 일", score: 99, papers: 99, out: "단발" };
  const facts = { claims: 10, wrong: 1, unconfirmed: 0 };
  const runs = [run("2026-W43"), run("2026-W42"), run("2026-W41"), run("2026-Q4")];
  const weeks = qualityWeeks(runs, { "2026-W42": { world: [...world, out], facts } });
  assert.deepEqual(weeks.map((w) => w.week), ["2026-W42", "2026-W43"]);
  assert.deepEqual(missedOf(weeks[0]).map((t) => [t.field, t.topic]), [["world", "큰 일"]]);
  assert.equal(published(weeks[0].top.korea), 5);
  assert.deepEqual([weeks[0].facts, weeks[1].facts], [facts, undefined]);
});

test("사실 정확도는 가장 최근 주와 여러 호를 대조한 결과를 새것부터 보인다", () => {
  const w = (week, facts) => ({ week, facts });
  const many = { claims: 3820, label: { ko: "W40~W51" } };
  const weeks = [w("2026-W50", { claims: 1 }), w("2026-W51", many), w("2026-W52", { claims: 2 }), w("2026-W53", { claims: 3 }), w("2027-W01")];
  assert.deepEqual(factChecks(weeks).map((x) => x.week), ["2026-W53", "2026-W51"]);
  assert.deepEqual(factChecks(weeks.slice(0, 2)).map((x) => x.week), ["2026-W51"]);
  assert.deepEqual(factChecks([w("2026-W50")]), []);
});

test("W52 부터 싣지 않은 상위 사안에 영어 이름이 없으면 찾아낸다", () => {
  const miss = (en) => ({ world: [...world, { topic: "큰 일", score: 99, papers: 99, out: "단발", ...en }] });
  assert.deepEqual(namesMissing(qualityWeeks([run("2026-W51", miss()), run("2026-W52", miss())])), ['2026-W52: world "큰 일"']);
  assert.deepEqual(namesMissing(qualityWeeks([run("2026-W52", miss({ en: "Big story" }))])), []);
});
