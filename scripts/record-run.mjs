// 이 세션이 한 발행물을 만드는 데 쓴 비용과 시간을 data/runs/<ID>.json 으로 쓴다.
// 발행 커밋 직전에 돌린다. 주간 런북 14절, 분기 런북 8절, 연간 런북 5절.
//
//   node scripts/record-run.mjs 2026-W39
//   node scripts/record-run.mjs 2026-Q4 --add   (진행 중 분기호의 다음 판)
//
// 비용은 Claude Code 대화 기록(~/.claude/projects/*/*.jsonl)의 토큰을 API 정가로
// 환산한다. 클라우드와 로컬이 같은 형식으로 남기므로 어디서 돌려도 같은 기준이다.
// 세션 조회 값과는 기록 뒤에 나가는 호출만큼만 다르다(2026-09-26 대조).
// 기록은 이 세션의 대화 기록과 그 하위 에이전트 기록을 합한다. 이 세션은
// CLAUDE_CODE_SESSION_ID 로 찾고, 그 변수가 없으면 가장 최근에 고친 기록을 쓴다.
// 로컬에는 세션이 여럿 떠 있을 수 있어 가장 최근 기록이 다른 세션 것일 수 있다.
// 한 호를 한 세션에서 만들어야 그 세션 전체가 곧 그 호의 기록이 된다.
// session 은 CLI 세션 ID 이고 대화 기록 파일 이름과 같다. 커밋의 Claude-Session 링크에 있는
// claude.ai 세션 ID 와는 다르다. 정기 실행의 claude.ai 세션은 루틴 실행 목록에서 시각으로 찾는다.
//
// 읽은 헤드라인은 2절이 /tmp/<WEEK>/ 에 받아 둔 여섯 목록의 항목 수다. 이 세션이 시작되기
// 전에 만들어진 목록은 다른 주차의 것일 수 있어 세지 않는다.
// 선정 기록은 4절이 /tmp/<WEEK>/selection.json 에 적은 것을 selection 으로 담는다(주간호만). 보도량을 센 헤드라인
// 목록은 data/headlines/<WEEK>.md.gz 로 묶는다. 사안 정의(data/topics/<WEEK>.json)로 언제든 다시 셀 수 있다.
// 순위 표는 분기 런북 3절과 연간 런북 3절이 /tmp/<ID>/ranking.json 에 적은 것을 ranking 으로 담는다.
// 후보의 순서를 누가 심사했는지는 judge.mjs 가 /tmp/<ID>/judge.json 에 적은 것을 judge 로 담는다.
// 사실 검사는 14절이 /tmp/<WEEK>/facts.json 에 적은 것을 facts 로 담는다(주간호만). agents 에 적은 하위 에이전트가
// 쓴 비용을 따로 세어 cost_usd 로 바꿔 넣는다. 전체 비용에도 그대로 들어 있다.
// 화면 확인은 14절이 /tmp/<ID>/screens.json 에 적은 것을 screens 로 담는다. --add 면 이번 판의 확인이다.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { packLists, parseDefs } from "./count-topics.mjs";

// 달러 / 100만 토큰: 입력, 출력, 캐시 읽기. 캐시 쓰기는 5분이 입력의 1.25배, 1시간이 2배다.
// Opus 5.5 와 Sonnet 5 는 세션 조회 값과 맞춰 확인했다. 같은 계열은 최신 모델을 앞에 둔다.
// 여기에 없는 새 모델은 같은 계열 맨 앞의 정가로 세고 경고한다. 기록이 멈추면 빌드가 배포를 막기 때문이다.
// 그때는 price_as 에 어느 모델의 정가로 셌는지 남는다. 정가를 확인해 표에 더하고 다시 기록한다.
const PRICE = {
  "claude-opus-5-6": [4, 20, 0.2],
  "claude-opus-5-5": [4, 20, 0.2],
  "claude-opus-5": [5, 25, 0.5],
  "claude-sonnet-5-6": [2, 10, 0.1],
  "claude-sonnet-5-5": [2, 10, 0.1],
  "claude-sonnet-5": [2, 10, 0.2],
  "claude-fable-5-2": [8, 40, 0.2],
  "claude-fable-5-1": [10, 50, 0.25],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
  "claude-haiku-4-5": [1, 5, 0.1],
};
// 입력이 길면 정가가 오르는 모델. 한 호출의 입력(캐시 포함)이 over 를 넘으면 그 호출 전체를 price 로 센다.
const LONG = { "claude-haiku-5-5": { over: 1e5, price: [0.5, 2.5, 0.05] } };

