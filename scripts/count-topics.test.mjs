// 사안별 보도량 셈을 작은 헤드라인 파일로 본다. 네트워크는 쓰지 않는다.
// 입력 형식은 collect-headlines 출력 그대로다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHeadlines, parseDefs, countTopics, fillSelection, formatDetail } from "./count-topics.mjs";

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

test("정의의 exclude 와 --exclude 가 걸린 제목을 뺀다", () => {
  const defs = parseDefs(JSON.stringify([{ field: "korea", topic: "DMZ 지뢰", pattern: "지뢰", exclude: "^\\[포토\\]" }]));
  const [k] = countTopics(items, defs).result.korea;
  assert.deepEqual([k.days, k.outlets, k.articles], [2, 2, 3]);
  const [g] = countTopics(items, defs, { exclude: "최소 4발" }).result.korea;
  assert.deepEqual([g.days, g.outlets, g.articles], [1, 2, 2]);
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

test("선정 기록 채우기: 숫자만 갈아 넣고 판단은 그대로 둔다", () => {
  const result = { korea: [{ topic: "지뢰", days: 2, outlets: 2, click: [2, 2], yna: 1, articles: 5 }], world: [], ai: [] };
  const { filled, problems } = fillSelection({ korea: [{ topic: "지뢰", days: 9, rank: 1, over: "이유" }] }, result);
  assert.deepEqual(problems, []);
  assert.deepEqual(filled, { korea: [{ topic: "지뢰", days: 2, outlets: 2, click: [2, 2], rank: 1, over: "이유" }] });
  assert.equal(fillSelection({ korea: [{ topic: "지뢰 폭발", rank: 1 }] }, result).problems.length, 1);
  assert.equal(fillSelection({ korea: [{ topic: "지뢰", rank: 1 }] }, { ...result, korea: [...result.korea, ...result.korea] }).problems.length, 1);
  assert.equal(fillSelection({ 국내: [] }, result).problems.length, 1);
});

test("선정 기록: 보도량 상위 다섯인데 기록에 없는 사안을 알린다", () => {
  const world = ["가", "나", "다", "라", "마", "바"].map((topic, i) => ({ topic, score: 60 - i * 10 }));
  const { missing } = fillSelection({ world: world.filter((t) => !["다", "바"].includes(t.topic)).map(({ topic }) => ({ topic })) }, { world });
  assert.deepEqual(missing, ['world 3위 "다"']);
});
