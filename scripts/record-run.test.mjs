// 실행 기록 계산을 임시 저장소와 짧은 대화 기록으로 본다. 기록이 없거나 틀리면 배포가 막히거나 통계가 틀어진다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countTopics, readLists } from "./count-topics.mjs";

const SCRIPT = join(import.meta.dirname, "record-run.mjs");
const PUB = "2027-01-04T08:00:00+09:00"; // UTC 로 2027-01-03T23:00

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "record-run-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "data/runs"), { recursive: true });
  const git = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: dir });
  git("init", "-q");
  const put = (id, r) => writeFileSync(join(dir, `data/runs/${id}.json`), JSON.stringify({ week: id, started: PUB, published: PUB, tokens: {}, ...r }));
  // 호출 하나의 입력은 따로 적지 않으면 100만 토큰이다. Opus 5.5·5.6 이면 4달러다.
  const log = (session, calls) => writeFileSync(join(dir, `${session}.jsonl`), calls.map(([timestamp, model, input = 1e6], i) =>
    JSON.stringify({ timestamp, requestId: `r${i}`, message: { id: `m${i}`, model, usage: { input_tokens: input, output_tokens: 0 } } })).join("\n"));
  const run = (id, session, ...more) => {
    const p = spawnSync(process.execPath, [SCRIPT, id, ...more, "--transcript", join(dir, `${session}.jsonl`)], { cwd: dir, encoding: "utf8" });
    return { code: p.status, err: p.stderr, rec: p.status ? null : JSON.parse(readFileSync(join(dir, `data/runs/${id}.json`), "utf8")) };
  };
  return { dir, git, put, log, run };
}

test("실행 기록: 정가 표에 없는 새 모델은 같은 계열 정가로 세고, 모르는 계열이면 멈춘다", (t) => {
  const r = repo(t);
  r.log("s", [["2027-01-03T22:00:00Z", "claude-opus-9-9"]]);
  const a = r.run("2098-Q1", "s");
  assert.equal(a.rec.cost_usd, 4);
  assert.deepEqual(a.rec.price_as, { "claude-opus-9-9": "claude-opus-5-6" });
  assert.match(a.err, /정가가 PRICE 에 없어/);
  r.log("s", [["2027-01-03T22:00:00Z", "other-model"]]);
  assert.equal(r.run("2098-Q1", "s").code, 1);
});

test("실행 기록: --add 는 지난 판에 더하고, 같은 세션이 다시 돌려도 한 번만 더한다", (t) => {
  const r = repo(t);
  const ranking = { korea: [{ topic: "A", refs: ["2098-W01#korea-1"], rank: 1, judge: 1, why: "이유" }] };
  r.put("2098-Q1", { session: "old", cost_usd: 10, editions: 3, minutes: 30, ranking });
  r.git("add", "-A");
  r.git("commit", "-qm", "지난 판");
  r.log("new", [["2027-01-03T22:00:00Z", "claude-opus-5-6"]]);
  for (let i = 0; i < 2; i++) {
    const { rec } = r.run("2098-Q1", "new", "--add");
    assert.deepEqual([rec.cost_usd, rec.editions, rec.previous], [14, 4, { korea: [{ topic: "A", refs: ["2098-W01#korea-1"], rank: 1 }] }]);
  }
});

test("실행 기록: 한 세션이 두 발행물을 이어서 내면 앞 발행물의 몫을 빼고 센다", (t) => {
  const r = repo(t);
  r.put("2098-Q4", { session: "s", cost_usd: 4 });
  r.log("s", [["2027-01-03T22:00:00Z", "claude-opus-5-6"], ["2027-01-03T23:30:00Z", "claude-opus-5-6"]]);
  const { rec } = r.run("2098", "s");
  assert.equal(rec.cost_usd, 4);
  assert.equal(rec.started, "2027-01-04T08:30:00+09:00");
});

// 연간호의 표를 아무 말 없이 버렸다(2026-12-27 리허설).
test("실행 기록: 연간호의 순위 표를 담고, 없으면 알린다", (t) => {
  const r = repo(t);
  const dir = "/tmp/2098";
  assert.ok(!existsSync(dir), `${dir} 가 이미 있어 시험할 수 없다`);
  r.log("s", [["2027-01-03T22:00:00Z", "claude-opus-5-6"]]);
  assert.match(r.run("2098", "s").err, /순위 표를 남기지 않는다/);
  mkdirSync(dir);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ranking = { korea: [{ topic: "A", refs: ["2098-Q4#korea-1"], rank: 1 }] };
  writeFileSync(join(dir, "ranking.json"), JSON.stringify(ranking));
  assert.deepEqual(r.run("2098", "s").rec.ranking, ranking);
});

// 뽑은 이유를 나중에 확인할 수 있게 목록과 심사 기록을 함께 남긴다(사용자 2026-12-29).
test("실행 기록: 주간호의 헤드라인 목록을 묶고 심사한 쪽을 담는다", (t) => {
  const r = repo(t);
  const dir = "/tmp/2098-W01";
  assert.ok(!existsSync(dir), `${dir} 가 이미 있어 시험할 수 없다`);
  mkdirSync(dir);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  r.log("s", [["2026-01-03T22:00:00Z", "claude-opus-5-6"]]);
  for (const s of ["domestic", "front", "world", "tech", "ai"]) writeFileSync(join(dir, `${s}.md`), `# ${s}\n`);
  writeFileSync(join(dir, "aimedia.md"), "# aimedia\n\n### 2097-12-30 (월) · TechCrunch\n- OpenAI launches Sora app\n");
  writeFileSync(join(dir, "judge.json"), '{"by":"agent","count":1}');
  assert.match(r.run("2098-W01", "s").err, /data\/topics\/2098-W01\.json 가 없어 헤드라인 목록을 남기지 않는다/);
  const defs = [{ field: "ai", topic: "소라", pattern: "sora" }];
  mkdirSync(join(r.dir, "data/topics"));
  writeFileSync(join(r.dir, "data/topics/2098-W01.json"), JSON.stringify(defs));
  const { rec } = r.run("2098-W01", "s");
  assert.deepEqual([rec.headlines, rec.judge], [1, { by: "agent", count: 1 }]);
  assert.equal(countTopics(readLists(join(r.dir, "data/headlines/2098-W01.md.gz")), defs).result.ai[0].articles, 1);
});

// Haiku 5.5 는 한 호출의 입력이 10만 토큰을 넘으면 정가가 다섯 배다(2026-12-26 확인).
test("실행 기록: 입력이 길면 정가가 오르는 모델은 호출마다 갈라 센다", (t) => {
  const r = repo(t);
  r.log("s", [["2027-01-03T22:00:00Z", "claude-haiku-5-5"]]);
  assert.equal(r.run("2098-Q1", "s").rec.cost_usd, 0.5);
  r.log("s", [["2027-01-03T22:00:00Z", "claude-haiku-5-5", 1e5]]);
  assert.equal(r.run("2098-Q1", "s").rec.cost_usd, 0.01);
});