const args = process.argv.slice(2);
// 주간호(2026-W39), 분기호(2026-Q3), 연간호(2026)를 기록한다. 필드 이름 week 는 주간호만
// 기록하던 때의 것이고, 값은 발행물 ID 다.
const week = args.find((a) => /^\d{4}(-W\d{2}|-Q[1-4])?$/.test(a));
const quarterly = !/-W/.test(week ?? "");
const given = args.includes("--transcript") ? args[args.indexOf("--transcript") + 1] : null;
if (!week) {
  console.error("사용법: node scripts/record-run.mjs <WEEK|QUARTER|YEAR> [--add] [--transcript <jsonl>]");
  process.exit(1);
}

const fail = (msg) => {
  console.error(`기록하지 않음: ${msg}`);
  process.exit(1);
};

// ---------- 대화 기록 ----------

function ownTranscript() {
  const root = join(homedir(), ".claude", "projects");
  const id = process.env.CLAUDE_CODE_SESSION_ID;
  if (id) {
    for (const d of existsSync(root) ? readdirSync(root) : []) {
      const f = join(root, d, `${id}.jsonl`);
      if (existsSync(f)) return f;
    }
    console.error(`경고: 세션 ${id} 의 대화 기록이 ${root} 에 없다. 가장 최근 기록을 쓴다.`);
  }
  const all = [];
  for (const d of existsSync(root) ? readdirSync(root) : [])
    for (const f of readdirSync(join(root, d)))
      if (f.endsWith(".jsonl")) all.push(join(root, d, f));
  if (!all.length) fail(`${root} 에 대화 기록이 없다`);
  return all.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

const main = given ?? ownTranscript();
const subDir = join(dirname(main), basename(main, ".jsonl"), "subagents");
const files = [main, ...(existsSync(subDir) ? readdirSync(subDir).filter((f) => f.endsWith(".jsonl")).map((f) => join(subDir, f)) : [])];

// 연간호는 4분기 완성본을 낸 세션이 이어서 만든다(분기 런북 9절). 이 세션이 이미 다른 발행물로 기록한
// 시각까지는 그 발행물의 몫이라 세지 않는다.
let since = "";
for (const f of existsSync("data/runs") ? readdirSync("data/runs") : []) {
  if (!f.endsWith(".json") || f === `${week}.json`) continue;
  const r = JSON.parse(readFileSync(join("data/runs", f), "utf8"));
  if (r.session !== basename(main, ".jsonl")) continue;
  const t = new Date(r.published).toISOString();
  if (t > since) since = t;
}

// 한 응답이 여러 줄로 나뉘어 같은 사용량을 되풀이하므로 요청과 메시지로 한 번만 센다.
const calls = new Map();
let started = null;
for (const file of files)
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line) continue;
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (since && d.timestamp && d.timestamp <= since) continue;
    if (file === main && d.timestamp && (!started || d.timestamp < started)) started = d.timestamp;
    const m = d.message;
    if (!m?.usage || !m.model || m.model === "<synthetic>") continue;
    // 날짜가 붙은 이름(claude-haiku-4-5-20251001)도 같은 모델로 센다.
    calls.set(`${d.requestId}|${m.id}`, { model: m.model.replace(/-\d{8}$/, ""), u: m.usage, file: basename(file, ".jsonl") });
  }
if (!calls.size) fail(`${main} 에 사용량이 없다. 대화 기록 형식이 바뀌었는지 본다`);

const tokens = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
const costBy = {};
const costByFile = {};
const priceAs = {};
function priceOf(model) {
  if (PRICE[model]) return PRICE[model];
  const family = model.match(/^claude-[a-z]+-/)?.[0];
  const near = family && Object.keys(PRICE).find((m) => m.startsWith(family));
  if (!near) fail(`${model} 의 정가가 PRICE 에 없고 같은 계열도 없다`);
  if (!priceAs[model]) console.error(`경고: ${model} 의 정가가 PRICE 에 없어 ${near} 의 정가로 센다. 정가를 확인해 표에 더한다.`);
  priceAs[model] = near;
  return PRICE[near];
}
for (const { model, u, file } of calls.values()) {
  const w = u.cache_creation ?? { ephemeral_5m_input_tokens: u.cache_creation_input_tokens ?? 0 };
  const w5 = w.ephemeral_5m_input_tokens ?? 0;
  const w1 = w.ephemeral_1h_input_tokens ?? 0;
  const t = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cache_read: u.cache_read_input_tokens ?? 0 };
  const long = LONG[model] && t.input + t.cache_read + w5 + w1 > LONG[model].over;
  const p = long ? LONG[model].price : priceOf(model);
  tokens.input += t.input;
  tokens.output += t.output;
  tokens.cache_read += t.cache_read;
  tokens.cache_write += w5 + w1;
  const usd = (t.input * p[0] + t.output * p[1] + t.cache_read * p[2] + w5 * p[0] * 1.25 + w1 * p[0] * 2) / 1e6;
  costBy[model] = (costBy[model] ?? 0) + usd;
  costByFile[file] = (costByFile[file] ?? 0) + usd;
}

