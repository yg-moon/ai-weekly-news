// 사안별 보도량 셈을 작은 헤드라인 파일로 본다. 네트워크는 쓰지 않는다.
// 입력 형식은 collect-headlines 출력 그대로다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseHeadlines, parseDefs, countTopics, fillSelection, formatDetail, packLists, readLists, recountProblems, sampleTitles } from "./count-topics.mjs";

const head = (src) => `\n${"=".repeat(70)}\n# ${src}\n${"=".repeat(70)}\n`;

const FRONT = head("front") + `
### 2026-09-29 (화) · 조선일보 A1
- 軍 “DMZ 폭발, 北 지뢰 가능성 매우 높다”
  https://n.news.naver.com/article/newspaper/023/1
- 알맹이 없었던 美中 정상회담
  https://n.news.naver.com/article/newspaper/023/2

### 2026-09-29 (화) · 한겨레 A1
- 합참 “DMZ 사고, 북 지뢰 가능성 매우 높아”
  https://n.news.naver.com/article/newspaper/028/1
- [포토] 지뢰 폭발 현장
  https://n.news.naver.com/article/newspaper/028/2

### 2026-09-30 (수) · 조선일보 A1
- 北 지뢰 도발, 폭발 지점에 최소 4발 묻었다
  https://n.news.naver.com/article/newspaper/023/3

### 2026-10-04 (일) · 연합뉴스 주요뉴스 (신문 없는 날)
- 김여정 "지뢰 자작극" 담화
  https://www.yna.co.kr/view/AKR1
`;

const DOMESTIC = head("domestic") + `
## 2026-09-28 (월) — 2개 묶음

### KBS
- DMZ 지뢰 현장조사
  https://n.news.naver.com/article/056/1
- 연예 기사
  https://n.news.naver.com/article/056/2

### SBS
- 지뢰 폭발 원인
  https://n.news.naver.com/article/055/1

## 2026-09-29 (화) — 1개 묶음

### KBS
- 北 지뢰 가능성
  https://n.news.naver.com/article/056/3
`;

const WORLD = head("world") + `
### 2026-09-28 · Armed conflicts and attacks
- Russian drones strike Kyiv, killing four people. (Reuters) (AP)
  https://www.reuters.com/world/a
  https://apnews.com/article/b
  https://edition.cnn.com/c
- Unrelated flood in Nepal kills dozens of people overnight. (BBC)
  https://www.bbc.co.uk/news/x

### 2026-09-29 · Armed conflicts and attacks
- Russia launches another large drone attack on Kyiv overnight. (The Guardian)
  https://www.theguardian.com/world/2026/sep/29/k

### 2026-09-28 · The Independent
- kyiv drones russia escalates
  https://www.independent.co.uk/news/world/europe/a-b1.html
- kyiv residents shelter metro
  https://www.independent.co.uk/news/world/europe/b-b2.html

### 2026-09-29 · The Independent
- nepal flood dozens dead
  https://www.independent.co.uk/news/world/asia/c-b3.html
`;

const PAPERS = head("papers") + `
### 2026-09-29 (화) · 조선일보
- 키이우에 또 드론… 4명 숨져
- 러 드론, 키이우 지하철역 덮쳐

### 2026-09-29 (화) · 한겨레
- 네팔 홍수로 수십 명 사망

### 2026-09-30 (수) · 조선일보
- 우크라 “키이우 방공망 바닥”

### 2026-09-30 (수) · 한겨레
- 부동산 대책 발표
`;

const CNN = head("cnn") + `
### 2026-09-28 · CNN
- Kyiv hit by drones as Russia escalates
  https://edition.cnn.com/2026/09/28/europe/a

### 2026-09-29 · CNN
- Kyiv residents shelter in metro
  https://edition.cnn.com/2026/09/29/europe/b
`;

const AIMEDIA = head("aimedia") + `
### 2026-09-30 (수) · TechCrunch
- OpenAI launches Sora app
  https://techcrunch.com/a
- OpenAI's Sora tops the App Store
  https://techcrunch.com/b

### 2026-09-30 (수) · The Verge
- openai sora 2 app hands on
  https://www.theverge.com/ai-artificial-intelligence/1/x

### 2026-10-01 (목) · TechCrunch
- Sora deepfakes worry experts
  https://techcrunch.com/c
`;

const items = [FRONT, DOMESTIC, WORLD, PAPERS, CNN, AIMEDIA].flatMap((t) => parseHeadlines(t, "x"));

