// 빌드의 원고 검사(build-checks.mjs)가 일부러 틀린 원고를 잡는지 본다. 실제 발행물은 빌드가
// 매번 통과시키므로, 여기서는 검사가 살아 있는지(걸려야 할 때 걸리는지)만 본다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkContent, unsafeMarkup, dateProblems, checkSelectedFill, checkThemeContrast, checkStickyHover, incomplete, missingRuns, badSelections, badScreens, badFacts, badRankings, badArchives, changedTopics } from "./build-checks.mjs";
import { packLists } from "./count-topics.mjs";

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
  // 한 분기에만 실린 사안도 여러 주에 걸쳤으면 전개로 쓸 수 있다. 한 주에만 실린 사안은 안 된다.
  const inYear = (body) => run({ ko: { week: weeks, quarter: [q(null, ok)], year: [{ ...year, body: `\n## 국내\n${body}` }] } });
  const long = (n, a) => flow(n, "W27", "W28").replace(/- \*\*근거\*\*.*/, `- **근거**: [Q3](../../quarter/2026-Q3/#korea-${a})`);
  assert.equal(inYear(long(1, 1) + filler(4, 2, "Q3", "quarter")), "");
  assert.match(inYear(filler(1, 1, "Q3", "quarter").replace("#korea-2", "#korea-1") + long(2, 2) + filler(3, 3, "Q3", "quarter").replace("#korea-2", "#korea-5")), /국내 2: 흐름인데 근거가 두 주에 걸치지 않는다/);
  // 분기호에 없던 사안은 주간호만 근거로 걸어도 된다. 이때도 두 주에 걸쳐야 전개다.
  assert.equal(inYear(flow(1, "W30", "W31") + filler(4, 2, "Q3", "quarter")), "");
  assert.match(inYear(flow(1, "W30", "W30") + filler(4, 2, "Q3", "quarter")), /국내 1: 흐름인데 근거가 두 주에 걸치지 않는다/);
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
  assert.deepEqual(badSelections([{ week: "2026-W51", selection: { ...full, ai: five.filter((t) => t.rank !== 3) } }]), ["2026-W51: ai 에 rank 3 가 하나씩 있지 않다"]);
});

test("W41 부터 선정 기록의 형식을 본다", () => {
  const five = [1, 2, 3, 4, 5].map((rank) => ({ topic: `t${rank}`, days: 6 - rank, outlets: 12 - rank, rank })).concat({ topic: "x", days: 1, outlets: 2, out: "단발" });
  const kor = five.map((t) => ({ ...t, click: [0, 0] }));
  const full = { korea: kor, world: five, ai: five };
  const sel = (over, week = "2026-W41") => badSelections([{ week, selection: { ...full, ...over } }]);
  assert.deepEqual(sel({}), []);
  // 국내 click 이 없거나 모양이 틀리면 걸린다. 해외는 click 을 보지 않는다.
  assert.match(sel({ korea: five }).join(), /korea "t1" 에 click/);
  assert.match(sel({ korea: kor.map((t) => (t.rank === 2 ? { ...t, click: [1] } : t)) }).join(), /"t2" 에 click/);
  // 빠진 후보에 out 이 없거나, rank 와 out 이 함께 있거나, days·outlets 가 없으면 걸린다.
  assert.match(sel({ world: five.map((t) => (t.out ? { topic: t.topic, days: 1, outlets: 2 } : t)) }).join(), /world "x" 에 rank 1~5 와 out 중 하나/);
  assert.match(sel({ ai: five.map((t) => (t.rank === 1 ? { ...t, out: "단발" } : t)) }).join(), /ai "t1" 에 rank 1~5 와 out/);
  assert.match(sel({ ai: five.map((t) => (t.rank === 1 ? { topic: "t1", rank: 1 } : t)) }).join(), /"t1" 에 days·outlets/);
  // AI 항목이 aimedia 0곳이면 over 가 있어야 한다. 해외는 0곳이어도 보지 않는다.
  const zero = five.map((t) => (t.rank === 5 ? { ...t, days: 0, outlets: 0 } : t));
  assert.deepEqual(sel({ ai: zero }), ['2026-W41: ai rank 5 "t5" 는 aimedia 0곳이라 over 가 있어야 한다']);
  assert.deepEqual(sel({ ai: zero.map((t) => (t.rank === 5 ? { ...t, over: "Google 발표, Ars Technica 보도" } : t)) }), []);
  assert.deepEqual(sel({ world: zero }), []);
  // W52 부터 해외는 보도 비율, AI 는 기사 수를 적는다. W40 이전은 보지 않는다.
  assert.match(sel({}, "2026-W52").join(), /ai "t1" 에 articles·outlets·days 가.*world "t1" 에 score 가/);
  assert.deepEqual(sel({ ai: [] }, "2026-W40"), []);
});

