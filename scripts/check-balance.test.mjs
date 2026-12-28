import { test } from "node:test";
import assert from "node:assert/strict";
import { balance } from "./check-balance.mjs";

const issue = (...items) =>
  `\n## 국내\n\n${items.map((names, i) => `### ${i + 1}. 사안\n\n- **출처**: ${names.map((n) => `[${n}](https://example.com)`).join(" / ")}\n`).join("\n")}\n## 해외\n`;
const even = ["조선일보", "한겨레"], none = ["KBS"];

test("두 쪽을 같은 수로 인용한 분기는 기준 안이다", () => {
  const b = balance([issue(even, even, none), issue(["동아일보", "경향신문"])]);
  assert.deepEqual([b.items, b.right, b.left, b.oneSided, b.tilted], [4, 3, 3, 0, []]);
  assert.equal(b.papers["한겨레"], 2);
  assert.deepEqual(balance([]).tilted, []);
});

test("인용이 한쪽으로 몰리거나 한쪽만 인용한 항목이 많으면 찾아낸다", () => {
  assert.deepEqual(balance([issue(["조선일보", "동아일보", "한겨레"])]).tilted, ["보수 신문이 두 쪽 인용의 66.7% (기준 55%)"]);
  // 합계는 같아도 항목마다 한쪽씩이면 걸린다.
  assert.deepEqual(balance([issue(["조선일보"], ["한겨레"], even)]).tilted, ["한쪽 신문만 인용한 항목이 66.7% (기준 20%)"]);
});
