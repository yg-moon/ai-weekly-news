import { test } from "node:test";
import assert from "node:assert/strict";
import { ITEMS, finishProblems, manuscriptsOf } from "./check-finish.mjs";

const weeks = (n) => Array.from({ length: n }, (_, i) => `content/week/2026-W${i + 20}.md`);
const body = (over = {}) => `고친 내용.\n\n## 마무리 점검\n\n${ITEMS.map((n) => over[n] ?? `- [x] **${n}**: 고친 문장 431곳을 모두 읽었다`).filter(Boolean).join("\n")}\n\n## 검사\n\n- 통과`;

test("한국어판과 영문판은 한 원고로 세고, 원고가 아닌 파일은 세지 않는다", () => {
  assert.deepEqual(manuscriptsOf(["content/week/2026-W14.md", "content/en/week/2026-W14.md", "content/quarter/2026-Q2.md", "docs/QNA.md", "content/about.md", ""]), ["quarter/2026-Q2", "week/2026-W14"]);
});

test("발행처럼 원고를 적게 고친 PR 은 본문을 보지 않는다", () => {
  assert.deepEqual(finishProblems(["content/week/2026-W53.md", "content/quarter/2026-Q4.md", "content/year/2026.md", "data/runs/2026-W53.json"], ""), []);
  assert.deepEqual(finishProblems(weeks(4), undefined), []);
});

test("원고를 5개 이상 고쳤으면 네 항목의 결과가 모두 있어야 한다", () => {
  assert.deepEqual(finishProblems(weeks(5), body()), []);
  assert.deepEqual(finishProblems(weeks(5), body({ "남은 것": "- [x] **남은 것**: 없음" }).replace(/\n/g, "\r\n")), []);
  assert.match(finishProblems(weeks(5), "고친 내용.").join(), /마무리 점검" 이 없다/);
  assert.match(finishProblems(weeks(5), null).join(), /마무리 점검" 이 없다/);
  assert.match(finishProblems(weeks(5), body({ 화면: "- [ ] **화면**: 아직 앞부분만 봤다. 뒤는 남았다" })).join(), /"화면" 을 끝냈다는 표시/);
  assert.match(finishProblems(weeks(5), body({ "다른 곳": "" })).join(), /"다른 곳" 항목이 없다/);
  assert.match(finishProblems(weeks(5), body({ 글: "- [x] **글**:" })).join(), /"글" 의 결과가 없다/);
  assert.equal(finishProblems(weeks(5), `<!-- ${body()} -->`).length, 1);
});
