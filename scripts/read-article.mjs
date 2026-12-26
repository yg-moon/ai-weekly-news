// 기사 URL에서 발행일과 본문 텍스트를 뽑는다.
// 검색 요약 대신 원문을 대조하기 위한 도구다. RUNBOOK_WEEKLY 3절 참고.
//
//   node scripts/read-article.mjs <URL> [URL...]
//   node scripts/read-article.mjs --from 15000 <URL>    # 앞서 잘린 글을 그 자리부터 이어 본다

import { fetchArticle } from "./article.mjs";

const urls = process.argv.slice(2);
const at = urls.indexOf("--from");
const from = at < 0 ? 0 : Number(urls.splice(at, 2)[1]);
if (!urls.length || !Number.isInteger(from) || from < 0) {
  console.error("usage: node scripts/read-article.mjs [--from <글자 수>] <URL> [URL...]");
  process.exit(1);
}

// 4,000자에서 말없이 자르던 때에는 해외·AI 원문의 절반이 뒷부분을 잃었다(2026-12-23). 실시간 중계처럼
// 아주 긴 글만 자르고, 잘랐으면 이어 볼 명령을 낸다.
const MAX = 15000;
const show = (t) => {
  const end = from + MAX;
  const note = t.length > end ? `\n(전체 ${t.length}자 가운데 ${end}자까지 보였다. 뒷부분은 보지 못한 것이다. --from ${end} 을 붙이면 이어 본다)` : "";
  return t.slice(from, end) + note;
};

let failed = 0;
for (const url of urls) {
  console.log("=".repeat(80));
  console.log("URL   " + url);
  try {
    const a = await fetchArticle(url);
    console.log("DATE  " + (a.date ?? "(발행일 메타태그 없음 — 본문에서 확인할 것)"));
    console.log("TITLE " + (a.title ?? "(없음)"));
    console.log("-".repeat(80));
    // 본문만 보인다. 본문을 가려내지 못한 페이지만 전체를 보이고 그렇다고 밝힌다. 관련기사 제목과
    // "많이 본 뉴스" 는 다른 기사라 사실의 근거가 아니다(RUNBOOK_WEEKLY 3절).
    if (a.body.length > 200) console.log(show(a.body));
    else console.log("(본문을 가려내지 못해 페이지 전체를 보인다. 관련기사·메뉴가 섞여 있다)\n" + show(a.text));
  } catch (e) {
    failed++;
    console.log(`FAIL  ${e.message} — 원문을 받을 수 없으면 이 매체는 쓰지 않는다`);
  }
}
process.exit(failed && failed === urls.length ? 1 : 0);
