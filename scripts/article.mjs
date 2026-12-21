// 기사 HTML 에서 발행일·제목·본문 텍스트를 뽑는다. read-article.mjs 와 check-figures.mjs 가 함께 쓴다.

import { execFile } from "node:child_process";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

const DATE_KEYS = ["article:published_time", "datePublished", "pubdate", "date"];

function metaDate(html) {
  for (const key of DATE_KEYS) {
    const re = new RegExp(
      `<meta[^>]+(?:property|name|itemprop)=["']${key}["'][^>]+content=["']([^"']+)`,
      "i"
    );
    const m = html.match(re);
    if (m) return m[1];
  }
  const ld = html.match(/"datePublished"\s*:\s*"([^"]+)"/);
  if (ld) return ld[1];
  // 네이버 뉴스는 메타 태그 없이 본문 위 입력 시각에만 적는다(KST).
  const naver = html.match(/data-date-time="([^"]+)"/);
  return naver ? `${naver[1]} KST` : null;
}

function strip(s) {
  return s
    .replace(/<\/(p|div|li|h[1-6]|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

// 문단 태그만 모은다. <article> 이 없거나 비어 있는 사이트도 본문이 잡힌다.
// 문서 전체를 훑으면 메뉴와 안내 문구에 묻혀 본문이 잘려 나간다.
function paragraphs(html) {
  const seen = new Set();
  for (const m of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const t = strip(m[1]);
    if (t.length > 60) seen.add(t);
  }
  return [...seen].join("\n");
}

const chrome = (html) =>
  html.replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");

// 기사 본문만 뽑는다. 페이지 전체로 되돌아가지 않는다. 네이버는 #dic_area 가 본문이다.
// 관련기사 제목과 "많이 본 뉴스" 는 다른 기사이고 받을 때마다 바뀌어서, 본문과 섞이면 그 기사에 없는 사실을
// 본문에서 읽은 것처럼 쓰게 된다.
const NAVER_BODY = /<article[^>]*id=["']dic_area["'][^>]*>([\s\S]*?)<\/article>/i;
function body(html) {
  const naver = html.match(NAVER_BODY);
  if (naver) return strip(naver[1]);
  const base = chrome(html);
  const article = base.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const scoped = article ? strip(article[1]) : "";
  const paras = paragraphs(base);
  return paras.length > scoped.length ? paras : scoped;
}

function text(html) {
  // 네이버는 짧은 기사도 본문만 쓴다. 아래 1200자 기준에 걸리면 관련기사까지 든 페이지 전체가 나온다.
  if (NAVER_BODY.test(html)) {
    const b = body(html);
    if (b.length > 200) return b;
  }
  const base = chrome(html);
  const article = base.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const scoped = article ? strip(article[1]) : "";
  const paras = paragraphs(base);
  const best = paras.length > scoped.length ? paras : scoped;
  // 둘 다 빈약하면 문서 전체로 되돌린다. 기준을 낮게 잡으면 본문 대신
  // 안내 문구 몇 줄만 잡고 멈춘다.
  return best.length > 1200 ? best : strip(base);
}

// Node 의 fetch 는 일부 언론사 호스트에서 403 을 받는다. curl 로 받는다.
export function fetchArticle(url) {
  return new Promise((resolve, reject) => {
    execFile(
      "curl",
      ["-sSL", "-m", "25", "-A", UA, "-H", "Accept-Language: ko-KR,ko;q=0.9,en;q=0.8", url],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
      (err, buf, stderr) => {
        if (err) return reject(new Error(stderr.toString().trim().split("\n")[0] || err.message));
        if (buf.length < 2000) return reject(new Error(`응답이 짧다 (${buf.length}B)`));
        // EUC-KR 로 내려주는 매체가 있어 charset 을 보고 디코딩한다.
        const head = buf.subarray(0, 4000).toString("latin1");
        const cs = head.match(/charset=["']?([\w-]+)/i);
        const enc = cs && /euc-kr|ks_c_5601|cp949/i.test(cs[1]) ? "euc-kr" : "utf-8";
        const html = new TextDecoder(enc).decode(buf);
        const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        // body 는 기사 본문만, all 은 메뉴 등을 뺀 페이지 글자 전부다(관련기사 제목 포함). 본문 추출은 목록·표
        // 안의 문장을 놓치기도 해서 all 도 함께 낸다.
        resolve({ date: metaDate(html), title: title ? title[1].trim() : null, text: text(html), body: body(html), all: strip(chrome(html)) });
      }
    );
  });
}
