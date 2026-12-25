// 본문 줄바꿈 보정. 브라우저가 낱말 중간에서 줄을 바꾸는 자리를 짧은 nowrap span(.nw)으로 막는다.
// 태그 밖 글자만 고치고, 글자 자체는 바꾸지 않아 복사·검색에 영향이 없다. build.mjs 가 쓴다.

// 영문판에서 대문자로 시작하는 하이픈 낱말을 줄 끝에서 자르지 않는다. 한국 이름의
// 붙임표에서 줄이 바뀌면 "Lee Jae-" 와 "myung" 이 갈린다.
export const keepNames = (html) => textOnly(html, (t) => t.replace(/\b([A-Z][a-z]+-[a-z]+)\b/g, '<span class="nw">$1</span>'));

// 한국어판에서 띄어쓰기 없는 어절 안의 문장부호 경계를 끊지 않는다. word-break:keep-all 은
// 한글 글자 사이만 막고, 여는 괄호 앞·닫는 괄호와 조사 사이·가운뎃점 앞·물결표 앞뒤·%나 ㎞ 와 조사 사이의 줄바꿈 기회는 남긴다.
// "혐의⏎(일반이적 등)", "(UKMTO)⏎는", "아마존⏎·애플" 처럼 끊겼다(2026-12-07 사용자 보고).
// "60%⏎를", "40⏎㎞가"(2026-12-24 점검), "10만⏎~60만"(2026-12-25 점검)도 같다.
// 경계에 닿은 글자만 감싸 아무리 좁아도 넘치지 않는다. 가운뎃점 뒤는 감싸지 않는다.
// 긴 나열("아마존·애플·구글·마이크로소프트·OpenAI")은 가운뎃점 뒤에서 끊겨야 좁은 화면에 들어간다.
// 따옴표 경계는 아래 quotes 가 따로 묶는다.
const joined = (a, b) => !/\s/.test(a + b) && (
  (b === "(" && a !== "(") || (a === ")" && !/[.,:;!?)\]]/.test(b)) || (b === "·" && a !== "·") || a === "~" || b === "~" ||
  (/[㎀-㏟]/.test(b) && a !== "(") || (/[%㎀-㏟]/.test(a) && /[가-힣]/.test(b)));
export const keepKorean = (html) => textOnly(quotes(html), (t) => {
  const u = [...t];
  let out = "";
  for (let s = 0, e = 0; s < u.length; s = ++e) {
    while (e + 1 < u.length && joined(u[e], u[e + 1])) e++;
    const run = u.slice(s, e + 1).join("");
    out += e > s ? `<span class="nw">${run}</span>` : run;
  }
  return out;
});

// 따옴표. 원고의 곧은 따옴표는 marked 가 &#39; &quot; 로 바꾼다. 여는 따옴표는 뒤 글자와, 닫는 따옴표는
// 앞 글자와(뒤에 조사가 붙으면 조사까지) 묶는다. 폰 브라우저에서 따옴표가 줄 끝에 홀로 남았다
// (2026-12-07 사용자 보고, W49). 데스크톱 Chromium 에서는 재현되지 않았다.
// 문자 참조는 한 글자로 센다. 따옴표가 아닌 참조(&amp; 등)는 묶지 않는다.
const QUOTE = new Set(["&#39;", "&quot;", "'", '"', "‘", "’", "“", "”"]);
const quotes = (html) => html.split(/(<[^>]+>)/).map((t) => {
  if (t.startsWith("<")) return t;
  const u = t.match(/&#?\w+;|[\s\S]/gu) || [];
  const word = (x) => x !== undefined && !/^\s$/.test(x) && !QUOTE.has(x) && !(x.length > 1);
  // 이어 붙은 따옴표("'이재명, '내란'"이라고)는 한 덩어리로 본다. 겹치는 묶음은 하나로 합친다("덫"이).
  const ranges = [];
  for (let s = 0; s < u.length; s++) {
    if (!QUOTE.has(u[s])) continue;
    let e = s;
    while (QUOTE.has(u[e + 1])) e++;
    const prev = u[s - 1], next = u[e + 1];
    if ((prev === undefined || /^[\s(]$/.test(prev)) && word(next)) ranges.push([s, e + 1]);
    else if (word(prev)) ranges.push([s - 1, word(next) && !/^[.,:;!?)\]]$/.test(next) ? e + 1 : e]);
    s = e;
  }
  const merged = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  let out = "", at = 0;
  for (const [a, b] of merged) {
    out += u.slice(at, a).join("") + '<span class="nw">' + u.slice(a, b + 1).join("") + "</span>";
    at = b + 1;
  }
  return out + u.slice(at).join("");
}).join("");

// 태그와 문자 참조(&#39; &quot; 등)는 통째로 건너뛴다. 참조 중간을 span 으로 자르면 화면에
// "(ARTEX)&#39;의" 처럼 참조가 글자로 드러났다(PR #1 리뷰, 2026-12-07).
const textOnly = (html, fix) => html.split(/(<[^>]+>|&#?\w+;)/).map((t) => (/^[<&]/.test(t) ? t : fix(t))).join("");
