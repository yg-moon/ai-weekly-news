// 헤드라인 수집기의 파싱 규칙을 짧은 HTML 조각으로 본다. 네트워크는 쓰지 않는다.
// 조각은 2026-10-08 받은 실제 쪽에서 줄였다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFront, parsePaper, parseYna, assertListing, wikiGroups, parseIndependent, parseCnn, uaArgs, bodyOf } from "./collect-headlines.mjs";

const brick = (page, links) => `
<div class="newspaper_brick_item _start_page">
  <h3><span class="page_notation"><em>${page}</em>면</span></h3>
  <ul class="newspaper_article_lst">${links
    .map(([href, t]) => `<li><a href="${href}" onclick="nclk(event,'pap.alist','','');" data-nlog-params="{&#034;rank&#034;:1}">
      <div class="newspaper_img_frame"><img src="x.jpg" alt="섬네일 이미지"></div>
      <div class="newspaper_txt_box"><strong>${t}</strong><p></p></div></a></li>`)
    .join("")}</ul>
</div>`;

test("지면 보기에서 A1면 기사만 꺼내고, 날짜가 다르거나 지면이 없으면 비운다", () => {
  const html = `<span>2026.09.29.화</span>` +
    brick("A1", [
      ["https://n.news.naver.com/article/newspaper/023/0004000950?date=20260929", "[단독] 포스코, 국내 첫 민간 원전 추진"],
      ["https://n.news.naver.com/article/newspaper/023/0004000944?date=20260929", "청년파산 30% 줄 때 &quot;노인파산&quot; 급증"],
    ]) +
    brick("A2", [["https://n.news.naver.com/article/newspaper/023/1?date=20260929", "2면 기사"]]);
  assert.deepEqual(parseFront(html, "20260929"), [
    { title: "[단독] 포스코, 국내 첫 민간 원전 추진", url: "https://n.news.naver.com/article/newspaper/023/0004000950" },
    { title: '청년파산 30% 줄 때 "노인파산" 급증', url: "https://n.news.naver.com/article/newspaper/023/0004000944" },
  ]);
  assert.deepEqual(parsePaper(html, "20260929").map((p) => [p.page, p.items.length]), [["A1", 2], ["A2", 1]]);
  assert.deepEqual(parsePaper(html, "20260930"), []);
  assert.deepEqual(parseFront(html, "20260930"), []);
  assert.deepEqual(parseFront(`<span>2026.10.04.일</span><div>지면이 없습니다</div>`, "20261004"), []);
});

test("연합 주요뉴스 이력에서 제목과 기사 주소를 꺼내고 같은 기사는 한 번만 둔다", () => {
  const item = (id, t) => `<li><figure><a href="https://www.yna.co.kr/view/${id}?section=society/all" class="img"></a></figure>
<strong class="tit-wrap">
<a href="https://www.yna.co.kr/view/${id}?section=society/all" class="tit-news">
<span class="title01">${t}</span>
</a>
</strong></li>`;
  const html = item("AKR20260926044900004", "&apos;막바지 귀경행렬&apos; 부산→서울 5시간") +
    item("AKR20260926000100001", "추석 연휴 사흘째") +
    item("AKR20260926044900004", "&apos;막바지 귀경행렬&apos; 부산→서울 5시간");
  assert.deepEqual(parseYna(html), [
    { title: "'막바지 귀경행렬' 부산→서울 5시간", url: "https://www.yna.co.kr/view/AKR20260926044900004" },
    { title: "추석 연휴 사흘째", url: "https://www.yna.co.kr/view/AKR20260926000100001" },
  ]);
});

test("응답이 200 이어도 기사 목록이 없으면 받지 못한 것으로 본다", () => {
  // 2026-11-09 The Guardian 이 200 으로 돌려준 봇 확인 페이지에서 줄였다.
  const challenge = "<!doctype html><html><head><title>Client Challenge</title></head><body><noscript>JavaScript is disabled in your browser.</noscript></body></html>";
  assert.throws(() => assertListing(challenge, '<h2 class="title">', "날짜 목록"), /기사 목록이 없다/);
  assert.equal(assertListing('<h2 class="title"><a href="x">t</a></h2>', '<h2 class="title">', "날짜 목록").length > 0, true);
});