// ---------- 읽은 헤드라인 ----------

// 분기호와 연간호는 헤드라인을 받지 않고 주간호·분기호를 읽는다. 비워 둔다.
let headlines = quarterly ? null : 0;
for (const s of quarterly ? [] : ["domestic", "front", "world", "tech", "ai", "aimedia"]) {
  const f = `/tmp/${week}/${s}.md`;
  if (!existsSync(f) || statSync(f).mtime < new Date(started)) {
    console.error(`경고: ${f} 가 없거나 이 세션보다 오래됐다. 읽은 헤드라인을 비워 둔다.`);
    headlines = null;
    break;
  }
  headlines += readFileSync(f, "utf8").split("\n").filter((l) => l.startsWith("- ")).length;
}

// ---------- 선정 기록 ----------

// 4절이 적은 분야별 선정과 뺀 후보. 없으면 넣지 않는다. 깨졌으면 고쳐서 다시 돌린다.
let selection;
const selFile = `/tmp/${week}/selection.json`;
if (!quarterly && existsSync(selFile)) {
  try {
    selection = JSON.parse(readFileSync(selFile, "utf8"));
  } catch (e) {
    fail(`${selFile} 를 읽을 수 없다 (${e.message})`);
  }
}

// 보도량을 센 목록을 묶어 남긴다. 이 세션이 받은 목록이 아니면(headlines 가 비었으면) 묶지 않는다.
const defsFile = `data/topics/${week}.json`;
const listsFile = `data/headlines/${week}.md.gz`;
if (!quarterly && headlines !== null) {
  if (existsSync(defsFile)) {
    mkdirSync("data/headlines", { recursive: true });
    writeFileSync(listsFile, packLists(`/tmp/${week}`, parseDefs(readFileSync(defsFile, "utf8"))));
    console.log(listsFile);
  } else console.error(`경고: ${defsFile} 가 없어 헤드라인 목록을 남기지 않는다. 주간 런북 4절의 사안 정의를 이 이름으로 저장한다.`);
}

// 순서를 심사한 쪽. {"by": "agent"|"self", "count": 1}. 없으면 넣지 않고, 빌드가 막는다.
const judgeFile = `/tmp/${week}/judge.json`;
const judge = existsSync(judgeFile) ? JSON.parse(readFileSync(judgeFile, "utf8")) : undefined;

// ---------- 사실 검사 ----------

// 14절이 적은 검사 결과. {"claims": 240, "wrong": 3, "unconfirmed": 5, "agents": ["<하위 에이전트 ID>"]}.
// 없으면 넣지 않는다. 있으면 모양은 빌드가 본다.
let facts;
const factsFile = `/tmp/${week}/facts.json`;
if (!quarterly && !existsSync(factsFile)) console.error(`경고: ${factsFile} 가 없다. 사실 검사를 돌리지 못했으면 그 이유를 알림에 적는다(주간 런북 14절).`);
if (!quarterly && existsSync(factsFile)) {
  try {
    const { agents = [], ...rest } = JSON.parse(readFileSync(factsFile, "utf8"));
    const mine = Object.keys(costByFile).filter((f) => agents.some((a) => a && f.includes(a)));
    if (mine.length < agents.length) console.error(`경고: ${factsFile} 의 agents ${agents.length}개 중 ${mine.length}개만 기록을 찾았다. 사실 검사 비용이 모자랄 수 있다.`);
    facts = { ...rest, ...(mine.length ? { cost_usd: Math.round(mine.reduce((a, f) => a + costByFile[f], 0) * 100) / 100 } : {}) };
  } catch (e) {
    fail(`${factsFile} 를 읽을 수 없다 (${e.message})`);
  }
}

// ---------- 분기호와 연간호의 순위 표 ----------