// 분야마다 후보 여섯. judge 순서대로 앞 다섯이 실렸고, 보도량도 그 순서다.
const judgedWeek = (over = {}) => {
  const mk = (f) => [1, 2, 3, 4, 5, 6].map((n) => ({ topic: `t${n}`, ...f(7 - n), judge: n, why: "이유", ...(n < 6 ? { rank: n } : { out: "순위 밖" }) }));
  return { week: "2026-W53", judge: { by: "agent", count: 1, weight: 0.5, within: 8, world: 2 }, selection: {
    korea: mk((n) => ({ days: n, outlets: n, click: [n, n] })), world: mk((n) => ({ score: n * 10, papers: n * 10 })), ai: mk((n) => ({ articles: n * 3, outlets: n, days: 1 })), ...over } };
};

test("W53 부터 후보마다 심사 순서와 이유가 있고, 앞 다섯이 심사와 보도량을 합친 순서와 같아야 한다", () => {
  const base = judgedWeek().selection;
  const sel = (field, change) => badSelections([judgedWeek({ [field]: base[field].map(change) })]).join("\n");
  assert.deepEqual(badSelections([judgedWeek()]), []);
  assert.deepEqual(badSelections([{ ...judgedWeek(), judge: undefined }]), ["2026-W53: judge(심사한 쪽과 합친 방법)가 없다. judge.mjs apply 를 돌리고 다시 기록한다"]);
  assert.match(badSelections([{ ...judgedWeek(), judge: { by: "agent", count: 1 } }]).join(), /judge\(심사한 쪽과 합친 방법\)가 없다/);
  assert.match(sel("ai", ({ judge, ...t }) => (t.topic === "t6" ? t : { ...t, judge })), /ai "t6" 에 심사 순서\(judge\)가 없다/);
  assert.match(sel("ai", (t) => (t.topic === "t2" ? { ...t, why: " " } : t)), /ai "t2" 의 심사 순서와 이유\(why\)가 1개씩/);
  assert.match(sel("ai", (t) => (t.topic === "t6" ? { ...t, judge: 9 } : t)), /ai 의 심사 순서가 1부터 빠짐없이/);
  // 허용된 이유가 아니면 뺄 수 없다. 심사 전에 "단발" 로 빼던 것을 막는다.
  assert.match(sel("ai", (t) => (t.topic === "t6" ? { ...t, out: "단발" } : t)), /ai "t6" 를 "단발" 로 뺐다/);
  // 순서를 정한 방법은 기록에 남은 값으로 본다. 심사 6위의 보도량이 가장 크면, 보도량만 볼 때 그 사안이 첫 자리다.
  const loud = base.ai.map((t) => (t.topic === "t6" ? { ...t, articles: 99 } : t));
  assert.match(badSelections([{ ...judgedWeek({ ai: loud }), judge: { by: "agent", count: 1, weight: 0, within: 8, world: 2 } }]).join(), /ai rank 1 "t1" 가 심사와 보도량으로 정한 순서와 다른데 over 에 이유가 없다. 그 자리는 "t6" 다/);
  // 보도량 5위 안만 실을 때, 심사 1위여도 보도량이 가장 적으면 실을 수 없다.
  const quiet = (out) => badSelections([{ ...judgedWeek({ ai: base.ai.map((t) => (t.topic === "t1" ? { ...t, articles: 1, rank: undefined, out } : { ...t, rank: t.judge - 1, out: undefined })) }), judge: { by: "agent", count: 1, weight: 1, within: 5, world: 2 } }]).filter((x) => x.includes(": ai ")).join();
  assert.equal(quiet("보도량 적음"), "");
  assert.match(quiet("순위 밖"), /ai "t1" 의 out 이 "순위 밖" 인데 보도량 5위 밖이다/);
  assert.match(sel("ai", (t) => (t.topic === "t6" ? { ...t, out: "보도량 적음" } : t)), /ai "t6" 의 out 이 "보도량 적음" 인데 보도량 8위 안이다/);
  // 정한 순서와 다르게 실으려면 over 가 있어야 한다.
  const swap = (more) => (t) => (t.rank === 4 ? { ...t, rank: 5, ...more } : t.rank === 5 ? { ...t, rank: 4, ...more } : t);
  assert.match(sel("ai", swap({})), /ai rank 5 "t4" 가 심사와 보도량으로 정한 순서와 다른데 over 에 이유가 없다. 그 자리는 "t5" 다/);
  assert.equal(sel("ai", swap({ over: "심사표의 제목이 틀려 순서를 바로잡았다" })), "");
  // 게이트로 뺀 사안은 자리를 차지하지 않고, 심사 전에 뺐으면 심사 순서가 없어도 된다.
  const gated = base.ai.map((t) => (t.topic === "t1" ? { ...t, rank: undefined, out: "중복" } : { ...t, rank: t.judge - 1, out: undefined })).concat({ topic: "t0", articles: 9, outlets: 1, days: 1, out: "예고" });
  assert.deepEqual(badSelections([judgedWeek({ ai: gated })]), []);
});