test("위키 날짜 페이지에서 사안을 못 읽으면 한 번 더 받고, 그래도 없으면 실패로 본다", () => {
  const g = [{ group: "Armed conflicts and attacks", items: [{ title: "x".repeat(30), url: "" }] }];
  let n = 0;
  assert.deepEqual(wikiGroups("2026-11-18", () => (++n === 1 ? [] : g)), g);
  assert.equal(n, 2);
  n = 0;
  assert.deepEqual(wikiGroups("2026-11-18", () => (++n, g)), g);
  assert.equal(n, 1);
  assert.throws(() => wikiGroups("2026-11-18", () => []), /사안을 읽지 못했다/);
});

test("Independent 사이트맵에서 해외·경제·통신 기사만 꺼내고 날짜는 KST 로 센다", () => {
  // 2026-09-16 일별 사이트맵에서 줄였다.
  const url = (path, lastmod) => `    <url>
        <loc>https://www.independent.co.uk/${path}</loc>
        <lastmod>${lastmod}</lastmod>
    </url>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${url("news/world/americas/us-politics/fed-interest-rate-decision-announcement-trump-b3051444.html", "2026-09-16T18:30:00+00:00")}
${url("news/business/bank-of-england-interest-rates-decision-inflation-b3051730.html", "2026-09-16T09:00:00+00:00")}
${url("news/fed-asian-wall-street-hong-kong-brent-crude-b3050923.html", "2026-09-16T02:10:00+00:00")}
${url("news/uk/home-news/cosmetic-procedures-body-dysmorphia-bdd-ocd-b3051359.html", "2026-09-16T23:27:41+00:00")}
${url("bulletin/news/federal-reserve-interest-rate-decision-fed-b3051459.html", "2026-09-16T18:00:00+00:00")}
${url("sport/football/arsenal-b3051000.html", "2026-09-16T12:00:00+00:00")}
</urlset>`;
  assert.deepEqual(parseIndependent(xml), [
    {
      title: "fed interest rate decision announcement trump",
      url: "https://www.independent.co.uk/news/world/americas/us-politics/fed-interest-rate-decision-announcement-trump-b3051444.html",
      day: "2026-09-17",
    },
    {
      title: "bank of england interest rates decision inflation",
      url: "https://www.independent.co.uk/news/business/bank-of-england-interest-rates-decision-inflation-b3051730.html",
      day: "2026-09-16",
    },
    {
      title: "fed asian wall street hong kong brent crude",
      url: "https://www.independent.co.uk/news/fed-asian-wall-street-hong-kong-brent-crude-b3050923.html",
      day: "2026-09-16",
    },
  ]);
  assert.deepEqual(parseIndependent("<!doctype html><title>Client Challenge</title>"), []);
});

test("CNN 사이트맵에서 기사 주소와 발행일을 꺼낸다", () => {
  // 2026-12 해외 사이트맵에서 줄였다.
  const xml = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
   <url>
      <loc>https://www.cnn.com/2026/12/15/europe/russia-ukraine-prisoner-swap-intl</loc>
      <lastmod>2026-12-16T01:00:00+00:00</lastmod>
      <image:image><image:loc>https://media.cnn.com/api/v1/images/stellar/prod/2026/12/15/a.jpg</image:loc></image:image>
   </url>
   <url><loc>https://www.cnn.com/world</loc></url>
</urlset>`;
  assert.deepEqual(parseCnn(xml), [
    { title: "russia ukraine prisoner swap intl", url: "https://www.cnn.com/2026/12/15/europe/russia-ukraine-prisoner-swap-intl", day: "2026-12-15" },
  ]);
});

test("Hacker News 에는 브라우저 UA 를 붙이지 않는다", () => {
  assert.deepEqual(uaArgs("https://news.ycombinator.com/front?day=2026-12-21"), []);
  assert.equal(uaArgs("https://www.cnn.com/sitemap/article/world/2026/12.xml")[0], "-A");
});

test("요청이 몰려 거절된 응답은 길어도 본문으로 받지 않는다", () => {
  const res = (body, code) => Buffer.from(`${body}\n${code}`);
  assert.equal(bodyOf(res("a".repeat(3000), 200), 3000).toString(), "a".repeat(3000));
  assert.throws(() => bodyOf(res("a".repeat(3356), 429), 3000), (e) => /HTTP 429/.test(e.message) && e.wait);
  assert.throws(() => bodyOf(res("a".repeat(3356), 503), 3000), /HTTP 503/);
  assert.throws(() => bodyOf(res("a", 200), 3000), /응답이 짧다 \(1B\)/);
  assert.throws(() => bodyOf(Buffer.alloc(0), 3000), /응답이 짧다/);
});
