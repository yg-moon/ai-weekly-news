import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { changedPages } from "./site-tools.mjs";

const site = (pages) => {
  const dir = mkdtempSync(join(tmpdir(), "site-"));
  for (const [path, body] of Object.entries(pages)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), body); }
  return dir;
};
const page = (body, { css = "a{}", at = "1", head = "머리말" } = {}) => `<html><style>${css}</style><header>${head}</header><main><p>${body}</p></main><p class="updated">${at}</p>`;
const weeks = (over = {}, opt) => Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`week/W${n}/index.html`, page(over[n] ?? `글 ${n}`, opt)]));

test("원고를 고친 페이지와 딸려 바뀐 페이지를 모두 찾는다", () => {
  const before = site({ ...weeks(), "stats/index.html": page("44개"), "old/index.html": page("x"), "version.json": "1" });
  const after = site({ ...weeks({ 2: "고친 글" }), "stats/index.html": page("45개"), "new/index.html": page("y"), "google1.html": "확인", "version.json": "2" });
  assert.deepEqual(changedPages(before, after), { pages: ["new/", "stats/", "week/W2/"], same: 0, removed: ["old/"] });
});

test("스타일과 업데이트 시각만 다르면 같은 페이지다", () => {
  assert.deepEqual(changedPages(site(weeks()), site(weeks({}, { css: "b{}", at: "2" }))).pages, []);
});

test("모든 페이지가 똑같이 바뀌면 세 쪽만 고르고, 따로 바뀐 페이지는 빠뜨리지 않는다", () => {
  const r = changedPages(site(weeks()), site(weeks({ 5: "고친 글" }, { head: "새 머리말" })));
  assert.deepEqual(r, { pages: ["week/W1/", "week/W2/", "week/W3/", "week/W5/"], same: 1, removed: [] });
});