// 분기 런북 3절이 적은 분야별 후보와 순위. 없으면 넣지 않고, 빌드가 막는다(2026-12-11 뒤 분기호).
// --add 면 이번 판의 표이고, 지난 판의 표는 previous 로 남긴다. 빌드가 둘의 묶음을 견준다.
let ranking;
const rankFile = `/tmp/${week}/ranking.json`;
if (existsSync(rankFile)) {
  try {
    ranking = JSON.parse(readFileSync(rankFile, "utf8"));
  } catch (e) {
    fail(`${rankFile} 를 읽을 수 없다 (${e.message})`);
  }
} else if (quarterly) console.error(`경고: ${rankFile} 가 없어 순위 표를 남기지 않는다. 분기 런북 3절(연간호는 연간 런북 3절)을 본다.`);

// ---------- 화면 확인 ----------

// 14절(분기 런북 8절)이 발행 전에 본 그림과 판정을 /tmp/<ID>/screens.json 에 적는다.
// {"seen": ["home-390", "week_2026-W50-390"], "ok": true, "note": ""}. 없으면 넣지 않고, 빌드가 막는다.
let screens;
const scrFile = `/tmp/${week}/screens.json`;
if (existsSync(scrFile)) {
  try {
    screens = JSON.parse(readFileSync(scrFile, "utf8"));
  } catch (e) {
    fail(`${scrFile} 를 읽을 수 없다 (${e.message})`);
  }
}

// ---------- 쓰기 ----------

// 발행물의 시각과 같이 KST 로 적는다.
const kst = (t) =>
  new Date(new Date(t).getTime() + 9 * 3600e3).toISOString().replace(/\.\d+Z$/, "+09:00");

// 세션은 검증용이다. 대화 기록을 찾아 이 값을 다시 계산할 수 있다. 공개돼도 그것만으로
// 대화 기록에 접근할 수는 없다. 환경은 Claude Code 웹 세션이 CLAUDE_CODE_REMOTE 를 둔다.
const run = {
  week,
  environment: process.env.CLAUDE_CODE_REMOTE === "true" ? "cloud" : "local",
  session: basename(main, ".jsonl"),
  model: Object.entries(costBy).sort((a, b) => b[1] - a[1])[0][0],
  started: kst(started),
  published: kst(new Date()),
  cost_usd: Math.round(Object.values(costBy).reduce((a, b) => a + b, 0) * 100) / 100,
  headlines,
  tokens,
  ...(Object.keys(priceAs).length ? { price_as: priceAs } : {}),
  ...(selection ? { selection } : {}),
  ...(facts ? { facts } : {}),
  ...(ranking ? { ranking } : {}),
  ...(judge ? { judge } : {}),
  ...(screens ? { screens } : {}),
};

// --add 는 진행 중 분기호를 다시 쓴 판이다(분기 런북 8절). 지난 기록에 이번 판의 비용·시간·토큰을
// 더하고 판 수를 센다. 시작 시각은 첫 판, 발행 시각은 이번 판이다. 없으면 첫 판으로 쓴다.
// 같은 세션이 다시 돌리면 방금 쓴 기록에 또 더하지 않게, git 기록에서 다른 세션이 쓴 마지막 판을 찾는다.
const out = `data/runs/${week}.json`;
function lastEdition() {
  const now = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : null;
  if (!now || now.session !== run.session) return now;
  const git = (...a) => execFileSync("git", a, { encoding: "utf8" });
  for (const c of git("log", "--format=%H", "--", out).split("\n").filter(Boolean)) {
    const old = JSON.parse(git("show", `${c}:${out}`));
    if (old.session !== run.session) return old;
  }
  return null;
}
const old = args.includes("--add") ? lastEdition() : null;
if (old) {
  const mins = (r) => r.minutes ?? Math.round((new Date(r.published) - new Date(r.started)) / 60e3);
  run.minutes = mins(old) + mins(run);
  run.editions = (old.editions ?? 1) + 1;
  run.started = old.started;
  run.cost_usd = Math.round((old.cost_usd + run.cost_usd) * 100) / 100;
  for (const k of Object.keys(tokens)) run.tokens[k] += old.tokens?.[k] ?? 0;
  // 지난 표의 이유와 심사 순서는 그 판의 커밋에 있다. 견주는 데 쓰는 칸만 남긴다.
  if (old.ranking) run.previous = Object.fromEntries(Object.entries(old.ranking).map(([f, list]) => [f, list.map(({ topic, refs, rank, out }) => ({ topic, refs, rank, out }))]));
}
mkdirSync("data/runs", { recursive: true });
writeFileSync(out, JSON.stringify(run, null, 2) + "\n");
console.log(`data/runs/${week}.json  (대화 기록 ${basename(main)})`);
// 후보마다의 근거까지 찍으면 수만 자라 읽는 세션의 컨텍스트만 쓴다. 파일에 있다.
const { selection: _s, ranking: _r, previous: _p, ...brief } = run;
console.log(JSON.stringify(brief));
