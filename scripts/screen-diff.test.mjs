import { test } from "node:test";
import assert from "node:assert/strict";
import { hunksOf, stripsOf } from "./screen-diff.mjs";

const rows = (n, from = 0) => Array.from({ length: n }, (_, i) => String(i + from));

test("늘어난 곳만 나오고, 아래로 밀린 곳은 나오지 않는다", () => {
  const a = rows(5000), b = [...a.slice(0, 1000), ...rows(30, 9000), ...a.slice(1000)];
  assert.deepEqual(hunksOf("1000a1001,1030\n", a, b), [{ a: [1000, 1000], b: [1000, 1030] }]);
});

test("가까운 곳은 묶고, 빈 줄이 한두 줄 달라진 것은 버린다", () => {
  const a = rows(5000), b = [...a];
  assert.deepEqual(hunksOf("100,110c100,110\n150c150\n4000d3999\n", a, b), [{ a: [99, 150], b: [99, 150] }, { a: [3999, 4000], b: [3999, 3999] }]);
  const blank = Array(100).fill("=1");
  assert.deepEqual(hunksOf("10d9\n", blank, blank.slice(1)), []);
  assert.equal(hunksOf("10,29d9\n", blank, blank.slice(20)).length, 1);
});

test("긴 곳은 여러 그림에 나눠 담고 끝까지 남긴다", () => {
  const images = stripsOf([{ a: [100, 9000], b: [100, 9400] }, { a: [9800, 9810], b: [10200, 10210] }], 12000, 12400);
  const all = images.flat();
  assert.ok(images.length >= 6 && images.every((im) => im.reduce((s, r) => s + r.h, 0) <= 1800));
  assert.equal(all[0].b[0], 40);
  for (let i = 1; i < all.length - 1; i++) assert.equal(all[i].b[0], all[i - 1].b[1]);
  assert.equal(all.at(-2).b[1], 9460);
  assert.deepEqual(all.at(-1), { a: [9740, 9870], b: [10140, 10270], h: 130 });
});
