import { test } from "node:test";
import assert from "node:assert/strict";
import { yearNote } from "./year-note.mjs";

const ids = (year, ...qs) => qs.map((q) => `${year}-Q${q}`);

test("1분기가 없는 해는 연간호에 빠진 분기를 적는다", () => {
  const have = [...ids(2026, 2, 3, 4), ...ids(2027, 1)];
  assert.equal(yearNote("2026", have, "ko"), "2026년 2~4분기 분기호를 바탕으로 정리했습니다. 1분기는 포함하지 않습니다.");
  assert.equal(yearNote("2026", have, "en"), "Covers Q2–Q4 of 2026. Q1 is not included.");
});

test("떨어져 있는 분기는 하나씩 적는다", () => {
  assert.equal(yearNote("2028", ids(2028, 1, 3), "ko"), "2028년 1·3분기 분기호를 바탕으로 정리했습니다. 2·4분기는 포함하지 않습니다.");
  assert.equal(yearNote("2028", ids(2028, 1, 3), "en"), "Covers Q1 and Q3 of 2028. Q2 and Q4 are not included.");
});

test("분기호가 네 개 다 있으면 적지 않는다", () => {
  for (const lang of ["ko", "en"]) assert.equal(yearNote("2027", ids(2027, 1, 2, 3, 4), lang), "");
});