test("W53 부터 국내 클릭 1위와 해외 보도량 1·2위는 순서가 낮아도 싣는다", () => {
  const base = judgedWeek().selection;
  // 심사 6위인 사안의 클릭이나 보도량이 가장 크다. 실린 다섯이 심사 순서 그대로면 걸린다.
  const big = { korea: { click: [7, 15] }, world: { score: 90, papers: 90 } };
  const check = (field) => badSelections([{ ...judgedWeek(field), judge: { by: "agent", count: 1, weight: 1, within: 8, world: 2 } }]);
  for (const f of ["korea", "world"]) {
    const list = base[f].map((t) => (t.topic === "t6" ? { ...t, ...big[f] } : t));
    assert.match(check({ [f]: list }).join(), new RegExp(`${f} rank 5 "t5" 가 심사와 보도량으로 정한 순서와 다른데 over 에 이유가 없다. 그 자리는 "t6"`));
    const put = list.map((t) => (t.topic === "t6" ? { ...t, rank: 5, out: undefined } : t.topic === "t5" ? { ...t, rank: undefined, out: "순위 밖" } : t));
    assert.deepEqual(check({ [f]: put }), []);
    const out = (why) => check({ [f]: list.map((t) => (t.topic === "t6" ? { ...t, out: why } : t)) }).join();
    assert.match(out("예고"), /"t6" 는 .*(클릭 1위라|보도량 2위 안이라) "예고" 로 뺄 수 없다. 빼도 되는 이유는 중복, 원문 확인 불가, 연예·생활 뿐이다/);
    assert.equal(out("중복"), "");
  }
});

