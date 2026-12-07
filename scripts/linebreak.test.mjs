import { test } from "node:test";
import assert from "node:assert/strict";
import { keepNames, keepKorean } from "./linebreak.mjs";

const nw = (s) => `<span class="nw">${s}</span>`;

test("한국어: 여는 괄호 앞과 닫는 괄호 뒤 조사를 붙인다", () => {
  assert.equal(keepKorean("혐의(일반이적 등)로"), `혐${nw("의(")}일반이적 등${nw(")로")}`);
  assert.equal(keepKorean("김건학(35)이"), `김건${nw("학(")}35${nw(")이")}`);
});

test("한국어: 가운뎃점은 앞만 붙이고 뒤는 끊을 수 있게 둔다", () => {
  assert.equal(keepKorean("아마존·애플·구글"), `아마${nw("존·")}애${nw("플·")}구글`);
  assert.equal(keepKorean("(EEA)·영국"), `(EEA${nw(")·")}영국`);
});

test("한국어: 띄어 쓴 괄호, 마침표·쉼표 앞 닫는 괄호는 그대로 둔다", () => {
  assert.equal(keepKorean("BBC (Wikipedia)"), "BBC (Wikipedia)");
  assert.equal(keepKorean("(35). 그리고 (1), 둘"), "(35). 그리고 (1), 둘");
});

test("태그 안은 고치지 않는다", () => {
  const html = '<a href="https://x.com/a(b)c" title="가·나">링크</a>';
  assert.equal(keepKorean(html), html);
  assert.equal(keepNames('<p data-x="Lee Jae-myung">Lee Jae-myung</p>'), `<p data-x="Lee Jae-myung">Lee ${nw("Jae-myung")}</p>`);
});

test("문자 참조는 자르지 않는다", () => {
  assert.equal(keepKorean("'아르텍스(ARTEX)&#39;의"), `'아르텍${nw("스(")}ARTEX)&#39;의`);
  assert.equal(keepKorean("경보를 &#39;주의&#39;(2단계)로"), `경보를 &#39;주의&#39;(2단계${nw(")로")}`);
  assert.equal(keepKorean("&quot;(현"), "&quot;(현");
  assert.equal(keepKorean("AT&amp;T·삼성"), `AT&amp;${nw("T·")}삼성`);
});
