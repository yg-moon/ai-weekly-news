// exp11 의 점수를 data/ 에서 다시 계산한다: node experiments/exp11-importance-ranking/score.mjs
import fs from "node:fs";

const read = f => JSON.parse(fs.readFileSync(new URL(`data/${f}.json`, import.meta.url)));
const candidates = read("candidates"), ballots = read("ballots"), yearend = read("yearend");
const FIELDS = ["국내", "해외", "AI"], QUARTERS = ["2026-Q2", "2026-Q3", "2026-Q4"];
const BLIND = ["심사1", "심사2", "심사3"], SEEN = "심사(보도량 봄)";
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const show = (name, rows) => console.log(name.padEnd(24), String(Math.round(100 * mean(rows))).padStart(3), " ", FIELDS.map((f, i) => `${f} ${Math.round(100 * rows[i])}`).join(" · "));

// 주간호: 보도량을 보지 않은 심사 셋이 고른 다섯과 겹친 비율
const weeks = [...new Set(Object.keys(ballots).filter(k => k.includes("-W")).map(k => k.split(" ")[0]))];
const overlap = (key, five) => mean(BLIND.map(j => ballots[key][j].slice(0, 5).filter(t => five.includes(t)).length / 5));
const published = key => candidates[key].filter(t => t.rank).sort((a, b) => a.rank - b.rank).map(t => t.topic);
console.log("주간호: 겹친 비율(%)");
show("발행한 다섯", FIELDS.map(f => mean(weeks.map(w => overlap(`${w} ${f}`, published(`${w} ${f}`))))));
show("보도량 상위 다섯", FIELDS.map(f => mean(weeks.map(w => overlap(`${w} ${f}`, [...candidates[`${w} ${f}`]].sort((a, b) => b.share - a.share).slice(0, 5).map(t => t.topic))))));
show("새 방식(심사 하나)", FIELDS.map(f => mean(weeks.map(w => overlap(`${w} ${f}`, ballots[`${w} ${f}`][SEEN].slice(0, 5))))));

// 분기호·연간호: 연말 결산에 실린 횟수를 무게로, 앞 순위일수록 크게 쳐서 가장 좋은 순서를 1로 놓은 값(nDCG@5)
const dcg = a => a.slice(0, 5).reduce((s, x, i) => s + x / Math.log2(i + 2), 0);
const score = (key, order) => {
  const [id, field] = key.split(" "), count = {};
  for (const l of yearend[field]) for (const [e, t] of l.topics) if (e === id) count[t] = (count[t] || 0) + 1;
  return dcg(order.map(t => count[t] || 0)) / dcg(Object.values(count).sort((a, b) => b - a));
};
// 인과 없이 되풀이된 날씨는 싣지 않는다는 규칙(DECISIONS 분기호)을 새 방식에도 적용한다
const noHeat = l => l.filter(t => !/폭염|최고기온/.test(t));
const byField = make => FIELDS.map(f => mean(QUARTERS.map(q => score(`${q} ${f}`, make(`${q} ${f}`)))));
const sorted = (key, by) => [...candidates[key]].sort((a, b) => by(b) - by(a)).map(t => t.topic);
console.log("\n분기호: 연말 결산과 맞는 정도(100점 만점)");
show("발행한 순위", byField(published));
show("보도량 합", byField(k => sorted(k, t => t.share)));
show("새 방식(심사 하나)", byField(k => noHeat(ballots[k][SEEN])));
for (const q of QUARTERS) for (const f of FIELDS) { const k = `${q} ${f}`; console.log(`  ${k}: ${Math.round(100 * score(k, published(k)))} → ${Math.round(100 * score(k, noHeat(ballots[k][SEEN])))}`); }

// 연간호: 심사 순서(1번 10점…10번 1점)의 평균에, 사안을 다른 기준으로 매긴 순서(1번 10점…)를 더한다
const part = (f, [e, t]) => candidates[`${e} ${f}`].find(c => c.topic === t);
const newRank = (k, t) => ballots[k][SEEN].indexOf(t) + 1;
const fold = (f, t, rankOf) => { const best = {}; for (const [e, n] of t.parts) { const r = rankOf(`${e} ${f}`, n); if (r >= 1 && r <= 5) best[e] = Math.max(best[e] || 0, 6 - r); } return Object.values(best).reduce((s, x) => s + x, 0); };
const points = (f, t) => t.parts.reduce((s, p) => s + part(f, p).points, 0);
const share = (f, t) => t.parts.reduce((s, p) => s + part(f, p).share, 0);
const pubRank = (k, n) => candidates[k].find(c => c.topic === n).rank;
const judged = (k, js, t) => mean(js.map(j => { const i = ballots[k][j].indexOf(t); return i < 0 ? 0 : 10 - i; }));
const year = (f, js, second) => {
  const k = `2026 ${f}`, rows = candidates[k].map(t => ({ t: t.topic, j: js.length ? judged(k, js, t.topic) : 0, q: second ? second(f, t) : 0 }));
  for (const r of rows) r.o = second ? Math.max(0, 11 - (rows.filter(x => x.q > r.q).length + (rows.filter(x => x.q === r.q).length + 1) / 2)) : 0;
  return rows.sort((a, b) => (b.j + b.o) - (a.j + a.o) || b.j - a.j || b.q - a.q).map(r => r.t);
};
const row = (name, js, second) => show(name, FIELDS.map(f => score(`2026 ${f}`, year(f, js, second))));
console.log("\n연간호: 연말 결산과 맞는 정도(100점 만점)");
row("옛 방식(분기호 순위 합)", [], (f, t) => fold(f, t, pubRank) + share(f, t) / 1e4);
row("보도량 합", [], share);
row("심사 셋만", BLIND, null);
row("심사 셋 + 옛 분기 순위", BLIND, (f, t) => fold(f, t, pubRank));
row("심사 셋 + 새 분기 순위", BLIND, (f, t) => fold(f, t, newRank));
row("새 방식(심사 셋 + 주간 점수)", BLIND, points);
for (const j of [...BLIND, SEEN]) row(`  ${j} 하나 + 주간 점수`, [j], points);
