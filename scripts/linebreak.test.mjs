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

test("한국어: % 와 ㎞ 같은 단위를 뒤의 조사와 붙인다", () => {
  assert.equal(keepKorean("60%를 넘은 61%였다. 25%, 3% 상승"), `60${nw("%를")} 넘은 61${nw("%였")}다. 25%, 3% 상승`);
  assert.equal(keepKorean("약 40㎞가 826만㎡ 규모"), `약 4${nw("0㎞가")} 826${nw("만㎡")} 규모`);
});

test("한국어: 물결표 앞뒤를 붙이고, 이어진 단위·가운뎃점까지 묶는다", () => {
  assert.equal(keepKorean("1인당 10만~60만 원"), `1인당 10${nw("만~6")}0만 원`);
  assert.equal(keepKorean("서울역~수서역 연결"), `서울${nw("역~수")}서역 연결`);
  assert.equal(keepKorean("3~4㎞를 40㎞~50㎞로"), `${nw("3~4㎞를")} 4${nw("0㎞~5")}${nw("0㎞로")}`);
  assert.equal(keepKorean("3~4·6월, 약 ~ 뒤"), `${nw("3~4·")}6월, 약 ~ 뒤`);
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
  assert.equal(keepKorean("'아르텍스(ARTEX)&#39;의"), `${nw("'아")}르텍${nw("스(")}ARTEX${nw(")&#39;의")}`);
  assert.equal(keepKorean("경보를 &#39;주의&#39;(2단계)로"), `경보를 ${nw("&#39;주")}${nw("의&#39;(")}2단계${nw(")로")}`);
  assert.equal(keepKorean("&quot;(현"), `${nw("&quot;(")}현`);
  assert.equal(keepKorean("AT&amp;T·삼성"), `AT&amp;${nw("T·")}삼성`);
});

test("한국어: 여는 따옴표는 뒤 글자와, 닫는 따옴표는 앞 글자·조사와 묶는다", () => {
  assert.equal(keepKorean("등 &#39;사법 3법&#39; 추진"), `등 ${nw("&#39;사")}법 3${nw("법&#39;")} 추진`);
  assert.equal(keepKorean("&#39;반대&#39;를 냈다"), `${nw("&#39;반")}${nw("대&#39;를")} 냈다`);
  assert.equal(keepKorean("그는 &quot;안 된다&quot;고 했다"), `그는 ${nw("&quot;안")} 된${nw("다&quot;고")} 했다`);
  assert.equal(keepKorean("&#39;주의&#39;(2단계)로"), `${nw("&#39;주")}${nw("의&#39;(")}2단계${nw(")로")}`);
  assert.equal(keepKorean("&#39;A&#39;."), `${nw("&#39;A&#39;")}.`);
  assert.equal(keepKorean("AT&amp;T 와 &lt;b&gt;"), "AT&amp;T 와 &lt;b&gt;");
});

test("한국어: 이어 붙은 따옴표와 한 글자 따옴표", () => {
  assert.equal(keepKorean("&#39;내란&#39;&quot;이라고"), `${nw("&#39;내")}${nw("란&#39;&quot;이")}라고`);
  assert.equal(keepKorean("장관은 &quot;&#39;이재명"), `장관은 ${nw("&quot;&#39;이")}재명`);
  assert.equal(keepKorean("&quot;덫&quot;이 됐다"), `${nw("&quot;덫&quot;이")} 됐다`);
});
