// 수치 검사가 못 받은 원문을 "못 찾음" 으로 세지 않는지 받아 둔 원문(--cache)으로 본다. 네트워크를 쓰지 않는다.
// 읽는 규칙(표기·반올림)은 figures.test.mjs 가 본다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// pages: 주소마다 원문 글. null 이면 받지 못한 원문이다.
function check(t, pages) {
  const dir = mkdtempSync(join(tmpdir(), "check-figures-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [url, text] of Object.entries(pages))
    writeFileSync(join(dir, createHash("sha1").update(url).digest("hex") + ".json"), JSON.stringify(text === null
      ? { ok: false, why: "시간 초과" } : { ok: true, text: `${text} ${"다른 문장이 이어진다. ".repeat(60)}`, body: null }));
  const md = join(dir, "2098-W01.md");
  writeFileSync(md, `## 국내\n\n### 1. 제목\n\n- **날짜**: 1월 1일(수)\n- **출처**: ${Object.keys(pages).map((u) => `[매체](${u})`).join(" · ")}\n\n찬성은 37% 였고 반대는 58% 였다.\n`);
  return spawnSync(process.execPath, [join(import.meta.dirname, "check-figures.mjs"), "--cache", dir, md], { encoding: "utf8" }).stdout;
}
const A = "https://a.example/1", B = "https://b.example/2";

test("수치 검사: 원문을 다 받았으면 없는 수치는 못 찾음이다", (t) => {
  const out = check(t, { [A]: "찬성 37%", [B]: "여론조사" });
  assert.match(out, /못 찾음 1개.*확인 못 함 0개/);
  assert.match(out, /58%/);
});

test("수치 검사: 일부를 못 받았으면 확인 못 함으로 세고 못 받은 주소를 낸다", (t) => {
  const out = check(t, { [A]: "찬성 37%", [B]: null });
  assert.match(out, /못 찾음 0개.*확인 못 함 1개/);
  assert.match(out, /58%.*못 받은 원문에 있을 수 있음/);
  assert.match(out, new RegExp(`못 받은 원문 — ${B}.*시간 초과`));
});

test("수치 검사: 하나도 못 받은 항목은 수치를 모두 확인 못 함으로 센다", (t) => {
  assert.match(check(t, { [A]: null, [B]: null }), /못 찾음 0개.*확인 못 함 2개/);
});
