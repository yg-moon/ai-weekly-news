// 본문 줄바꿈 보정. 브라우저가 낱말 중간에서 줄을 바꾸는 자리를 짧은 nowrap span(.nw)으로 막는다.
// 태그 밖 글자만 고치고, 글자 자체는 바꾸지 않아 복사·검색에 영향이 없다. build.mjs 가 쓴다.

// 영문판에서 대문자로 시작하는 하이픈 낱말을 줄 끝에서 자르지 않는다. 한국 이름의
// 붙임표에서 줄이 바뀌면 "Lee Jae-" 와 "myung" 이 갈린다.
export const keepNames = (html) => textOnly(html, (t) => t.replace(/\b([A-Z][a-z]+-[a-z]+)\b/g, '<span class="nw">$1</span>'));

// 한국어판에서 띄어쓰기 없는 어절 안의 문장부호 경계를 끊지 않는다. word-break:keep-all 은
// 한글 글자 사이만 막고, 여는 괄호 앞·닫는 괄호와 조사 사이·가운뎃점 앞의 줄바꿈 기회는 남긴다.
// "혐의⏎(일반이적 등)", "(UKMTO)⏎는", "아마존⏎·애플" 처럼 끊겼다(2026-12-07 사용자 보고).
// 경계 양쪽 두 글자만 감싸 아무리 좁아도 넘치지 않는다. 가운뎃점 뒤는 감싸지 않는다.
// 긴 나열("아마존·애플·구글·마이크로소프트·OpenAI")은 가운뎃점 뒤에서 끊겨야 좁은 화면에 들어간다.
// 따옴표 경계는 브라우저가 이미 끊지 않아(W45~W49 측정) 다루지 않는다.
const KO_JOIN = /[^\s(]\(|\)[^\s.,:;!?)\]]|[^\s·]·/gu;
export const keepKorean = (html) => textOnly(html, (t) => t.replace(KO_JOIN, '<span class="nw">$&</span>'));

const textOnly = (html, fix) => html.split(/(<[^>]+>)/).map((t) => (t.startsWith("<") ? t : fix(t))).join("");
