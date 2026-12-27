// 빌드의 원고 검사(build-checks.mjs)가 일부러 틀린 원고를 잡는지 본다. 실제 발행물은 빌드가
// 매번 통과시키므로, 여기서는 검사가 살아 있는지(걸려야 할 때 걸리는지)만 본다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkContent, unsafeMarkup, dateProblems, checkSelectedFill, checkThemeContrast, checkStickyHover, incomplete, missingRuns, badSelections, badScreens, badFacts, badRankings, changedTopics, rankScore } from "./build-checks.mjs";

const GROUPS = { 국내: "korea", 해외: "world", AI: "ai" };
const KINDS = { week: { groups: GROUPS }, quarter: { groups: GROUPS }, year: { groups: GROUPS } };
const TEXT = { ko: { groups: GROUPS }, en: { groups: { Korea: "korea", World: "world", AI: "ai" } } };
const placeOf = (d) => {
  const [y, t] = d.id.split("-");
  if (!t) return { year: y, q: null };
  const n = Number(t.slice(1));
  return { year: y, q: t[0] === "Q" ? n : n <= 13 ? 1 : n <= 26 ? 2 : n <= 39 ? 3 : 4 };
};

// 구획마다 항목 하나씩인 원고. 빌드의 sectionCounts 처럼 구획별 항목 수를 센다.
const doc = (kind, id, body, lang = "ko", meta = {}) => {
  const n = {};
  for (const chunk of body.split(/^## /m).slice(1)) n[chunk.split("\n")[0].trim()] = (chunk.match(/^### /gm) ?? []).length;
  return { kind, id, lang, meta, body, n };
};
const weekBody = (title = "국내 사안", what = "일이 있었다.", date = "9월 21일 (월)") => `
## 국내

### 1. ${title}

- **날짜**: ${date}
- **무슨 일**: ${what}
- **왜 중요한가**: 중요하다.
- **출처**: [연합뉴스](https://example.com/a)
`;
// 국내 항목 다섯인 주간호. 분기호·연간호는 분야마다 5건이어야 해서, 검사할 항목 밖의 자리를 채우는 데 쓴다.
const fullWeek = (id) => doc("week", id, `\n## 국내\n${[1, 2, 3, 4, 5].map((i) => `
### ${i}. 국내 사안 ${i}

- **날짜**: 9월 21일 (월)
- **무슨 일**: 일이 있었다.
- **왜 중요한가**: 중요하다.
- **출처**: [연합뉴스](https://example.com/${i})
`).join("")}`);
// 단발 count개를 번호 start부터 만든다. 근거는 id 의 2번부터 건다(1번은 검사할 항목이 쓴다).
const filler = (count, start, id, kind = "week") => Array.from({ length: count }, (_, i) => `
### ${start + i}. 채움 사안 ${i + 1}

- **무슨 일**: 일이 있었다.
- **왜 중요한가**: 중요하다.
- **근거**: [${id}](../../${kind}/2026-${id}/#korea-${i + 2})
`).join("");
const run = ({ ko = {}, en = {}, content } = {}) => {
  const sets = (s) => ({ week: s.week ?? [], quarter: s.quarter ?? [], year: s.year ?? [] });
  return checkContent({ SETS: { ko: sets(ko), en: sets(en) }, TEXT, KINDS, CONTENT: content, placeOf }).errors.join("\n");
};

test("맞는 원고는 통과한다", () => {
  assert.equal(run({ ko: { week: [doc("week", "2026-W39", weekBody())] } }), "");
});

test("긴 제목과 부제를 잡는다", () => {
  assert.match(run({ ko: { week: [doc("week", "2026-W39", weekBody("아주 긴 제목이 스물여섯 자를 훌쩍 넘어가 버리는 경우의 예시"))] } }), /제목이 길거나/);
  assert.match(run({ ko: { week: [doc("week", "2026-W39", weekBody("사안 — 부제"))] } }), /제목이 길거나/);
});

test("원고에 섞인 HTML, 그림, 위험한 링크를 잡는다", () => {
  const week = (what) => run({ ko: { week: [doc("week", "2026-W39", weekBody("국내 사안", what))] } });
  assert.match(week("일이 있었다. <script>fetch('//x')</script>"), /HTML 태그/);
  for (const bad of ["<img src=x onerror=alert(1)>", "![그림](https://example.com/a.png)", "[글](javascript:alert(1))", "[글](javascript&#58;alert(1))", "[글](data:text/html,x)", "<!-- 숨은 글 -->"])
    assert.equal(unsafeMarkup(`일이 있었다. ${bad}`).length > 0, true, bad);
  for (const good of ["3 < 5 이고 7 > 2 다.", "[글](https://example.com/a)", "[W39 국내 1](../../week/2026-W39/#korea-1)", "[피드백](#feedback)", "[통계](../stats/)"])
    assert.deepEqual(unsafeMarkup(good), [], good);
});

test("다른 항목을 번호로 가리키면 잡는다", () => {
  assert.match(run({ ko: { week: [doc("week", "2026-W39", weekBody("국내 사안", "앞의 일(국내 2번)과 이어진다."))] } }), /번호로 가리켰다/);
});

test("AI 기업 이름을 한글로 쓰면 잡는다", () => {
  assert.match(run({ ko: { week: [doc("week", "2026-W39", weekBody("국내 사안", "앤트로픽이 발표했다."))] } }), /이름 표기/);
});

test("앞선 호와 다른 사람 이름 표기를 잡는다", () => {
  assert.match(run({ ko: { week: [doc("week", "2026-W39", weekBody("국내 사안", "번햄 총리가 말했다."))] } }), /사람 이름이 앞선 호와 다르게 적혔다: .*"번햄" → "버넘"/);
  assert.equal(run({ ko: { week: [doc("week", "2026-W39", weekBody("국내 사안", "버넘 총리가 말했다."))] } }), "");
});

test("날짜 칸의 요일과 범위를 본다", () => {
  const week = (date) => run({ ko: { week: [doc("week", "2026-W39", weekBody("국내 사안", "일이 있었다.", date))] } });
  assert.equal(week("9월 21일–26일 (월–토)"), "");
  assert.match(week("9월 21일 (월)~9월 22일 (화)"), /형식이 다르다/);
  assert.match(week("9월 21일 (화)"), /9\/21 은 월요일이다/);
  assert.match(week("9월 22일–21일 (화–월)"), /시작이 끝보다/);
  assert.match(week("9월 21일"), /형식이 다르다/);
});

test("주 경계를 넘는 날짜는 가까운 해로 읽는다", () => {
  assert.deepEqual(dateProblems("12월 31일 (목)", "2027-W01"), []);
  assert.deepEqual(dateProblems("6월 29일–7월 3일 (월–금)", "2026-W27"), []);
  assert.deepEqual(dateProblems("Mar 31–Apr 2 (Tue–Thu)", "2026-W14", "en"), []);
  assert.deepEqual(dateProblems("Sep 21 (Tue)", "2026-W39", "en"), ["9/21 은 Mon이다"]);
});

test("영문판이 원본과 어긋나거나 상대 시점을 쓰면 잡는다", () => {
  const dir = mkdtempSync(join(tmpdir(), "checks-"));
  mkdirSync(join(dir, "week"));
  const koBody = weekBody();
  writeFileSync(join(dir, "week", "2026-W39.md"), koBody);
  const hash = createHash("sha256").update(koBody).digest("hex").slice(0, 12);
  const enBody = (what) => `
## Korea

### 1. A Korean story

- **Date**: Sep 21 (Mon)
- **What happened**: ${what}
- **Why it matters**: It matters.
- **Sources**: [Yonhap](https://example.com/a)
`;
  const ko = { week: [doc("week", "2026-W39", koBody)] };
  const en = (what, source = hash) => ({ week: [doc("week", "2026-W39", enBody(what), "en", { source })] });
  assert.equal(run({ ko, en: en("Something happened."), content: dir }), "");
  assert.match(run({ ko, en: en("He said \"no\"."), content: dir }), /곧은 따옴표/);
  assert.match(run({ ko, en: en("Something happened.", "000000000000"), content: dir }), /원본이 바뀌었다/);
  assert.match(run({ ko: { week: [] }, en: en("Something happened."), content: dir }), /한국어 원본이 없다/);
  assert.match(run({ ko, en: en("Prices fell steeply this week."), content: dir }), /상대 시점/);
  assert.equal(run({ ko, en: en("He said, “We will decide next week.”"), content: dir }), "");
});

test("분기호 항목의 모양을 잡는다", () => {
  const week = (id) => doc("week", id, weekBody());
  const quarter = (what, why) => doc("quarter", "2026-Q3", `
## 국내

### 4. 단발 사안

- **무슨 일**: ${what}
- **왜 중요한가**: ${why}
- **근거**: [W39 국내 1](../../week/2026-W39/#korea-1)
${filler(4, 5, "W38")}`);
  const ko = (q) => ({ week: [week("2026-W39"), fullWeek("2026-W38")], quarter: [q] });
  assert.equal(run({ ko: ko(quarter("일이 있었다.", "중요하다.")) }), "");
  assert.equal(run({ ko: ko(quarter("하나다. 둘이다. 셋이다. 넷이다.", "중요하다.")) }), "");
  assert.match(run({ ko: ko(quarter("하나다. 둘이다. 셋이다. 넷이다. 다섯이다.", "중요하다.")) }), /무슨 일이 5문장/);
  assert.match(run({ ko: ko(quarter("일이 있었다.", "")) }), /왜 중요한가가 없다/);
  assert.match(run({ ko: ko(quarter("일이 있었다.", "하나다. 둘이다. 셋이다.")) }), /왜 중요한가가 3문장/);
});

test("분기호 흐름의 전개는 세 문단, 여덟 문장까지다", () => {
  const quarter = (body) => doc("quarter", "2026-Q3", `
## 국내

### 1. 흐름 사안

- **전개**: ${body}
- **왜 중요한가**: 중요하다.
- **근거**: [W38 국내 1](../../week/2026-W38/#korea-1) / [W39 국내 1](../../week/2026-W39/#korea-1)
${filler(4, 2, "W38")}`);
  const ko = (q) => ({ week: [fullWeek("2026-W38"), doc("week", "2026-W39", weekBody())], quarter: [q] });
  assert.equal(run({ ko: ko(quarter("하나다. 둘이다.\n\n  셋이다. 넷이다. 다섯이다.\n\n  여섯이다. 일곱이다. 여덟이다.")) }), "");
  assert.match(run({ ko: ko(quarter("하나다.\n\n  둘이다.")) }), /전개가 2문단/);
  assert.match(run({ ko: ko(quarter("하나다. 둘이다. 셋이다.\n\n  넷이다. 다섯이다. 여섯이다.\n\n  일곱이다. 여덟이다. 아홉이다.")) }), /전개가 9문장/);
});

test("근거 링크가 없는 항목을 가리키면 잡는다", () => {
  const q = doc("quarter", "2026-Q3", `
## 국내

### 4. 단발 사안

- **무슨 일**: 일이 있었다.
- **왜 중요한가**: 중요하다.
- **근거**: [W39 국내 3](../../week/2026-W39/#korea-3)
`);
  assert.match(run({ ko: { week: [doc("week", "2026-W39", weekBody())], quarter: [q] } }), /근거 링크가 가리키는 항목이 없거나/);
});

test("진행 중 분기호의 기준 주와 흐름 수를 본다", () => {
  const flow = (n, a, b) => `
### ${n}. 흐름 사안

- **전개**: 일이 있었다.

일이 이어졌다.

일이 남았다.
- **왜 중요한가**: 중요하다.
- **근거**: [W${a}](../../week/2026-${a}/#korea-1) / [W${b}](../../week/2026-${b}/#korea-1)
`;
  const single = (n, w) => `
### ${n}. 단발 사안

- **무슨 일**: 일이 있었다.
- **왜 중요한가**: 중요하다.
- **근거**: [${w}](../../week/2026-${w}/#korea-1)
`;
  const weeks = ["W28", "W29", "W30", "W31"].map((w) => doc("week", `2026-${w}`, weekBody())).concat(fullWeek("2026-W27"));
  const q = (through, body) => doc("quarter", "2026-Q3", `\n## 국내\n${body}`, "ko", through ? { through } : {});
  const ok = flow(1, "W27", "W28") + single(2, "W29") + single(3, "W30") + filler(2, 4, "W27");
  // 분야마다 5건을 채우면 통과하고, 모자라면 걸린다.
  assert.match(run({ ko: { week: weeks, quarter: [q("2026-W30", flow(1, "W27", "W28") + single(2, "W29") + single(3, "W30"))] } }), /국내: 3건이다\(5건\)/);
  assert.equal(run({ ko: { week: weeks, quarter: [q("2026-W30", ok)] } }), "");
  assert.match(run({ ko: { week: weeks, quarter: [q("2026-W29", ok)] } }), /근거 링크가 가리키는 항목이 없거나 범위 밖이다: 2026-Q3 → \.\.\/\.\.\/week\/2026-W30/);
  assert.match(run({ ko: { week: weeks, quarter: [q("2026-W40", ok)] } }), /through 2026-W40 가 그 분기의 주차가 아니다/);
  // 분기호는 순위대로 번호를 매겨 단발이 흐름보다 앞에 와도 된다. 단발의 근거가 여러 주면 걸린다.
  assert.equal(run({ ko: { week: weeks, quarter: [q("2026-W30", single(1, "W29") + flow(2, "W27", "W28") + single(3, "W30") + filler(2, 4, "W27"))] } }), "");
  assert.match(run({ ko: { week: weeks, quarter: [q("2026-W30", single(1, "W29").replace(")\n", ") / [W30](../../week/2026-W30/#korea-1)\n") + flow(2, "W27", "W28") + filler(3, 3, "W27"))] } }), /단발인데 근거가 여러 주에 걸친다/);
  // 연간호는 진행 중인 분기호를 근거로 걸 수 없다.
  const year = doc("year", "2026", `\n## 국내\n${single(1, "Q3").replace("../../week/2026-Q3/", "../../quarter/2026-Q3/")}${filler(4, 2, "Q3", "quarter")}`);
  assert.match(run({ ko: { week: weeks, quarter: [q("2026-W30", ok)], year: [year] } }), /2026 → \.\.\/\.\.\/quarter\/2026-Q3/);
  assert.equal(run({ ko: { week: weeks, quarter: [q(null, ok)], year: [year] } }), "");
  // 연간호도 순위대로 번호를 매긴다. 단발의 근거가 여러 분기면 걸린다.
  const wide = year.body.replace("#korea-1)\n", "#korea-1) / [Q2](../../quarter/2026-Q2/#korea-1)\n");
  assert.match(run({ ko: { week: weeks, quarter: [q(null, ok)], year: [{ ...year, body: wide }] } }), /단발인데 근거가 여러 분기에 걸친다/);
  // 분기호에서 전개로 쓴 사안은 한 분기에만 실렸어도 전개로 쓸 수 있다. 분기호에서 무슨 일이던 사안은 안 된다.
  const inYear = (body) => run({ ko: { week: weeks, quarter: [q(null, ok)], year: [{ ...year, body: `\n## 국내\n${body}` }] } });
  const long = (n, a) => flow(n, "W27", "W28").replace(/- \*\*근거\*\*.*/, `- **근거**: [Q3](../../quarter/2026-Q3/#korea-${a})`);
  assert.equal(inYear(long(1, 1) + filler(4, 2, "Q3", "quarter")), "");
  assert.match(inYear(filler(1, 1, "Q3", "quarter").replace("#korea-2", "#korea-1") + long(2, 2) + filler(3, 3, "Q3", "quarter").replace("#korea-2", "#korea-5")), /국내 2: 흐름인데 근거가 두 분기에 걸치지 않고 분기호에서도 전개가 아니다/);
  // 분기호에 없는 사실은 그 해 주간호로 근거를 건다. 없는 항목이나 다른 해 주간호는 걸린다.
  const more = (id) => inYear(long(1, 1).replace("#korea-1)", `#korea-1) / [x](../../week/${id})`) + filler(4, 2, "Q3", "quarter"));
  assert.equal(more("2026-W30/#korea-1"), "");
  assert.match(more("2026-W30/#korea-9"), /범위 밖이다/);
  assert.match(more("2025-W30/#korea-1"), /범위 밖이다/);
});

test("고른 탭·칩에 배경이 없으면 걸린다", () => {
  const site = mkdtempSync(join(tmpdir(), "site-"));
  writeFileSync(join(site, "index.html"), '<span class="tab on">a</span><span class="yr on">b</span><span class="on">c</span>');
  assert.deepEqual(checkSelectedFill(site, ".tab.on, .yr.on { background:var(--accent); }"), []);
  const out = checkSelectedFill(site, ".tab.on { background:var(--accent); }\n.yr.on { font-weight:700; }");
  assert.equal(out.length, 1);
  assert.match(out[0], /\.yr\.on/);
});

test("화면 색이 바탕에서 흐리면 걸린다", () => {
  const light = ":root { --bg:#fbfbf9; --text:#191918; --dim:#44443f; --muted:#6b6b64; --line:#9c9c95; --press:color-mix(in srgb, var(--line) 35%, var(--bg)); }";
  assert.deepEqual(checkThemeContrast(light), []);
  assert.match(checkThemeContrast(light.replace("#9c9c95", "#e5e5e0")).join(), /선 색/);
  assert.match(checkThemeContrast(light.replace("#6b6b64", "#a0a09a")).join(), /--muted/);
  assert.match(checkThemeContrast(light.replace("35%", "8%")).join(), /눌림 색/);
  const dark = "@media (prefers-color-scheme: dark) { :root { --bg:#151517; --text:#eeeeec; --dim:#b6b6b0; --muted:#8d8d87; --line:#303136; } }";
  assert.match(checkThemeContrast(`${light}\n${dark}`).join(), /선 색 #303136/);
});

test("배경을 바꾸는 호버가 마우스 전용이 아니면 걸린다", () => {
  assert.deepEqual(checkStickyHover("@media (hover:hover) { .a:hover { background:red; } }\n.b:hover { color:red; }"), []);
  assert.match(checkStickyHover(".a:hover, .a[aria-current] { background:red; }").join(), /\.a:hover/);
  assert.match(checkStickyHover("@media (max-width:460px) { .c:hover { background:red; } }").join(), /\.c:hover/);
});

test("영문판이 없거나 5건이 아니거나 출처가 빈 호를 잡는다", () => {
  const groups = Object.keys(GROUPS);
  const body = groups.map((g) => `\n## ${g}\n${[1, 2, 3, 4, 5].map((i) => `\n### ${i}. ${g} 사안 ${i}\n\n- **출처**: [연합뉴스](https://example.com/${i})\n`).join("")}`).join("");
  const check = (b, en = [{ id: "2026-W39" }]) => incomplete({ ko: { week: [doc("week", "2026-W39", b)] }, en: { week: en } }, groups);
  assert.deepEqual(check(body), []);
  assert.deepEqual(check(body, []), ["2026-W39 영문판이 없다"]);
  assert.deepEqual(check(body.replace(/\n### 5\. 해외[\s\S]*?(?=\n## AI)/, "\n")), ["2026-W39 해외 4건(5건이어야 한다)"]);
  assert.deepEqual(check(body.replace("[연합뉴스](https://example.com/1)", "")), ["2026-W39 출처가 없다: 1. 국내 사안 1"]);
});

test("실행 기록이 없는 발행물을 잡는다", () => {
  const runs = [{ week: "2026-W40" }, { week: "2026-Q3" }];
  assert.deepEqual(missingRuns(["2026-W40", "2026-Q3", "2026-W40"], runs), []);
  assert.deepEqual(missingRuns(["2026-W41", "2026-W40", "2026-Q4"], runs), ["2026-Q4", "2026-W41"]);
});

test("W41 부터 선정 기록이 모자란 주간호를 잡는다", () => {
  // 보도량이 rank 순으로 줄고, 빠진 후보는 가장 작다.
  const five = [1, 2, 3, 4, 5].map((rank) => ({ topic: `t${rank}`, days: 6 - rank, outlets: 12 - rank, rank })).concat({ topic: "x", days: 1, outlets: 2, out: "단발" });
  const kor = five.map((t) => ({ ...t, click: [0, 0] }));
  const full = { korea: kor, world: five, ai: five };
  assert.deepEqual(badSelections([{ week: "2026-W40" }, { week: "2026-Q4" }, { week: "2026-W41", selection: full }]), []);
  assert.deepEqual(badSelections([{ week: "2026-W41" }]), ["2026-W41: selection 이 없다"]);
  assert.deepEqual(badSelections([{ week: "2026-W42", selection: { ...full, world: [] } }]), ["2026-W42: world 가 비었다"]);
  assert.deepEqual(badSelections([{ week: "2026-W51", selection: { ...full, ai: five.filter((t) => t.rank !== 3) } }]), ["2026-W51: ai 에 rank 3 가 없다"]);
});

test("W41 부터 선정 기록의 형식과 1면 우선 순서를 본다", () => {
  const five = [1, 2, 3, 4, 5].map((rank) => ({ topic: `t${rank}`, days: 6 - rank, outlets: 12 - rank, rank })).concat({ topic: "x", days: 1, outlets: 2, out: "단발" });
  const kor = five.map((t) => ({ ...t, click: [0, 0] }));
  const full = { korea: kor, world: five, ai: five };
  const sel = (over) => [{ week: "2026-W41", selection: { ...full, ...over } }];
  const swap = (list, a, b) => list.map((t) => (t.rank === a ? { ...t, rank: b } : t.rank === b ? { ...t, rank: a } : t));
  assert.deepEqual(badSelections(sel({})), []);

  // 국내 click 이 없거나 모양이 틀리면 걸린다. 해외는 click 을 보지 않는다.
  assert.match(badSelections(sel({ korea: five })).join(), /korea "t1" 에 click/);
  assert.match(badSelections(sel({ korea: kor.map((t) => (t.rank === 2 ? { ...t, click: [1] } : t)) })).join(), /"t2" 에 click/);
  // 빠진 후보에 out 이 없거나, rank 와 out 이 함께 있거나, days·outlets 가 없으면 걸린다.
  assert.match(badSelections(sel({ world: five.map((t) => (t.out ? { topic: t.topic, days: 1, outlets: 2 } : t)) })).join(), /world "x" 에 rank 1~5 와 out 중 하나/);
  assert.match(badSelections(sel({ ai: five.map((t) => (t.rank === 1 ? { ...t, out: "단발" } : t)) })).join(), /ai "t1" 에 rank 1~5 와 out/);
  assert.match(badSelections(sel({ ai: five.map((t) => (t.rank === 1 ? { topic: "t1", rank: 1 } : t)) })).join(), /"t1" 에 days·outlets/);

  // 역전에 over 가 없으면 걸리고, over 가 있으면 통과한다.
  assert.deepEqual(badSelections(sel({ world: swap(five, 1, 2) })), ['2026-W41: world rank 1 "t2" 에 over 가 없다. 더 크게 다뤄진 "t1" 가 rank 2 다']);
  assert.deepEqual(badSelections(sel({ world: swap(five, 1, 2).map((t) => (t.rank === 1 ? { ...t, over: "되돌리기 어려움" } : t)) })), []);
  // 빠진 후보가 더 크면 실린 항목마다 over 가 있어야 한다.
  const bigOut = five.map((t) => (t.out ? { ...t, outlets: 20 } : t));
  assert.equal(badSelections(sel({ ai: bigOut })).length, 5);
  assert.match(badSelections(sel({ ai: bigOut })).join(), /"x" 가 빠졌다/);
  // 국내는 1면 신문 수와 날 수가 같으면 클릭의 곳, 날 순으로 가른다.
  const tie = (click1, click2) => kor.map((t) => (t.rank === 1 ? { ...t, days: 3, outlets: 9, click: click1 } : t.rank === 2 ? { ...t, days: 3, outlets: 9, click: click2 } : t));
  assert.deepEqual(badSelections(sel({ korea: tie([1, 5], [4, 4]) })), []);
  assert.match(badSelections(sel({ korea: tie([4, 4], [1, 5]) })).join(), /korea rank 1 "t1" 에 over 가 없다/);
  assert.match(badSelections(sel({ korea: tie([2, 5], [3, 5]) })).join(), /korea rank 1 "t1" 에 over 가 없다/);
  assert.deepEqual(badSelections(sel({ korea: tie([3, 5], [3, 5]) })), []);

  // AI 항목이 aimedia 0곳이면 순서와 관계없이 over 가 있어야 한다. 해외는 0곳이어도 보지 않는다.
  const zero = (list) => list.map((t) => (t.rank === 5 ? { ...t, days: 0, outlets: 0 } : t.out ? { ...t, days: 0, outlets: 0 } : t));
  assert.deepEqual(badSelections(sel({ ai: zero(five) })), ['2026-W41: ai rank 5 "t5" 는 aimedia 0곳이라 over 가 있어야 한다']);
  assert.deepEqual(badSelections(sel({ ai: zero(five).map((t) => (t.rank === 5 ? { ...t, over: "Google 발표, Ars Technica 보도" } : t)) })), []);
  assert.deepEqual(badSelections(sel({ world: zero(five) })), []);

  // W47 부터 국내 클릭 1위를 빼려면 이유가 중복, 원문 확인 불가, 연예·생활이어야 한다.
  const clickTop = (out) => [{ week: "2026-W47", selection: { ...full, korea: kor.concat({ topic: "c", days: 1, outlets: 1, click: [7, 15], out }) } }];
  assert.deepEqual(badSelections(clickTop("단발")), ['2026-W47: korea 클릭 1위 "c" 를 "단발" 로 뺐다. 빼도 되는 이유는 중복, 원문 확인 불가, 연예·생활 뿐이다']);
  assert.deepEqual(badSelections(clickTop("중복")), []);
  assert.deepEqual(badSelections(clickTop("연예·생활")), []);
  // 클릭 1위가 실렸으면 통과한다. W46 이전은 보지 않는다.
  assert.deepEqual(badSelections([{ week: "2026-W47", selection: { ...full, korea: kor.map((t) => (t.rank === 5 ? { ...t, click: [7, 15] } : t)) } }]), []);
  assert.deepEqual(badSelections([{ ...clickTop("단발")[0], week: "2026-W46" }]), []);

  // W40 이전은 형식이 달라도 보지 않는다.
  assert.deepEqual(badSelections([{ week: "2026-W40", selection: { korea: five, world: swap(five, 1, 2), ai: [] } }]), []);
});

test("W52 부터 해외는 보도 비율로, AI 는 기사 수로 보고, 해외 보도량 1·2위를 빼지 못하게 한다", () => {
  const mk = (f) => [1, 2, 3, 4, 5].map((rank) => ({ topic: `t${rank}`, rank, ...f(6 - rank) })).concat({ topic: "x", out: "단발", ...f(0) });
  const kor = mk((n) => ({ days: n, outlets: n, click: [n, n] }));
  const world = mk((n) => ({ score: n * 10, papers: n * 10, ind: 0, cnn: null }));
  const ai = mk((n) => ({ articles: n * 3, outlets: n && 1, days: 1 }));
  const run = (over, week = "2026-W52") => badSelections([{ week, selection: { korea: kor, world, ai, ...over } }]);
  assert.deepEqual(run({}), []);

  // 옛 모양은 W52 부터 걸리고, 새 모양은 W51 에서 걸린다.
  assert.match(run({ world: kor }).join(), /world "t1" 에 score 가/);
  assert.match(run({ ai: kor }).join(), /ai "t1" 에 articles·outlets·days 가/);
  assert.match(run({}, "2026-W51").join(), /world "t1" 에 days·outlets 가/);

  // AI 는 기사 수가 먼저다. 매체 수가 많아도 기사가 적으면 역전이 아니다.
  assert.deepEqual(run({ ai: ai.map((t) => (t.out ? { ...t, outlets: 2 } : t)) }), []);
  assert.match(run({ ai: ai.map((t) => (t.out ? { ...t, articles: 4, outlets: 1 } : t)) }).join(), /ai rank 5 "t5" 에 over 가 없다/);

  // 보도량 1·2위는 over 가 있어도 허용된 이유로만 뺄 수 있다. 3위부터는 over 면 된다.
  const drop = (score, out) => run({ world: world.map((t) => (t.out ? { ...t, score, out } : { ...t, over: "이유" })) });
  assert.deepEqual(drop(90, "국면 없음"), ['2026-W52: world 보도량 1·2위 "x" 를 "국면 없음" 로 뺐다. 빼도 되는 이유는 중복, 원문 확인 불가, 연예·생활 뿐이다']);
  assert.equal(drop(45, "국면 없음").length, 1);
  assert.deepEqual(drop(35, "국면 없음"), []);
  assert.deepEqual(drop(90, "중복"), []);
  // 허용된 이유로 뺀 사안은 자리를 차지하지 않고, 2위와 값이 같으면 실린 사안이 먼저다.
  const dup = { topic: "d", score: 95, papers: 95, out: "중복" };
  assert.equal(run({ world: world.map((t) => (t.out ? { ...t, score: 45 } : { ...t, over: "이유" })).concat(dup) }).length, 1);
  assert.deepEqual(run({ world: world.map((t) => (t.out ? { ...t, score: 40, papers: 40 } : { ...t, over: "이유" })) }), []);
});

test("발행 전 화면 확인 기록: 규칙이 생긴 뒤 발행한 실행에만 묻고, 깨진 화면을 봤으면 막는다", () => {
  const ok = { seen: ["home-390", "week_2026-W50-390"], ok: true, note: "" };
  assert.deepEqual(badScreens([{ week: "2026-W49", published: "2026-12-07T07:00:00+09:00" }]), []);
  assert.deepEqual(badScreens([{ week: "2026-W50", published: "2026-12-14T07:00:00+09:00", screens: ok }]), []);
  assert.deepEqual(badScreens([{ week: "2026-W50", published: "2026-12-14T07:00:00+09:00" }]), ["2026-W50: screens 가 없다"]);
  assert.match(badScreens([{ week: "2026-W50", published: "2026-12-14T07:00:00+09:00", screens: { ...ok, ok: false, note: "홈 목록이 깨졌다" } }])[0], /ok 가 true 가 아니다 \(홈 목록이 깨졌다\)/);
  assert.match(badScreens([{ week: "2026-Q4", published: "2026-12-14T08:00:00+09:00", screens: { seen: [], ok: true } }])[0], /seen/);
});

test("사실 검사 기록: 없으면 넘어가고, 있으면 수가 맞는지 본다", () => {
  const run = (facts) => badFacts([{ week: "2026-W52", facts }]);
  assert.deepEqual(badFacts([{ week: "2026-W51" }]), []);
  assert.deepEqual(run({ claims: 240, wrong: 3, unconfirmed: 5, cost_usd: 1.2 }), []);
  assert.deepEqual(run({ claims: 240, wrong: 0, unconfirmed: 0 }), []);
  assert.match(run({ claims: 240, wrong: 3 }).join(), /0 이상의 정수가 아니거나/);
  assert.match(run({ claims: 0, wrong: 0, unconfirmed: 0 }).join(), /claims 가 0/);
  assert.match(run({ claims: 4, wrong: 3, unconfirmed: 2 }).join(), /합이 claims 보다 크다/);
});

test("분기호 순위 표: 근거로 점수를 다시 세어 두 칸 한도·이유·분야별 1·2번 항목을 본다", () => {
  const F = ["korea", "world", "ai"], NAME = ["국내", "해외", "AI"];
  const week = (id) => ({ kind: "week", id, meta: {}, body: NAME.map((g) => `## ${g}\n\n${[1, 2, 3, 4, 5].map((n) => `### ${n}. 항목\n`).join("\n")}`).join("\n") });
  const weeks = ["2026-W40", "2026-W41", "2026-W42", "2026-W43"].map(week);
  // 분야마다 같은 후보: A 15점, B 8점, C 4점, D·E 3점. order 는 분기호에 실린 순서다.
  const plan = { A: ["W40-1", "W41-1", "W42-1"], B: ["W40-2", "W41-2"], C: ["W42-2"], D: ["W40-3"], E: ["W41-3"] };
  const refs = (f, t) => plan[t].map((x) => `2026-${x.split("-")[0]}#${f}-${x.split("-")[1]}`);
  const quarter = (order, through) => ({ kind: "quarter", id: "2026-Q4", meta: { through },
    body: F.map((f, fi) => `## ${NAME[fi]}\n\n${order.map((t, i) => `### ${i + 1}. ${t}\n\n- **근거**: ${refs(f, t).map((r) => `[x](../../week/${r.replace("#", "/#")})`).join(" / ")}\n`).join("\n")}`).join("\n") });
  const table = (order, more = {}) => Object.fromEntries(F.map((f) => [f, [
    ...order.map((t, i) => ({ topic: t, line: "누가 무엇을 해서 무엇이 이어졌다", refs: refs(f, t), rank: i + 1, ...(more[t] ?? {}) })),
    ...(f === "world" ? more.extra ?? [] : []),
  ]]));
  const ABCDE = ["A", "B", "C", "D", "E"];
  const check = ({ order = ABCDE, ranking = table(order), through = "2026-W42", published = "2026-12-14T08:00:00+09:00" } = {}) =>
    badRankings([{ week: "2026-Q4", published, ...(ranking ? { ranking } : {}) }], [quarter(order, through)], weeks, placeOf);

  assert.equal(rankScore(["2026-W40#korea-1", "2026-W40#world-2", "2026-W41#ai-5"]), 6);
  assert.deepEqual(check(), []);
  assert.deepEqual(check({ ranking: null, published: "2026-12-07T08:00:00+09:00" }), []);
  assert.deepEqual(check({ ranking: null }), ["2026-Q4: ranking 이 없다"]);
  assert.deepEqual(badRankings([{ week: "2026-W50", published: "2026-12-14T07:00:00+09:00" }], [], weeks, placeOf), []);
  // 표의 근거가 분기호 본문의 그 번호 항목과 다르다.
  const wrong = table(ABCDE);
  wrong.ai[4].refs = ["2026-W41#ai-4"];
  assert.match(check({ ranking: wrong }).join("\n"), /ai rank 5 "E" 의 refs 가 분기호 ai-5 의 근거와 다르다/);
  // 점수 3위 C 와 4~5위 D 를 바꾸면 둘 다 기준과 이유(over)가 있어야 한다.
  const swapped = ["A", "B", "D", "C", "E"];
  assert.deepEqual(check({ order: swapped }), [
    '2026-Q4: ai "C"(4점, 점수 3위) 를 4위에 뒀는데 over 에 기준과 이유가 없다',
    '2026-Q4: ai "D"(3점, 점수 4~5위) 를 3위에 뒀는데 over 에 기준과 이유가 없다',
    '2026-Q4: korea "C"(4점, 점수 3위) 를 4위에 뒀는데 over 에 기준과 이유가 없다',
    '2026-Q4: korea "D"(3점, 점수 4~5위) 를 3위에 뒀는데 over 에 기준과 이유가 없다',
    '2026-Q4: world "C"(4점, 점수 3위) 를 4위에 뒀는데 over 에 기준과 이유가 없다',
    '2026-Q4: world "D"(3점, 점수 4~5위) 를 3위에 뒀는데 over 에 기준과 이유가 없다',
  ]);
  assert.deepEqual(check({ order: swapped, ranking: table(swapped, { C: { over: "축적 가치" }, D: { over: "되돌리기 어려움" } }) }), []);
  // 점수 1위를 5위로 내리면 두 칸을 넘는다.
  const sunk = ["B", "C", "D", "E", "A"];
  assert.match(check({ order: sunk, ranking: table(sunk, { A: { over: "x" }, B: { over: "x" }, C: { over: "x" }, D: { over: "x" }, E: { over: "x" } }) }).join("\n"), /korea "A"\(15점, 점수 1위\) 를 5위에 뒀다. 점수 순서에서 두 칸까지만 옮긴다/);
  // 점수 3위 안의 사안은 뺄 수 없다. 점수가 낮은 후보는 이유를 적고 뺀다. 여러 주에 걸친 후보는 한 문장이 있어야 한다.
  const extra = (e) => table(ABCDE, { extra: [e] });
  assert.match(check({ ranking: extra({ topic: "G", line: "x", refs: ["2026-W40#world-4", "2026-W41#world-4", "2026-W42#world-3"], out: "판단" }) }).join("\n"), /world "G"\(7점, 점수 3위\) 를 뺐다/);
  assert.deepEqual(check({ ranking: extra({ topic: "H", refs: ["2026-W42#world-4"], out: "한 주짜리" }) }), []);
  assert.match(check({ ranking: extra({ topic: "I", refs: ["2026-W40#world-4", "2026-W41#world-4"], out: "x" }) }).join("\n"), /한 문장\(line\)/);
  assert.match(check({ ranking: extra({ topic: "J", refs: ["2026-W42#world-4"], out: "원문 확인 불가: 출처가 열리지 않는다" }) }).join("\n"), /원문이 안 열리는 것은 빼는 이유가 아니다/);
  // 진행 중인 판이 두 번째부터는 지난 판의 표가 있어야 한다. 완성본(through 없음)은 보지 않는다.
  const second = (through, previous) => badRankings([{ week: "2026-Q4", published: "2026-12-28T08:00:00+09:00", editions: 2, ranking: table(ABCDE), previous }], [quarter(ABCDE, through)], weeks.slice(0, 3), placeOf);
  assert.match(second("2026-W42").join("\n"), /previous\(지난 판의 순위 표\)가 없다/);
  assert.deepEqual(second("2026-W42", table(ABCDE)), []);
  assert.deepEqual(second(undefined), []);
  // 기준 주까지의 주간호에서 분야마다 1·2번 항목이 표에 없으면 막는다. 기준 주 뒤의 주간호는 보지 않는다.
  assert.deepEqual(check({ through: "2026-W43" }), ["korea-1", "korea-2", "world-1", "world-2", "ai-1", "ai-2"].map((x) => `2026-Q4: 2026-W43#${x} 가 순위 표에 없다. 어느 사안의 refs 에 넣거나 out 으로 뺀 이유를 적는다`).sort());
});

test("진행 중 분기호: 지난 판과 묶음이나 순서가 달라졌는데 이유가 없으면 막는다", () => {
  const e = (topic, refs, place, more = {}) => ({ topic, refs: refs.map((r) => `2026-${r.split("-")[0]}#world-${r.split("-")[1]}`), ...(typeof place === "number" ? { rank: place } : { out: "x" }), ...more });
  const T = (...world) => ({ korea: [], world, ai: [] });
  const prev = T(e("A", ["W40-1", "W41-1"], 1), e("B", ["W42-1"], 2), e("C", ["W42-2"], "out"));
  const diff = (...world) => changedTopics(T(...world), prev);
  // 그대로 두거나, 새 근거가 붙어 순서가 바뀌거나, 지난 표에 없던 항목을 붙이는 것은 이유가 필요 없다.
  assert.deepEqual(diff(...prev.world), []);
  assert.deepEqual(diff(e("A", ["W40-1", "W41-1"], 2), e("B", ["W42-1", "W43-1", "W40-4"], 1), e("C", ["W42-2"], "out")), []);
  // 새 근거 없이 순서가 뒤집힌 두 사안. 빠졌던 사안이 실렸던 사안을 넘는 것도 같다.
  assert.match(diff(e("A", ["W40-1", "W41-1"], 2), e("B", ["W42-1"], 1), e("C", ["W42-2"], "out")).join("\n"), /"A" 와 "B" 는 새 근거가 없는데/);
  assert.match(diff(e("A", ["W40-1", "W41-1"], 1), e("B", ["W42-1"], "out"), e("C", ["W42-2"], 2)).join("\n"), /"B" 와 "C" 는 새 근거가 없는데/);
  assert.deepEqual(diff(e("A", ["W40-1", "W41-1"], 2, { change: "이유" }), e("B", ["W42-1"], 1), e("C", ["W42-2"], "out")), []);
  // 나누기, 합치기, 표에서 사라지기.
  assert.equal(diff(e("A1", ["W40-1"], 1), e("A2", ["W41-1"], 3), e("B", ["W42-1"], 2), e("C", ["W42-2"], "out")).length, 2);
  assert.match(diff(e("A", ["W40-1", "W41-1"], 1), e("BC", ["W42-1", "W43-2", "W42-2"], 2)).join("\n"), /"BC" 의 묶음이 지난 판\("B", "C"\)과 다른데/);
  assert.match(diff(e("A", ["W40-1", "W41-1"], 1), e("B", ["W42-1"], 2)).join("\n"), /지난 판의 "C" 가 표에 없다/);
});