test("헤드라인 파일을 소스·날짜·매체별 항목으로 읽는다", () => {
  const front = items.filter((i) => i.kind === "front");
  assert.equal(front.length, 5);
  assert.deepEqual(front[0], { source: "front", kind: "front", day: "2026-09-29", outlet: "조선일보", title: "軍 “DMZ 폭발, 北 지뢰 가능성 매우 높다”", urls: ["https://n.news.naver.com/article/newspaper/023/1"] });
  assert.equal(items.filter((i) => i.kind === "yna")[0].day, "2026-10-04");
  assert.deepEqual(items.filter((i) => i.kind === "click").map((i) => `${i.day} ${i.outlet}`), ["2026-09-28 KBS", "2026-09-28 KBS", "2026-09-28 SBS", "2026-09-29 KBS"]);
  assert.equal(items.find((i) => i.kind === "wiki").urls.length, 3);
  assert.deepEqual(items.filter((i) => i.kind === "paper").map((i) => `${i.day} ${i.outlet}`).slice(0, 3), ["2026-09-29 조선일보", "2026-09-29 조선일보", "2026-09-29 한겨레"]);
});

test("국내: 1면 날·곳, 연합은 따로 건수, 클릭은 [날, 곳]", () => {
  const defs = parseDefs(JSON.stringify([{ field: "korea", topic: "DMZ 지뢰", pattern: "지뢰|DMZ" }]));
  const [k] = countTopics(items, defs).result.korea;
  assert.deepEqual(k, { topic: "DMZ 지뢰", days: 2, outlets: 2, click: [2, 2], yna: 1, articles: 4 });
});

test("정의의 exclude 가 걸린 제목을 뺀다", () => {
  const defs = parseDefs(JSON.stringify([{ field: "korea", topic: "DMZ 지뢰", pattern: "지뢰", exclude: "^\\[포토\\]" }]));
  const [k] = countTopics(items, defs).result.korea;
  assert.deepEqual([k.days, k.outlets, k.articles], [2, 2, 3]);
});

const KYIV = parseDefs(JSON.stringify([{ field: "world", topic: "키이우 공습", pattern: "Kyiv|키이우" }]));

test("해외: 국내 신문·Independent·CNN 의 보도 비율을 평균한다. 위키는 세지 않는다", () => {
  const { result, hits } = countTopics(items, KYIV);
  // 신문 (날짜, 신문) 4쌍 중 2쌍, Independent 2일 중 1일, CNN 2일 중 2일
  assert.deepEqual(result.world[0], { topic: "키이우 공습", score: 67, papers: 50, ind: 50, cnn: 100 });
  const detail = formatDetail(hits);
  assert.match(detail, /  P 0929 조선일보 키이우에 또 드론/);
  assert.match(detail, /  I 0928 independent\.co\.uk kyiv drones/);
  assert.match(detail, /  N 0928 cnn\.com Kyiv hit by drones/);
  assert.doesNotMatch(detail, /Russian drones strike Kyiv/);
});

test("해외: 통째로 못 받은 곳은 평균에서 빼고 null 로 남긴다", () => {
  const [w] = countTopics(items.filter((i) => i.kind !== "independent"), KYIV).result.world;
  assert.deepEqual(w, { topic: "키이우 공습", score: 75, papers: 50, ind: null, cnn: 100 });
  const [none] = countTopics(items.filter((i) => i.kind === "wiki"), KYIV).result.world;
  assert.deepEqual(none, { topic: "키이우 공습", score: 0, papers: null, ind: null, cnn: null });
});

