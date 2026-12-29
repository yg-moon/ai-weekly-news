// 심사표를 만들고 답을 순위로 바꾸는 규칙(judge.mjs)을 본다. 여기가 틀리면 실리는 다섯이 달라진다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyBallots, itemAt, clashes, missingItems, mustHave, pick, pickYear, rankScore, readBallot, sheetText, sheetTopics, toWeekRefs, unpublished } from "./judge.mjs";

const t = (topic, judge, more = {}) => ({ topic, judge, ...more });
const names = (list) => list.map((x) => x.topic).join("");

test("심사 순서의 앞 다섯을 고르고, 꼭 실을 사안은 맨 뒤와 바꾼다", () => {
  const list = [t("F", 6), t("A", 1), t("B", 2, { out: "중복" }), t("C", 3), t("D", 4), t("E", 5), t("G", 7), t("H", undefined, { out: "예고" })];
  assert.equal(names(pick(list)), "ACDEF");
  assert.equal(names(pick(list, [list[6]])), "ACDEG");
  assert.equal(names(pick(list, [list[6], list[0]])), "ACDFG");
  assert.equal(names(pick(list, [list[1]])), "ACDEF");
});

test("꼭 실을 사안: 국내 클릭 1위, 해외 보도량 1·2위", () => {
  const kor = [t("A", 1, { click: [3, 9] }), t("B", 2, { click: [7, 2] }), t("C", 3, { click: [7, 2] })];
  assert.equal(names(mustHave("korea", kor)), "BC");
  // 1위를 허용된 이유로 뺐으면 2위가 그 자리를 잇지 않는다. 클릭이 없던 주에는 없다.
  assert.equal(names(mustHave("korea", [{ ...kor[1], out: "연예·생활" }, kor[0]])), "");
  assert.equal(names(mustHave("korea", [t("A", 1, { click: [0, 0] })])), "");
  const world = [t("A", 1, { score: 10, papers: 5 }), t("B", 3, { score: 40, papers: 5 }), t("C", 2, { score: 40, papers: 5 }), t("D", 4, { score: 90, papers: 9, out: "중복" })];
  assert.equal(names(mustHave("world", world)), "CB");
  assert.equal(names(mustHave("world", world.slice(0, 1).concat(world[3], t("E", 5, { score: 40, papers: 6 })))), "EA");
  assert.deepEqual(mustHave("ai", world), []);
});

const docs = {
  "2026-W40": "## 국내\n\n### 1. 첫째 일\n\n### 2. 둘째 일\n\n## 해외\n\n### 1. 셋째 일\n",
  "2026-W41": "## 국내\n\n### 1. 넷째 일\n\n## 해외\n\n### 1. 다섯째 일\n",
  "2026-Q4": "## 국내\n\n### 1. 분기의 일\n\n- **근거**: [2026-Q3 국내 1](../../quarter/2026-Q3/#korea-1) / [W40 국내 2](../../week/2026-W40/#korea-2) / [W41 국내 1](../../week/2026-W41/#korea-1)\n",
};

test("근거를 주간호 항목까지 풀고, 주간호에 실린 적 없는 후보와 표에서 빠진 항목을 찾는다", () => {
  assert.match(itemAt("2026-W40#world-1", docs), /셋째 일/);
  assert.deepEqual(toWeekRefs(["2026-Q4#korea-1", "2026-W41#korea-1"], docs), ["2026-W40#korea-2", "2026-W41#korea-1"]);
  assert.equal(rankScore(["2026-W40#korea-1", "2026-W40#world-2", "2026-W41#ai-5"]), 6);
  const table = (...refs) => ({ korea: [{ topic: "가", refs }], world: [], ai: [] });
  assert.deepEqual(unpublished(table("2026-Q4#korea-1"), docs), []);
  assert.deepEqual(unpublished(table("2026-W40#korea-3"), docs), ['korea "가" 의 근거 2026-W40#korea-3 가 없는 항목이다']);
  assert.match(unpublished(table("2026-W52"), docs).join(), /없는 항목/);
  assert.deepEqual(unpublished(table(), docs), ['korea "가" 는 주간호에 실린 적이 없다']);
  const weeks = ["2026-W40", "2026-W41"].map((id) => ({ id, body: docs[id] }));
  assert.deepEqual(missingItems(table("2026-W40#korea-1", "2026-W41#world-1"), weeks, 1), ["2026-W40#world-1", "2026-W41#korea-1"]);
});

test("본문이 빌드에 걸릴 후보를 심사 전에 잡는다", () => {
  const e = (topic, ...refs) => ({ topic, line: "이어졌다", refs });
  const table = (...korea) => ({ korea, world: [], ai: [] });
  assert.deepEqual(clashes(table(e("가", "2026-W40#korea-1", "2026-W41#korea-1"), e("나", "2026-W41#korea-2")), false), []);
  assert.deepEqual(clashes(table({ topic: "가", refs: ["2026-W40#korea-1", "2026-W41#korea-1"] }), false), ['korea "가" 에 여러 주를 잇는 한 문장(line)이 없다']);
  assert.deepEqual(clashes(table(e("가", "2026-W40#korea-1", "2026-W40#korea-2")), false), ['korea "가" 의 근거에 같은 주가 두 번 있다']);
  assert.deepEqual(clashes(table(e("가", "2026-W40#korea-1"), e("나", "2026-W40#korea-1")), false), ['2026-W40#korea-1 를 korea "가" 와 korea "나" 이 함께 쓴다']);
  // 연간호는 분기호 항목만 본다. 뒷이야기로 거는 주간호 항목은 겹쳐도 된다.
  assert.deepEqual(clashes(table(e("가", "2026-Q3#korea-1", "2026-W40#korea-1"), e("나", "2026-Q4#korea-1", "2026-W40#korea-1")), true), []);
  assert.deepEqual(clashes(table(e("가", "2026-Q3#korea-1", "2026-Q3#korea-2")), true), ['korea "가" 의 근거에 같은 분기가 두 번 있다']);
});

