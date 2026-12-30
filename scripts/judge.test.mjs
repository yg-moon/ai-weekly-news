// 심사표를 만들고 답을 순위로 바꾸는 규칙(judge.mjs)을 본다. 여기가 틀리면 실리는 다섯이 달라진다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { bySize } from "./quality.mjs";
import { ASK, MIX, applyBallots, blend, byCover, clashes, coverOf, itemAt, longLine, missingItems, mustHave, pick, readBallot, sheetText, sheetTopics, toWeekRefs, unpublished, weekCounts, weekLine } from "./judge.mjs";

const t = (topic, judge, more = {}) => ({ topic, judge, ...more });
const names = (list) => list.map((x) => x.topic).join("");

test("심사와 보도량의 순서를 정한 비율로 합치고, 보도량이 적은 사안은 뺀다", () => {
  const e = (topic, judge, cover, more) => t(topic, judge, { cover, ...more });
  const list = [e("A", 1, 1), e("B", 2, 9), e("C", 3, 8), e("D", 4, 7), e("E", 5, 6), e("F", 6, 5)];
  const order = (weight, within, l = list) => names(blend(l, { weight, within }, byCover));
  // A 는 심사 1위에 보도량 꼴찌다. 심사만 보면 첫째, 보도량만 보면 끝, 보도량 5위 안만 실으면 빠진다.
  assert.equal(order(1, 6), "ABCDEF");
  assert.equal(order(0, 6), "BCDEFA");
  assert.equal(order(0.5, 6), "BCADEF");
  assert.equal(order(1, 5), "BCDEF");
  // 보도량이 모두 같으면 심사가 가르고, 아무도 빠지지 않는다.
  assert.equal(order(0.5, 5, list.map((x) => ({ ...x, cover: 3 }))), "ABCDEF");
  // 게이트로 뺀 사안과 심사하지 않은 사안은 자리를 차지하지 않는다. B 를 빼면 C 가 심사 2위, 보도량 1위가 된다.
  assert.equal(order(0.5, 6, list.map((x) => (x.topic === "B" ? { ...x, out: "중복" } : x)).concat(e("H", undefined, 99, { out: "예고" }))), "CDAEF");
  // 심사가 여럿이면 저마다의 점수를 평균한다.
  assert.equal(names(blend([e("A", [1, 1, 3], 1), e("B", [2, 2, 1], 1), e("C", [3, 3, 2], 1)], { weight: 0.7, within: 15 }, byCover)), "ABC");
});

test("분기호와 연간호는 화제성과 중요도를 같은 수로 묻고, 한쪽만 높은 사안은 둘 다 높은 사안에 밀린다", () => {
  for (const k of ["quarter", "year"]) assert.equal(ASK[k].filter((a) => a === "buzz").length * 2, ASK[k].length);
  const list = [t("논란", [1, 9], { cover: 1 }), t("결정", [9, 1], { cover: 1 }), t("둘다", [2, 2], { cover: 1 }), ...[3, 4, 5, 6, 7, 8].map((n) => t(`${n}`, [n, n], { cover: 1 }))];
  assert.equal(names(blend(list, MIX.long, byCover).slice(0, 3)), "둘다34");
});

test("앞 다섯을 고르고, 꼭 실을 사안은 맨 뒤와 바꾼다", () => {
  const order = ["A", "B", "C", "D", "E", "F", "G"].map((x) => t(x)), out = t("Z");
  assert.equal(names(pick(order)), "ABCDE");
  assert.equal(names(pick(order, [order[6]])), "ABCDG");
  assert.equal(names(pick(order, [order[6], order[0]])), "ABCDG");
  assert.equal(names(pick(order, [order[6], order[4]])), "ABCEG");
  // 보도량이 적어 순서에 없는 사안도 꼭 실을 사안이면 맨 뒤에 싣는다.
  assert.equal(names(pick(order, [out])), "ABCDZ");
});

test("꼭 실을 사안: 국내 클릭 1위, 해외 보도량이 큰 사안", () => {
  const must = (field, list, world = 2) => mustHave(field, list, { world }, bySize(field));
  const kor = [t("A", 1, { click: [3, 9] }), t("B", 2, { click: [7, 2] }), t("C", 3, { click: [7, 2] })];
  assert.equal(names(must("korea", kor)), "BC");
  // 1위를 허용된 이유로 뺐으면 2위가 그 자리를 잇지 않는다. 클릭이 없던 주에는 없다.
  assert.equal(names(must("korea", [{ ...kor[1], out: "연예·생활" }, kor[0]])), "");
  assert.equal(names(must("korea", [t("A", 1, { click: [0, 0] })])), "");
  const world = [t("A", 1, { score: 10, papers: 5 }), t("B", 3, { score: 40, papers: 5 }), t("C", 2, { score: 40, papers: 5 }), t("D", 4, { score: 90, papers: 9, out: "중복" })];
  assert.equal(names(must("world", world)), "CB");
  assert.equal(names(must("world", world.slice(0, 1).concat(world[3], t("E", 5, { score: 40, papers: 6 })))), "EA");
  assert.deepEqual(must("ai", world), []);
  // 분기호와 연간호에는 클릭이 없다. 해외는 셋까지이고, 보도량이 같으면 심사 평균이 앞선 쪽이다.
  const long = [t("A", [4, 4, 4], { cover: 9 }), t("B", [3, 3, 3], { cover: 50 }), t("C", [1, 2, 9], { cover: 9 }), t("D", [2, 1, 1], { cover: 30 })];
  assert.equal(names(mustHave("world", long, { world: 3 }, byCover)), "BDA");
  assert.deepEqual(mustHave("korea", long, { world: 3 }, byCover), []);
});

