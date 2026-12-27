// 후보 빈도 세기. 영어는 고유명사만 세지만, 주소에서 뽑은 소문자 제목(CNN, The Independent)은 낱말을 모두 센다.
// 2026-W52 리허설에서 CNN 목록이 "측정할 것이 없다"로 끝난 것을 보고 더했다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const rank = (lines) => {
  const file = join(mkdtempSync(join(tmpdir(), "rank-")), "list.md");
  writeFileSync(file, lines.map((l) => `- ${l}\n`).join(""));
  const r = spawnSync("node", [new URL("rank-topics.mjs", import.meta.url).pathname, file], { encoding: "utf8" });
  return { status: r.status, count: Object.fromEntries([...r.stdout.matchAll(/^\s*(\d+)  (\S+)/gm)].map((m) => [m[2], +m[1]])) };
};

test("소문자 제목은 낱말을 모두 세고, 판 표시와 흔한 말은 뺀다", () => {
  const { status, count } = rank(["eisenkot trump meeting intl", "trump library sale intl"]);
  assert.equal(status, 0);
  assert.deepEqual([count.trump, count.library, count.intl], [2, 1, undefined]);
});

test("보통 제목은 고유명사만 센다", () => {
  const { count } = rank(["Trump signs chip bill", "Senate passes chip bill"]);
  assert.deepEqual([count.Trump, count.Senate, count.chip], [1, 1, undefined]);
});

test("셀 것이 없으면 실패로 끝난다", () => assert.equal(rank([]).status, 2));