test("연간호: 심사 셋의 순서와 한 해 주간호 점수의 순서를 합친다", () => {
  const e = (topic, judge, ...refs) => ({ topic, judge, refs });
  const list = [e("A", [1, 1, 1], "2026-W40#korea-5"), e("B", [2, 2, 3], "2026-W40#korea-1", "2026-W41#korea-1"), e("C", [3, 3, 2], "2026-W40#korea-3")];
  // B 는 심사 평균 2.3위에 점수 1위, A 는 심사 1위에 점수 3위다.
  assert.equal(names(pickYear(list, (x) => x.refs)), "BAC");
  // 점수가 같으면 평균 자리로 보므로 심사 순서가 가른다.
  assert.equal(names(pickYear(list.map((x) => ({ ...x, refs: ["2026-W40#korea-1"] })), (x) => x.refs)), "ABC");
});

const table = () => ({
  korea: ["가", "나", "다", "라", "마", "바"].map((topic, i) => ({ topic, days: 6 - i, outlets: 6 - i, click: [i, i] })),
  world: ["가", "나", "다", "라", "마", "바"].map((topic, i) => ({ topic, score: 10 * (i + 1), papers: 1 })),
  ai: ["가", "나", "다", "라", "마", "바"].map((topic, i) => ({ topic, articles: 1, outlets: 1, days: 1, ...(i ? {} : { out: "예고" }) })),
});
const sheet = (x, seed = "s") => sheetText({ id: "2026-W53", period: "한 주", file: "/tmp/b.json", table: x, seed, line: (f, e) => `**${e.topic}** 제목` });

test("심사표: 게이트로 뺀 사안은 없고, 늘 같은 순서로 섞이고, 번호로 이름을 되찾는다", () => {
  const topics = sheetTopics(sheet(table()));
  assert.equal(topics.ai.length, 5);
  assert.ok(!topics.ai.includes("가"));
  assert.deepEqual([...topics.korea].sort(), ["가", "나", "다", "라", "마", "바"].sort());
  assert.equal(sheet(table()), sheet(table()));
  assert.notEqual(sheet(table()), sheet(table(), "다른 심사"));
});

test("답을 읽어 순위를 매긴다. 다시 돌려도 같고, 게이트를 더하면 다음 사안이 올라온다", () => {
  const topics = sheetTopics(sheet(table()));
  // 이름의 가나다순으로 심사한 답이다.
  const ballot = Object.fromEntries(Object.entries(topics).map(([f, l]) => [f, [...l].sort().map((x) => ({ n: l.indexOf(x) + 1, why: `${x} 이유` }))]));
  const { votes, problems } = readBallot(ballot, topics);
  assert.deepEqual(problems, []);
  const once = applyBallots(table(), [votes], { week: true });
  assert.deepEqual(once.problems, []);
  const top = (r, f) => names(r.table[f].filter((e) => e.rank));
  // 국내 클릭 1위와 해외 보도량 1·2위는 심사 순서가 낮아도 싣고, 그 이유를 적는다.
  assert.equal(top(once, "korea"), "가나다라바");
  assert.deepEqual(once.table.korea[4], { topic: "바", days: 1, outlets: 1, click: [5, 5], judge: 6, why: "바 이유", rank: 5, over: "클릭 1위라 싣는다" });
  assert.equal(top(once, "world"), "가나다마바");
  assert.equal(once.table.korea[5].out, "순위 밖");
  assert.equal(top(once, "ai"), "나다라마바");
  assert.deepEqual(applyBallots(once.table, [votes], { week: true }), once);
  once.table.korea[1].out = "원문 확인 불가";
  assert.equal(top(applyBallots(once.table, [votes], { week: true }), "korea"), "가다라마바");
  // 클릭 1위는 예고라는 이유로 뺄 수 없다.
  const gone = applyBallots(once.table, [votes], { week: true }).table;
  gone.korea.find((e) => e.topic === "바").out = "예고";
  assert.match(applyBallots(gone, [votes], { week: true }).problems.join(), /클릭 1위라 "예고" 로 뺄 수 없다/);
  // 심사한 뒤에 더한 후보는 다시 심사해야 한다.
  const more = table();
  more.ai.push({ topic: "사", articles: 9, outlets: 1, days: 1 });
  assert.match(applyBallots(more, [votes], { week: true }).problems.join(), /ai "사" 가 심사표에 없다/);
});

test("답에 번호가 빠지거나 겹치거나 이유가 없으면 알린다", () => {
  const topics = { korea: ["가", "나"], world: [], ai: [] };
  const bad = (korea) => readBallot({ korea, world: [], ai: [] }, topics).problems.join();
  assert.equal(bad([{ n: 2, why: "ㄱ" }, { n: 1, why: "ㄴ" }]), "");
  assert.match(bad([{ n: 2, why: "ㄱ" }, { n: 2, why: "ㄴ" }]), /번호가 한 번씩 있지 않다\(1, 2\)/);
  assert.match(bad([{ n: 1, why: "ㄱ" }, { n: 2, why: "ㄴ" }, { n: 3, why: "ㄷ" }]), /없는 번호/);
  assert.match(bad([{ n: 1, why: "" }, { n: 2, why: "ㄴ" }]), /이유가 없다\(1\)/);
});