const docs = {
  "2026-W40": "## 국내\n\n### 1. 첫째 일\n\n### 2. 둘째 일\n\n## 해외\n\n### 1. 셋째 일\n",
  "2026-W41": "## 국내\n\n### 1. 넷째 일\n\n## 해외\n\n### 1. 다섯째 일\n",
  "2026-Q4": "## 국내\n\n### 1. 분기의 일\n\n- **근거**: [2026-Q3 국내 1](../../quarter/2026-Q3/#korea-1) / [W40 국내 2](../../week/2026-W40/#korea-2) / [W41 국내 1](../../week/2026-W41/#korea-1)\n",
};

test("근거를 주간호 항목까지 풀고, 주간호에 실린 적 없는 후보와 표에서 빠진 항목을 찾는다", () => {
  assert.match(itemAt("2026-W40#world-1", docs), /셋째 일/);
  assert.deepEqual(toWeekRefs(["2026-Q4#korea-1", "2026-W41#korea-1"], docs), ["2026-W40#korea-2", "2026-W41#korea-1"]);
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

test("분기호와 연간호의 보도량: 실린 주마다 그 주 보도의 몫을 더하고, 다시 센 주는 그 값을 쓴다", () => {
  const run = (week, korea) => ({ week, selection: { korea } });
  const k = (rank, outlets) => ({ topic: `${rank}`, rank, days: 1, outlets });
  const runs = [run("2026-W40", [k(1, 6), k(2, 4)]), run("2026-W41", [k(1, 1), k(2, 3)]), { week: "2026-Q3" }];
  assert.equal(coverOf(["2026-W40#korea-2", "2026-W41#korea-1"], docs, weekCounts(runs)), 65);
  // 분기호 근거는 주간호로 풀고, 한 주에 두 번 실렸으면 큰 쪽만 센다.
  assert.equal(coverOf(["2026-Q4#korea-1", "2026-W40#korea-1"], docs, weekCounts(runs)), 60 + 25);
  assert.equal(coverOf(["2026-W40#korea-2", "2026-W41#korea-1"], docs, weekCounts(runs, { "2026-W41": { korea: [k(1, 9), k(2, 1)] } })), 40 + 90);
  assert.equal(coverOf(["2026-W40#world-1"], docs, weekCounts(runs)), 0);
});

test("후보 한 줄에 보도량을 적지 않는다. 분기호는 가장 앞에 실렸던 항목의 제목을 붙인다", () => {
  assert.equal(weekLine({ topic: "가", titles: ["제목 하나", "제목 둘"], outlets: 9, days: 5, click: [3, 4] }), "**가** — 제목 하나 / 제목 둘");
  assert.equal(longLine({ topic: "나", line: "이어졌다", refs: ["2026-W41#korea-1", "2026-W40#korea-2"], cover: 70 }, docs), "**나** — 이어졌다 — 9월 28일 주: 둘째 일 / 10월 5일 주: 넷째 일");
});

const table = () => ({
  korea: ["가", "나", "다", "라", "마", "바"].map((topic, i) => ({ topic, days: 6 - i, outlets: 6 - i, click: [i, i] })),
  world: ["가", "나", "다", "라", "마", "바"].map((topic, i) => ({ topic, score: 10 * (i + 1), papers: 1 })),
  ai: ["가", "나", "다", "라", "마", "바"].map((topic, i) => ({ topic, articles: 1, outlets: 1, days: 1, ...(i ? {} : { out: "예고" }) })),
});
const sheet = (x, seed = "s", ask = "buzz") => sheetText({ id: "2026-W53", period: "한 주", file: "/tmp/b.json", table: x, seed, line: weekLine, ask });

test("심사표: 게이트로 뺀 사안은 없고, 늘 같은 순서로 섞이고, 번호로 이름을 되찾는다", () => {
  const topics = sheetTopics(sheet(table()));
  assert.equal(topics.ai.length, 5);
  assert.ok(!topics.ai.includes("가"));
  assert.deepEqual([...topics.korea].sort(), ["가", "나", "다", "라", "마", "바"].sort());
  assert.equal(sheet(table()), sheet(table()));
  assert.notEqual(sheet(table()), sheet(table(), "다른 심사"));
  // 질문만 다르고 후보와 답하는 법은 같다.
  const [buzz, impact] = ["buzz", "impact"].map((ask) => sheet(table(), "s", ask));
  assert.match(buzz, /질문: 시간이 지나 한 주를/);
  assert.match(impact, /질문: 한 주가 끝난 시점에.*\n\n1\. 되돌리기 어려운가/);
  assert.equal(buzz.split("## 답하는 법")[1].replace("가장 먼저 떠올릴", "가장 중요한"), impact.split("## 답하는 법")[1]);
});

test("답을 읽어 순위를 매긴다. 다시 돌려도 같고, 게이트를 더하면 다음 사안이 올라온다", () => {
  const topics = sheetTopics(sheet(table()));
  // 이름의 가나다순으로 심사한 답이다.
  const ballot = Object.fromEntries(Object.entries(topics).map(([f, l]) => [f, [...l].sort().map((x) => ({ n: l.indexOf(x) + 1, why: `${x} 이유` }))]));
  const { votes, problems } = readBallot(ballot, topics);
  assert.deepEqual(problems, []);
  const mix = { weight: 0.5, within: 5, world: 2 };
  const once = applyBallots(table(), [votes], { mix });
  assert.deepEqual(once.problems, []);
  const top = (r, f) => names(r.table[f].filter((e) => e.rank));
  // 국내 클릭 1위는 순서가 낮아도 싣고, 그 이유를 적는다. 해외 "가" 는 심사 1위여도 보도량이 가장 적어 못 싣는다.
  assert.equal(top(once, "korea"), "가나다라바");
  assert.deepEqual(once.table.korea[4], { topic: "바", days: 1, outlets: 1, click: [5, 5], judge: 6, why: "바 이유", rank: 5, over: "클릭 1위라 싣는다" });
  assert.equal(top(once, "world"), "나다라마바");
  assert.equal(once.table.korea[5].out, "순위 밖");
  assert.equal(once.table.world[5].out, "보도량 적음");
  assert.equal(top(once, "ai"), "나다라마바");
  assert.deepEqual(applyBallots(once.table, [votes], { mix }), once);
  once.table.korea[1].out = "원문 확인 불가";
  assert.equal(top(applyBallots(once.table, [votes], { mix }), "korea"), "가다라마바");
  // 클릭 1위는 예고라는 이유로 뺄 수 없다.
  const gone = applyBallots(once.table, [votes], { mix }).table;
  gone.korea.find((e) => e.topic === "바").out = "예고";
  assert.match(applyBallots(gone, [votes], { mix }).problems.join(), /클릭 1위라 "예고" 로 뺄 수 없다/);
  // 분기호와 연간호는 사안마다 보도량(cover)을 적는다. 해외는 보도량 셋째까지 순서와 관계없이 싣는다.
  const longs = { ...table(), korea: table().korea.map(({ click, ...e }) => e) };
  const long = applyBallots(longs, [votes, votes, votes], { mix: { weight: 1, within: 6, world: 3 }, cover: (e) => e.topic.charCodeAt(0) }).table;
  assert.equal(names(long.world.filter((e) => e.rank)), "가나라마바");
  assert.equal(long.world[4].over, "해외 보도량 3위 안이라 싣는다");
  assert.equal(names(long.korea.filter((e) => e.rank)), "가나다라마");
  assert.deepEqual([long.korea[0].judge, long.korea[0].cover], [[1, 1, 1], "가".charCodeAt(0)]);
  // 심사한 뒤에 더한 후보는 다시 심사해야 한다.
  const more = table();
  more.ai.push({ topic: "사", articles: 9, outlets: 1, days: 1 });
  assert.match(applyBallots(more, [votes], { mix }).problems.join(), /ai "사" 가 심사표에 없다/);
});

test("답에 번호가 빠지거나 겹치거나 이유가 없으면 알린다", () => {
  const topics = { korea: ["가", "나"], world: [], ai: [] };
  const bad = (korea) => readBallot({ korea, world: [], ai: [] }, topics).problems.join();
  assert.equal(bad([{ n: 2, why: "ㄱ" }, { n: 1, why: "ㄴ" }]), "");
  assert.match(bad([{ n: 2, why: "ㄱ" }, { n: 2, why: "ㄴ" }]), /번호가 한 번씩 있지 않다\(1, 2\)/);
  assert.match(bad([{ n: 1, why: "ㄱ" }, { n: 2, why: "ㄴ" }, { n: 3, why: "ㄷ" }]), /없는 번호/);
  assert.match(bad([{ n: 1, why: "" }, { n: 2, why: "ㄴ" }]), /이유가 없다\(1\)/);
});
