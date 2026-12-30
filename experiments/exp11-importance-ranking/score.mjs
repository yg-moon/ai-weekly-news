// exp11 의 표를 data/ 에서 다시 계산한다.
//   node experiments/exp11-importance-ranking/score.mjs            # 점수
//   node experiments/exp11-importance-ranking/score.mjs --changes  # 고른 방법으로 다시 매기면 들어오고 빠지는 사안
import fs from "node:fs";

const read = (f) => JSON.parse(fs.readFileSync(new URL(`data/${f}.json`, import.meta.url)));
const C = read("candidates"), B = read("ballots"), Y = read("yearend");
const FIELDS = ["국내", "해외", "AI"];
const IDS = [...new Set(Object.keys(C).map((k) => k.split(" ")[0]))];
const WEEKS = IDS.filter((i) => i.includes("-W")), QUARTERS = IDS.filter((i) => i.includes("-Q"));
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
// 보도량이 더 큰 후보의 수. 같은 사안끼리는 place 가 평균 자리라 이것으로 선을 가른다.
for (const list of Object.values(C)) for (const t of list) t.above = list.filter((x) => x.place < t.place).length;

// ---------- 점수: 결산에 여러 번 실린 사안일수록, 앞자리일수록 크게 쳐서 가장 좋은 순서를 100 으로 (nDCG@5) ----------

const dcg = (a) => a.slice(0, 5).reduce((s, x, i) => s + x / Math.log2(i + 2), 0);
const best = (key) => {
  const [id, field] = key.split(" ");
  if (id.includes("-W")) return dcg(C[key].map((t) => t.listed).sort((a, b) => b - a));
  const n = {};
  for (const l of Y[field]) for (const [e, t] of l.topics) if (e === id) n[t] = (n[t] ?? 0) + 1;
  return dcg(Object.values(n).sort((a, b) => b - a));
};
const scores = (ids, order) => FIELDS.map((f) => {
  const keys = ids.map((i) => `${i} ${f}`).filter((k) => best(k) > 0);
  return 100 * mean(keys.map((k) => dcg(order(k).map((t) => t.listed)) / best(k)));
});
// 실은 사안 가운데 조건에 맞는 것의 비율
const share = (ids, order, test) => {
  const all = ids.flatMap((i) => FIELDS.flatMap((f) => order(`${i} ${f}`).slice(0, 5)));
  return (100 * all.filter(test).length) / all.length;
};
// 두 방법이 고른 다섯이 겹치는 비율
const overlap = (ids, a, b) => 100 * mean(ids.flatMap((i) => FIELDS.map((f) => {
  const [x, y] = [a, b].map((o) => o(`${i} ${f}`).slice(0, 5).map((t) => t.topic));
  return x.filter((t) => y.includes(t)).length / 5;
})));
const pairs = (list) => list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b]));

// ---------- 순서를 정하는 방법 ----------

const published = (k) => C[k].filter((t) => t.rank).sort((a, b) => a.rank - b.rank);
const covered = (k) => [...C[k]].sort((a, b) => a.place - b.place);
// 심사(judges)의 순서와 보도량 순서를 weight : 1-weight 로 합치고, 보도량 within 위 밖은 뺀다. 해외 보도량 world 위까지는
// 다섯 안에 없으면 맨 뒤의 다른 사안과 바꾼다. scripts/judge.mjs 의 blend, pick 과 같다.
const blend = (judges, weight, within = 99, world = 0) => (k) => {
  const points = (n) => Math.max(0, 11 - n);
  const spots = (t) => judges.map((j) => { const i = B[k][j].indexOf(t.topic); return i < 0 ? 99 : i + 1; });
  const order = C[k]
    .map((t) => ({ ...t, judged: mean(spots(t).map(points)), spot: mean(spots(t)) }))
    .map((t) => ({ ...t, total: Math.round(1e6 * (weight * t.judged + (1 - weight) * points(t.place))) }))
    .filter((t) => t.above < within)
    .sort((a, b) => b.total - a.total || b.judged - a.judged || a.spot - b.spot);
  const must = k.endsWith("해외") ? order.filter((t) => t.above < world) : [];
  const five = order.slice(0, 5);
  for (const m of must.filter((t) => !five.includes(t))) five.splice(five.findLastIndex((t) => !must.includes(t)), 1, m);
  return order.filter((t) => five.includes(t)).concat(order.filter((t) => !five.includes(t)));
};

const NEW = ["보임1", "보임2", "숨김1", "숨김2"], HIDDEN = ["숨김1", "숨김2"], SEEN = ["보임1", "보임2"];
const OLD = ["옛 질문 숨김1", "옛 질문 숨김2", "옛 질문 숨김3"];
// 분기호는 두 질문을 하나씩, 연간호는 둘씩 섞는다. scripts/judge.mjs 의 ASK 와 같다.
const twos = (list) => list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b]));
const even = (year) => (year ? twos(NEW).flatMap((a) => twos(OLD).map((b) => [...a, ...b])) : NEW.flatMap((a) => OLD.map((b) => [a, b])));
const HALF = [...NEW, ...NEW, ...NEW, ...OLD, ...OLD, ...OLD, ...OLD];
const size = (year) => (year ? 3 : 1);
// 심사를 하나씩(연간호는 셋씩) 바꿔 가며 잰 값들
const groups = (list, n) => (n === 1 ? list.map((j) => [j]) : list.flatMap((_, i) => (list.length > n ? [list.filter((_, k) => k !== i)] : i ? [] : [list])));