test("AI: 기사 수로 매기고, 같으면 매체 수로 가른다", () => {
  const defs = parseDefs(JSON.stringify([
    { field: "ai", topic: "딥페이크", pattern: "deepfake" },
    { field: "ai", topic: "Sora", pattern: "sora" },
    { field: "ai", topic: "출시", pattern: "launches|hands on" },
    { field: "ai", topic: "앱", pattern: "tops|launches" },
  ]));
  const { result, hits } = countTopics(items, defs);
  assert.deepEqual(result.ai, [
    { topic: "Sora", days: 2, outlets: 2, articles: 4 },
    { topic: "출시", days: 1, outlets: 2, articles: 2 },
    { topic: "앱", days: 1, outlets: 1, articles: 2 },
    { topic: "딥페이크", days: 1, outlets: 1, articles: 1 },
  ]);
  assert.match(formatDetail(hits), /## ai Sora \(4건\)\n  A 0930 TechCrunch OpenAI launches Sora app/);
});

test("실험 형식의 TSV 정의를 국내 사안으로 읽는다", () => {
  const defs = parseDefs("K1 DMZ 지뢰 폭발\tDMZ|지뢰\nN 아시안게임\t亞게임|아시안게임\t축구\n", "topics.tsv");
  assert.deepEqual(defs, [
    { field: "korea", topic: "K1 DMZ 지뢰 폭발", pattern: "DMZ|지뢰", exclude: undefined },
    { field: "korea", topic: "N 아시안게임", pattern: "亞게임|아시안게임", exclude: "축구" },
  ]);
  assert.throws(() => parseDefs('[{"field":"econ","topic":"x","pattern":"y"}]'), /field/);
});

test("선정 기록 채우기: 정의한 사안을 모두 넣고 숫자와 대표 제목을 채운다. 판단은 그대로 둔다", () => {
  const counted = countTopics(items, parseDefs(JSON.stringify([{ field: "korea", topic: "지뢰", pattern: "지뢰", exclude: "포토" }, { field: "ai", topic: "소라", pattern: "sora" }])));
  const { filled, problems } = fillSelection({ korea: [{ topic: "지뢰", days: 9, titles: ["옛 제목"], out: "중복" }] }, counted);
  assert.deepEqual(problems, []);
  assert.deepEqual(filled.korea, [{ topic: "지뢰", days: 2, outlets: 2, click: [2, 2], titles: ["軍 “DMZ 폭발, 北 지뢰 가능성 매우 높다”", "합참 “DMZ 사고, 북 지뢰 가능성 매우 높아”", "北 지뢰 도발, 폭발 지점에 최소 4발 묻었다"], out: "중복" }]);
  assert.deepEqual(filled.ai.map((t) => [t.topic, t.articles, t.out]), [["소라", 4, undefined]]);
  // 정의에 없는 이름, 같은 이름 둘, 틀린 분야 이름은 채우지 않고 알린다.
  assert.equal(fillSelection({ korea: [{ topic: "지뢰 폭발" }] }, counted).problems.length, 1);
  assert.equal(fillSelection({}, { ...counted, result: { ...counted.result, korea: [...counted.result.korea, ...counted.result.korea] } }).problems.length, 2);
  assert.equal(fillSelection({ 국내: [] }, counted).problems.length, 1);
});

test("대표 제목은 보도량을 세는 종류를 먼저 보고 그 주에 흩어지게 뽑는다", () => {
  const front = [1, 2, 3, 4, 5].map((n) => ({ kind: "front", day: `2026-09-0${n}`, title: `면 ${n}` }));
  assert.deepEqual(sampleTitles("korea", [...front].reverse()), ["면 1", "면 3", "면 5"]);
  assert.deepEqual(sampleTitles("korea", [{ kind: "click", day: "2026-09-01", title: "클릭" }, front[0]]), ["면 1", "클릭"]);
  assert.deepEqual(sampleTitles("ai", front), []);
});

test("보관한 목록으로 다시 세면 같은 값이 나온다. 신문 모든 면은 걸린 제목과 (날짜, 신문)만 남긴다", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lists-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries({ front: FRONT, domestic: DOMESTIC, world: WORLD, papers: PAPERS, cnn: CNN, aimedia: AIMEDIA })) writeFileSync(join(dir, `${name}.md`), text);
  writeFileSync(join(dir, "sheet-1.md"), "# 심사표\n");
  const defs = [...KYIV, { field: "korea", topic: "지뢰", pattern: "지뢰" }, { field: "ai", topic: "소라", pattern: "sora" }];
  const file = join(dir, "2026-W40.md.gz");
  writeFileSync(file, packLists(dir, defs));
  const kept = readLists(file);
  assert.deepEqual(countTopics(kept, defs).result, countTopics(readLists(dir), defs).result);
  assert.deepEqual(kept.filter((i) => i.kind === "paper").map((i) => i.title), ["키이우에 또 드론… 4명 숨져", "러 드론, 키이우 지하철역 덮쳐", "네팔 홍수로 수십 명 사망", "우크라 “키이우 방공망 바닥”", "부동산 대책 발표"]);
  const { filled } = fillSelection({}, countTopics(kept, defs));
  assert.deepEqual(recountProblems(filled, kept, defs), []);
  filled.ai[0].articles = 9;
  assert.equal(recountProblems({ ...filled, world: [{ topic: "없는 사안", score: 1 }] }, kept, defs).length, 2);
});
