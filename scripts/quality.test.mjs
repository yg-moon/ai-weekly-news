// 품질 페이지의 셈을 작은 선정 기록으로 본다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { topFive, qualityWeeks, published, coverRate, missedOf, factTotal, factRates, namesMissing } from "./quality.mjs";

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

test("사실 정확도는 한꺼번에 대조한 지난 호와 매주의 검사를 모두 더한다", () => {
  const w = (week, facts) => ({ week, facts });
  const f = (claims, wrong, unconfirmed, more) => ({ claims, wrong, unconfirmed, ...more });
  const weeks = [w("2026-W50"), w("2026-W51", f(12040, 705, 112, { from: "2026-W14", items: 570 })), w("2026-W52", f(301, 13, 7)), w("2026-W53"), w("2027-W01", f(200, 2, 1))];
  assert.deepEqual(factTotal(weeks), { from: "2026-W14", to: "2027-W01", items: 600, claims: 12541, wrong: 720, unconfirmed: 120 });
  assert.deepEqual(factTotal([weeks[2]]), { from: "2026-W52", to: "2026-W52", items: 15, claims: 301, wrong: 13, unconfirmed: 7 });
  assert.equal(factTotal([w("2026-W50")]), null);
});

test("사실 정확도는 전체 가운데 비율로 내고 셋을 더하면 100 이다", () => {
  assert.deepEqual(factRates({ claims: 12040, wrong: 664, unconfirmed: 1190 }), ["84.6", "5.5", "9.9"]);
  assert.deepEqual(factRates({ claims: 240, wrong: 0, unconfirmed: 0 }), ["100.0", "0.0", "0.0"]);
  const thirds = factRates({ claims: 3, wrong: 1, unconfirmed: 1 });
  assert.equal(Math.round(thirds.reduce((a, b) => a + Number(b), 0) * 10), 1000);
});

test("W52 부터 싣지 않은 상위 사안에 영어 이름이 없으면 찾아낸다", () => {
  const miss = (en) => ({ world: [...world, { topic: "큰 일", score: 99, papers: 99, out: "단발", ...en }] });
  assert.deepEqual(namesMissing(qualityWeeks([run("2026-W51", miss()), run("2026-W52", miss())])), ['2026-W52: world "큰 일"']);
  assert.deepEqual(namesMissing(qualityWeeks([run("2026-W52", miss({ en: "Big story" }))])), []);
});

// 다시 대조한 결과가 데이터와 문서 두 곳에 있다. 다시 대조해 숫자를 바꾸며 문서를 빠뜨렸다(2026-12-25).
test("문서에 적은 재대조 결과가 품질 데이터와 같다", () => {
  const read = (f) => readFileSync(join(import.meta.dirname, "..", f), "utf8");
  const facts = Object.values(JSON.parse(read("data/quality-backfill.json"))).map((w) => w.facts).filter((f) => f?.items).at(-1);
  const rate = String(Math.round((facts.wrong / facts.claims) * 1000) / 10), comma = (n) => n.toLocaleString("en-US");
  const items = facts.items, from = facts.from.slice(5);
  const to = `W${Number(from.slice(1)) + items / 15 - 1}`;
  const want = `${from}\\~${to} 의 ${items}건을 출처와 다시 대조하니 사실 약 ${comma(facts.claims)}개 가운데 ${comma(facts.wrong)}개(${rate}%)가`;
  for (const f of ["docs/QNA.md", "docs/DECISIONS.md"]) {
    const said = read(f).match(/W\d+\\~W\d+ ?의 [\d,]+건을 출처와 다시 대조하니 .*?%\)가/)?.[0];
    assert.equal(said?.replace(/(W\d+)의/, "$1 의"), want, `${f} 의 숫자를 고친다. 문장을 바꿨으면 이 검사도 고친다`);
  }
  assert.equal(read("docs/QNA.md").match(/위의 ([\d.]+)%/)?.[1], rate);
});