function report(name, ids, picked) {
  const year = ids[0].length === 4, long = !ids[0].includes("-W");
  const row = (label, list) => {
    const got = list.map((o) => scores(ids, o)), all = got.map(mean);
    const range = all.length > 1 ? ` (${Math.round(Math.min(...all))}~${Math.round(Math.max(...all))})` : "";
    const avg = (test) => Math.round(mean(list.map((o) => share(ids, o, test))));
    const same = list.length > 1 ? ` · 심사끼리 겹침 ${Math.round(mean(pairs(list).map(([a, b]) => overlap(ids, a, b))))}%` : "";
    console.log(`  ${label}\n    ${Math.round(mean(all))}${range}  ${FIELDS.map((f, i) => `${f} ${Math.round(mean(got.map((g) => g[i])))}`).join(" · ")}   결산에 없음 ${avg((t) => !t.listed)}% · 보도량 ${picked.within}위 밖 ${avg((t) => t.above >= picked.within)}% · 발행과 겹침 ${Math.round(mean(list.map((o) => overlap(ids, o, published))))}%${same}`);
  };
  const by = (judges, weight, within, world) => groups(judges, size(year)).map((js) => blend(js, weight, within, world));
  console.log(`\n${name}`);
  row(year ? "옛 방식(분기호 순위의 합)" : "발행한 순위", [published]);
  row("보도량만", [covered]);
  row("심사만, 옛 질문(되돌리기 어려운가)", by(OLD, 1));
  row("심사만, 새 질문(떠올릴 일인가)", by(NEW, 1));
  row(`합침 ${picked.weight}, 보도량 ${picked.within}위 안`, by(NEW, picked.weight, picked.within));
  row(`그리고 해외 보도량 ${picked.world}위까지는 반드시${long ? "" : " (고름)"}`, by(NEW, picked.weight, picked.within, picked.world));
  if (long) {
    const half = even(year).map((js) => blend(js, picked.weight, picked.within, picked.world));
    row("그리고 두 질문을 반씩 (고름)", half);
    if (!year) console.log(`    ${ids.map((i) => `${i.slice(5)} ${Math.round(mean(half.map((o) => mean(scores([i], o)))))}`).join(", ")}`);
  }
  if (!year) {
    row("합침 가운데 보도량을 숨긴 심사", by(HIDDEN, picked.weight, picked.within));
    row("합침 가운데 보도량을 보인 심사", by(SEEN, picked.weight, picked.within));
  }
  console.log("  비율(심사의 몫)과 선을 바꾸면");
  const withins = [picked.within - 3, picked.within, picked.within + 4, 99];
  console.log(`    ${"".padEnd(6)}${withins.map((n) => (n === 99 ? "선 없음" : `${n}위`).padEnd(8)).join("")}`);
  for (const w of [0.3, 0.5, 0.6, 0.7, 0.8, 1]) console.log(`    ${String(w).padEnd(6)}${withins.map((n) => String(Math.round(mean(by(NEW, w, n).map((o) => mean(scores(ids, o)))))).padEnd(10)).join("")}`);
  console.log("  반드시 싣는 해외 보도량을 바꾸면");
  for (const n of [0, 1, 2, 3, 4]) {
    const list = by(NEW, picked.weight, picked.within, n), avg = (some) => Math.round(mean(list.map((o) => mean(scores(some, o)))));
    console.log(`    ${n ? `${n}위까지` : "없음"}`.padEnd(10) + avg(ids) + (ids.length > 1 && ids.length < 5 ? `  (${ids.map((i) => `${i.slice(5)} ${avg([i])}`).join(", ")}, 발행 ${ids.map((i) => Math.round(mean(scores([i], published)))).join("·")})` : ""));
  }
}

const WEEK = { weight: 0.5, within: 8, world: 2 }, LONG = { weight: 0.7, within: 15, world: 3 };
if (!process.argv.includes("--changes")) {
  console.log("연말 결산과 맞는 정도(100점 만점). 괄호는 심사를 바꿔 가며 잰 범위");
  report("주간호 W42~W52", WEEKS, WEEK);
  report("분기호 2026-Q2~Q4", QUARTERS, LONG);
  report("연간호 2026", ["2026"], LONG);
} else {
  for (const id of IDS) for (const f of FIELDS) {
    const k = `${id} ${f}`, { weight, within, world } = id.includes("-W") ? WEEK : LONG;
    const now = blend(id.includes("-W") ? NEW : HALF, weight, within, world)(k).slice(0, 5), was = published(k);
    const names = (l) => l.map((t) => t.topic).join(" / ") || "없음";
    console.log(`${k}\n  순서: ${names(now)}\n  들어옴: ${names(now.filter((t) => !was.some((x) => x.topic === t.topic)))}\n  빠짐: ${names(was.filter((t) => !now.some((x) => x.topic === t.topic)))}`);
  }
}
