// 저장소 문서(README·docs·experiments 등)가 GitHub 에서 취소선으로 깨지지 않는지 본다.
// GFM 은 한 문단에서 물결표 두 개 사이를 취소선으로 바꾸는데, 한국어는 범위를 "15~40분" 처럼
// 물결표로 쓴다. README 의 "15~40분, $6~9" 에 줄이 그어졌다(2026-12-12). 발행물(content/)은
// build.mjs 가 취소선을 끄고 렌더링하므로 보지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const docs = execFileSync("git", ["ls-files", "*.md"], { cwd: ROOT, encoding: "utf8" })
  .split("\n").filter((f) => f && !f.startsWith("content/"));

test("저장소 문서에 취소선으로 바뀌는 물결표가 없다", () => {
  const marked = new Marked();
  const bad = [];
  for (const f of docs) {
    marked.walkTokens(marked.lexer(readFileSync(new URL(f, `file://${ROOT}`), "utf8")), (t) => {
      if (t.type === "del") bad.push(`${f}: ${t.raw.slice(0, 40)}`);
    });
  }
  assert.deepEqual(bad, [], "범위를 뜻하는 물결표는 앞의 것을 \\~ 로 쓴다");
});