test("W53 부터 헤드라인 목록과 사안 정의가 남아 있고, 다시 센 값이 기록과 같아야 한다", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "archive-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const defs = [{ field: "ai", topic: "소라", pattern: "sora" }];
  const run = (articles) => [{ week: "2026-W52", selection: {} }, { week: "2026-W53", selection: { ai: [{ topic: "소라", days: 1, outlets: 1, articles }] } }];
  assert.match(badArchives(run(1), dir).join(), /2026-W53: .*headlines.2026-W53\.md\.gz, .*topics.2026-W53\.json 가 없다/);
  for (const d of ["headlines", "topics", "lists"]) mkdirSync(join(dir, d));
  writeFileSync(join(dir, "lists/aimedia.md"), "# aimedia\n\n### 2026-12-30 (수) · TechCrunch\n- OpenAI launches Sora app\n");
  writeFileSync(join(dir, "topics/2026-W53.json"), JSON.stringify(defs));
  writeFileSync(join(dir, "headlines/2026-W53.md.gz"), packLists(join(dir, "lists"), defs));
  assert.deepEqual(badArchives(run(1), dir), []);
  assert.match(badArchives(run(2), dir).join(), /2026-W53: ai "소라" 기록 \[1,1,2\], 다시 센 값 \[1,1,1\]/);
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

const F = ["korea", "world", "ai"], NAMES = ["국내", "해외", "AI"];
const ABCDE = ["A", "B", "C", "D", "E"];
const bare = (id) => ({ kind: "week", id, meta: {}, body: NAMES.map((g) => `## ${g}\n\n${[1, 2, 3, 4, 5].map((n) => `### ${n}. 항목\n`).join("\n")}`).join("\n") });
// 다섯 항목의 보도량이 모두 같은 주. 한 주에 실린 사안마다 20 이다.
const even = (...ids) => ids.map((week) => ({ week, selection: Object.fromEntries(F.map((f) => [f, [1, 2, 3, 4, 5].map((n) => ({ topic: `${n}`, rank: n, days: 1, outlets: 1 }))])) }));
const linked = (kind, id, meta, item) => ({ kind, id, meta, body: F.map((f, fi) => `## ${NAMES[fi]}\n\n${[1, 2, 3, 4, 5].map((n) => `### ${n}. 항목\n\n- **근거**: ${item(f, n).map((r) => `[x](../../${r.includes("-Q") ? "quarter" : "week"}/${r.replace("#", "/#")})`).join(" / ")}\n`).join("\n")}`).join("\n") });

test("분기호 순위 표: 근거가 본문과 같고, 분야별 1·2번 항목이 있고, 앞 다섯이 심사와 보도량을 합친 순서와 같아야 한다", () => {
  const weeks = ["2026-W40", "2026-W41", "2026-W42", "2026-W43"].map(bare);
  const cover = { A: 60, B: 40, C: 20, D: 20, E: 20, G: 20 };
  const plan = { A: ["W40-1", "W41-1", "W42-1"], B: ["W40-2", "W41-2"], C: ["W42-2"], D: ["W40-3"], E: ["W41-3"], G: ["W42-4"] };
  const refs = (f, t) => plan[t].map((x) => `2026-${x.split("-")[0]}#${f}-${x.split("-")[1]}`);
  const quarter = (order, through) => linked("quarter", "2026-Q4", { through }, (f, n) => refs(f, order[n - 1]));
  // 화제성과 중요도의 심사가 같은 순서를 낸 후보.
  const pair = (e) => ({ ...e, judge: [e.judge, e.judge], why: [e.why, e.why] });
  // 심사 순서는 A~E, 그다음이 G 다. more 는 사안마다 바꿀 칸이다.
  const table = (order, more = {}) => Object.fromEntries(F.map((f) => [f, Object.keys(plan).map((t, i) => pair({
    topic: t, line: "누가 무엇을 해서 무엇이 이어졌다", refs: refs(f, t), ...(order.includes(t) ? { rank: order.indexOf(t) + 1 } : { out: "순위 밖" }), judge: i + 1, why: "이유", cover: cover[t], ...(more[t] ?? {}) }))]));
  const check = ({ order = ABCDE, ranking = table(order), through = "2026-W42", published = "2027-01-04T08:00:00+09:00", judge = { by: "agent", count: 2, ask: ["buzz", "impact"], weight: 0.7, within: 15, world: 3 }, ...more } = {}) =>
    badRankings([{ week: "2026-Q4", published, judge, ...(ranking ? { ranking } : {}), ...more }, ...even("2026-W40", "2026-W41", "2026-W42")], [quarter(order, through)], weeks, placeOf);

  assert.deepEqual(check(), []);
  // 표를 남기기로 정하기 전 실행은 표가 없어도 되고, 있으면 본다.
  assert.deepEqual(check({ ranking: null, published: "2026-12-07T08:00:00+09:00" }), []);
  assert.deepEqual(check({ ranking: null }), ["2026-Q4: ranking 이 없다"]);
  assert.match(check({ ranking: table(ABCDE, { A: { why: "" } }), published: "2026-10-04T08:00:00+09:00" }).join(), /"A" 의 심사 순서와 이유/);
  assert.deepEqual(badRankings([{ week: "2026-W50", published: "2026-12-14T07:00:00+09:00" }], [], weeks, placeOf), []);
  // 심사 규칙이 생기기 전의 표는 순서를 보지 않는다. 뒤의 표는 심사 순서와 심사한 쪽이 있어야 한다.
  const plain = Object.fromEntries(Object.entries(table(ABCDE)).map(([f, l]) => [f, l.map(({ judge, why, cover, ...e }) => e)]));
  assert.deepEqual(check({ ranking: plain, judge: null, published: "2026-12-28T08:00:00+09:00" }), []);
  assert.match(check({ ranking: plain }).join("\n"), /korea "A" 에 심사 순서\(judge\)가 없다/);
  // 화제성과 중요도를 같은 수로 물어야 한다.
  for (const ask of [undefined, ["buzz"], ["buzz", "buzz"], ["buzz", "impact", "impact"]]) assert.match(check({ judge: { by: "agent", count: 2, ask, weight: 0.7, within: 15, world: 3 } }).join(), /judge\(심사한 쪽과 합친 방법\)가 없다/);
  assert.match(check({ judge: null }).join("\n"), /judge\(심사한 쪽과 합친 방법\)가 없다/);
  // 표의 근거가 분기호 본문의 그 번호 항목과 다르다.
  const wrong = table(ABCDE);
  wrong.ai[4].refs = ["2026-W41#ai-4"];
  assert.match(check({ ranking: wrong }).join("\n"), /ai rank 5 "E" 의 refs 가 본문 ai-5 의 근거와 다르다/);
  // 정한 순서와 다르게 두면 over 가 있어야 한다. 몇 칸을 옮겼는지는 보지 않는다.
  const sunk = ["B", "C", "D", "E", "A"];
  assert.equal(check({ order: sunk }).length, 15);
  assert.deepEqual(check({ order: sunk, ranking: table(sunk, Object.fromEntries(ABCDE.map((t) => [t, { over: "사용자 지시" }]))) }), []);
  // 심사 6위인 A 의 보도량이 가장 크다. 해외에서만 순서와 관계없이 싣는다(2026-12-30).
  const late = Object.fromEntries(["B", "C", "D", "E", "G", "A"].map((t, i) => [t, { judge: i + 1 }]));
  const judge = { by: "agent", count: 2, ask: ["buzz", "impact"], weight: 1, within: 15, world: 3 }, order = ["B", "C", "D", "E", "G"];
  assert.deepEqual(check({ judge, order, ranking: table(order, late) }), ['2026-Q4: world rank 5 "G" 가 심사와 보도량으로 정한 순서와 다른데 over 에 이유가 없다. 그 자리는 "A" 다']);
  assert.ok(check({ judge, order: sunk, ranking: table(sunk, late) }).every((x) => !x.includes("world")));
  assert.match(check({ judge, order, ranking: table(order, { ...late, A: { judge: 6, out: "예고" } }) }).join(), /world "A" 는 해외 보도량 3위 안이라 "예고" 로 뺄 수 없다/);
  assert.match(check({ judge: { ...judge, world: undefined } }).join(), /judge\(심사한 쪽과 합친 방법\)가 없다/);
  // 보도량이 주간호 기록에서 센 값과 달라도 걸린다.
  assert.match(check({ ranking: table(ABCDE, { G: { cover: 90 } }) }).join("\n"), /korea "G" 의 보도량\(cover\) 90 이 주간호 기록에서 센 20 와 다르다/);
  // 빼는 이유는 심사에서 밀린 것뿐이다. 여러 주에 걸친 후보는 한 문장이 있어야 한다.
  assert.match(check({ ranking: table(ABCDE, { G: { out: "한 주짜리" } }) }).join("\n"), /"G" 를 "한 주짜리" 로 뺐다/);
  assert.match(check({ ranking: table(ABCDE, { G: { out: "원문 확인 불가: 출처가 열리지 않는다" } }) }).join("\n"), /원문이 안 열리는 것은 빼는 이유가 아니다/);
  assert.match(check({ ranking: table(ABCDE, { B: { line: "" } }) }).join("\n"), /한 문장\(line\)/);
  // 주간호에 없는 항목을 근거로 건 후보.
  assert.match(check({ ranking: table(ABCDE, { G: { refs: ["2026-W39#korea-1"] } }) }).join("\n"), /"G" 의 근거 2026-W39#korea-1 가 없는 항목이다/);
  // 진행 중인 판이 두 번째부터는 지난 판의 표가 있어야 한다. 완성본(through 없음)은 보지 않는다.
  assert.match(check({ editions: 2 }).join("\n"), /previous\(지난 판의 순위 표\)가 없다/);
  assert.deepEqual(check({ editions: 2, previous: table(ABCDE) }), []);
  assert.doesNotMatch(check({ editions: 2, through: null }).join("\n"), /previous/);
  // 기준 주까지의 주간호에서 분야마다 1·2번 항목이 표에 없으면 막는다. 기준 주 뒤의 주간호는 보지 않는다.
  assert.deepEqual(check({ through: "2026-W43" }), ["korea-1", "korea-2", "world-1", "world-2", "ai-1", "ai-2"].map((x) => `2026-Q4: 2026-W43#${x} 가 순위 표에 없다. 어느 사안의 refs 에 넣거나 후보로 더해 다시 심사한다`).sort());
});

test("연간호 순위 표: 분기호 항목이 모두 있고, 심사 넷과 보도량으로 정한 순서와 같아야 한다", () => {
  const weeks = ["2026-W38", "2026-W40", "2026-W41"].map(bare);
  const quarters = [linked("quarter", "2026-Q3", {}, (f, n) => [`2026-W38#${f}-${n}`]), linked("quarter", "2026-Q4", {}, (f, n) => [`2026-W40#${f}-${n}`])];
  // 후보 n 은 두 분기의 n 번 항목이고, X 는 분기호에 없던 주간호 사안이다.
  const list = (f) => [1, 2, 3, 4, 5].map((n) => ({ topic: `t${n}`, refs: [`2026-Q3#${f}-${n}`, `2026-Q4#${f}-${n}`], rank: n, cover: 40, judge: [n, n, n, n], why: ["가", "나", "다", "라"] }))
    .concat({ topic: "X", refs: [`2026-W41#${f}-5`], out: "순위 밖", cover: 20, judge: [6, 6, 6, 6], why: ["가", "나", "다", "라"] });
  const counts = even("2026-W38", "2026-W40", "2026-W41"), judge = { by: "agent", count: 4, ask: ["buzz", "impact", "buzz", "impact"], weight: 0.7, within: 15, world: 3 };
  const T = (change = (e) => e) => Object.fromEntries(F.map((f) => [f, list(f).map(change)]));
  const year = linked("year", "2026", {}, (f, n) => [`2026-Q3#${f}-${n}`, `2026-Q4#${f}-${n}`, `2026-W41#${f}-${n}`]);
  const check = (ranking) => badRankings([{ week: "2026", published: "2027-01-04T10:00:00+09:00", judge, ranking }, ...counts], quarters, weeks, placeOf, [year]).join("\n");
  assert.equal(check(T()), "");
  assert.equal(check(undefined), "2026: ranking 이 없다");
  // 본문이 뒷이야기로 더 건 주간호는 표에 없어도 되지만, 표에 있는 근거는 본문에 있어야 한다.
  assert.equal(check(T((e) => (e.topic === "t1" ? { ...e, cover: 60, refs: [...e.refs, e.refs[0].replace(/^.*#/, "2026-W41#")] } : e))), "");
  assert.match(check(T((e) => (e.topic === "t2" ? { ...e, refs: [e.refs[0]] } : e))), /korea rank 2 "t2" 의 refs 가 본문 korea-2 의 근거와 다르다/);
  // 심사가 넷이어야 한다.
  assert.match(check(T((e) => ({ ...e, judge: 1, why: "이유" }))), /심사 순서와 이유\(why\)가 4개씩 있지 않다/);
  // 넷이 모두 다섯째로 본 사안이 첫 자리에 있으면 걸린다.
  assert.match(check(T((e) => (e.topic === "t1" ? { ...e, judge: [5, 5, 5, 5] } : e.topic === "t5" ? { ...e, judge: [1, 1, 1, 1] } : e))), /심사와 보도량으로 정한 순서와 다른데/);
  // 분기호에 실린 사안은 모두 후보다.
  assert.match(badRankings([{ week: "2026", published: "2027-01-04T10:00:00+09:00", judge, ranking: T() }, ...counts], [...quarters, linked("quarter", "2026-Q2", {}, (f, n) => [`2026-W40#${f}-${n}`])], weeks, placeOf, [year]).join("\n"), /2026-Q2#korea-1 가 순위 표에 없다/);
});

test("진행 중 분기호: 지난 판과 묶음이 달라졌는데 이유가 없으면 막는다. 순서는 보지 않는다", () => {
  const e = (topic, refs, place, more = {}) => ({ topic, refs: refs.map((r) => `2026-${r.split("-")[0]}#world-${r.split("-")[1]}`), ...(typeof place === "number" ? { rank: place } : { out: "x" }), ...more });
  const T = (...world) => ({ korea: [], world, ai: [] });
  const prev = T(e("A", ["W40-1", "W41-1"], 1), e("B", ["W42-1"], 2), e("C", ["W42-2"], "out"));
  const diff = (...world) => changedTopics(T(...world), prev);
  assert.deepEqual(diff(...prev.world), []);
  assert.deepEqual(diff(e("A", ["W40-1", "W41-1"], 2), e("B", ["W42-1", "W43-1", "W40-4"], 1), e("C", ["W42-2"], "out")), []);
  assert.deepEqual(diff(e("A", ["W40-1", "W41-1"], "out"), e("B", ["W42-1"], 2), e("C", ["W42-2"], 1)), []);
  // 나누기, 합치기, 표에서 사라지기.
  assert.equal(diff(e("A1", ["W40-1"], 1), e("A2", ["W41-1"], 3), e("B", ["W42-1"], 2), e("C", ["W42-2"], "out")).length, 2);
  assert.match(diff(e("A", ["W40-1", "W41-1"], 1), e("BC", ["W42-1", "W43-2", "W42-2"], 2)).join("\n"), /"BC" 의 묶음이 지난 판\("B", "C"\)과 다른데/);
  assert.deepEqual(diff(e("A", ["W40-1", "W41-1"], 1), e("BC", ["W42-1", "W42-2"], 2, { change: "같은 일이다" })), []);
  assert.match(diff(e("A", ["W40-1", "W41-1"], 1), e("B", ["W42-1"], 2)).join("\n"), /지난 판의 "C" 가 표에 없다/);
});
