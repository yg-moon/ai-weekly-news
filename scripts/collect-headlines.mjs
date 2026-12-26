// 대상 주의 헤드라인을 날짜별로 모은다. 키워드를 넣지 않는 것이 핵심이다.
// 검색으로 후보를 찾으면 검색어가 결과를 정하므로, 후보 풀은 이 목록에서 시작한다.
// RUNBOOK_WEEKLY 2절 참고.
//
//   node scripts/collect-headlines.mjs 2026-08-31 2026-09-06 [domestic|front|world|tech|ai|aimedia|cnn] [--papers <파일>]
//
// domestic  네이버 뉴스 랭킹 — 날짜별·언론사별 많이 본 기사
// front     10개 일간지 A1면 — 대상 주 화요일 ~ 다음 주 월요일 신문. 신문 없는 날은 연합 주요뉴스로 메운다
//           --papers 를 주면 같은 응답에 든 모든 면의 제목을 그 파일에 쓴다. 해외 보도량을 센다(요청은 늘지 않는다)
// world     Wikipedia Portal:Current events(날짜별, 인용 URL 포함)와 The Independent 일별 사이트맵(해외·경제)
// tech      Hacker News 프런트 페이지 — 날짜별 기술 화제
// ai        AI 연구소·기업 뉴스룸 1차 출처
// aimedia   TechCrunch·The Verge 날짜별 AI 기사 — AI 의 보도량을 센다
// cnn       CNN 해외·정치·경제 기사 목록 — 해외 보도량을 세고, 고른 사안의 원문을 찾는다

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

// 기성 종합일간지·지상파·통신사만 본다. 편집 판단의 기준으로 삼는다.
// 연성 기사 비중이 높은 매체는 '많이 본' 편향을 키우므로 제외한다. 근거는 docs/DECISIONS.md 참고.
const PRIMARY = [
  "조선일보", "중앙일보", "동아일보", "한겨레", "경향신문", "한국일보", "서울신문", "국민일보",
  "KBS", "SBS", "MBC", "JTBC", "YTN",
  "연합뉴스", "연합뉴스TV",
];

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const WEEKDAYS = ["일","월","화","수","목","금","토"];

// ---------- 공통 ----------

// Hacker News 는 브라우저라고 밝힌 스크립트 요청에 "Sorry." 만 돌려준다(2026-W51 에 7일이 모두 비었다).
// 그래서 이 호스트에는 UA 를 붙이지 않고 curl 의 이름 그대로 요청한다.
export const uaArgs = (url) => (new URL(url).hostname === "news.ycombinator.com" ? [] : ["-A", UA]);

// curl 이 끝에 붙인 응답 코드를 떼고 본문을 준다. 요청이 몰리면 위키가 429 로 거절하는데, 그 오류 페이지가 3KB 를 넘어
// 길이로는 걸러지지 않았다(2026-12-26). 그 밖의 4xx 는 소스마다 뜻이 달라 받는 쪽이 본문으로 판단한다.
export function bodyOf(buf, min) {
  const code = Number(buf.subarray(-3).toString());
  if (code === 429 || code >= 500) throw Object.assign(new Error(`HTTP ${code}`), { wait: true });
  const body = buf.subarray(0, -4);
  if (body.length < min) throw new Error(`응답이 짧다 (${body.length}B)`);
  return body;
}

function get(url, { binary = false, min = 3000, compressed = false } = {}) {
  // Node 의 fetch 는 일부 호스트에서 403 을 받는다. curl 로 받는다.
  // compressed 는 묻지 않아도 gzip 으로 보내는 호스트(The Independent)를 풀어 받는다.
  let last;
  for (let i = 0; i < 3; i++) {
    if (last?.wait) execFileSync("sleep", ["5"]);
    try {
      const buf = bodyOf(execFileSync(
        "curl",
        ["-sSL", "-w", "\n%{http_code}", ...(compressed ? ["--compressed"] : []), "-m", "25", ...uaArgs(url), "-H", "Accept-Language: ko-KR,ko;q=0.9,en;q=0.8", url],
        { maxBuffer: 64 * 1024 * 1024 }
      ), min);
      return binary ? buf : buf.toString("utf8");
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

const clean = (s) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, " ")
    .trim();

// ---------- 국내 ----------

function domestic(day) {
  const ymd = day.replace(/-/g, "");
  // 아카이브 밖 날짜를 요청하면 네이버가 오늘 랭킹을 대신 준다. 그대로 쓰면
  // 오늘 뉴스가 그 주의 기사로 실린다. 페이지의 날짜 이동 목록에 요청한
  // 날짜가 있는지로 가려낸다. 아카이브 안의 날짜도 가끔 날짜 없는 빈 페이지(23KB)가 오고
  // 다시 받으면 채워져서(2026-10-11, 8-30·9-01), 세 번까지 다시 받는다.
  let html = "";
  for (let i = 0; i < 3 && !html.includes(`date=${ymd}`); i++) {
    if (i) execFileSync("sleep", ["5"]);
    html = new TextDecoder("euc-kr").decode(get(`https://news.naver.com/main/ranking/popularDay.naver?date=${ymd}`, { binary: true })); // 네이버 랭킹은 EUC-KR
  }
  if (!html.includes(`date=${ymd}`))
    throw new Error(`${day} 은 네이버 랭킹 아카이브 밖이다 — 오늘 랭킹이 대신 온다`);
  const out = [];
  for (const box of html.split('class="rankingnews_box"').slice(1)) {
    const name = box.match(/class="rankingnews_name"[^>]*>([^<]+)/);
    if (!name || !PRIMARY.includes(name[1].trim())) continue;
    const items = [];
    const re = /<a href="([^"]+)"[^>]*class="list_title[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    // ?ntype=RANKING 은 네이버가 랭킹에서 들어온 맥락을 표시하는 값이다.
    // 본문과 발행일 추출은 붙이든 떼든 결과가 같아 뗀다. 525건이면 8천 자다.
    while ((m = re.exec(box))) items.push({ title: clean(m[2]), url: m[1].split("?")[0] });
    if (items.length) out.push({ group: name[1].trim(), items });
  }
  return out;
}

// ---------- 국내 신문 1면 ----------
// 클릭 랭킹은 인물 논란 쪽으로 기울고 정책 결정을 낮게 잡는다. 신문 1면은 편집 판단이라
// 보도량의 1차 기준으로 쓴다. 네이버 지면 보기는 지난 날짜의 A1면 기사 목록도 준다.
// 근거는 experiments/exp1-news-selection/README.md.

// 성향이 고르게 들도록 보수 4·진보 2·중도 4로 정했다.
const FRONT_PAPERS = [
  ["023", "조선일보"], ["025", "중앙일보"], ["020", "동아일보"], ["021", "문화일보"],
  ["028", "한겨레"], ["032", "경향신문"],
  ["469", "한국일보"], ["005", "국민일보"], ["081", "서울신문"], ["022", "세계일보"],
];

const addDays = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const weekday = (day) => WEEKDAYS[new Date(day + "T00:00:00Z").getUTCDay()];

// 지면 보기 한 쪽에서 면마다 기사를 꺼낸다. 그날 신문이 없으면 빈 배열이다.
// 쪽 머리의 날짜가 요청한 날과 다르면 다른 날 지면이 온 것이라 버린다.
export function parsePaper(html, ymd) {
  const shown = html.match(/(\d{4})\.(\d\d)\.(\d\d)\.[월화수목금토일]/);
  if (shown && shown.slice(1).join("") !== ymd) return [];
  const pages = [];
  for (const brick of html.split("newspaper_brick_item").slice(1)) {
    const page = brick.match(/page_notation"><em>([^<]*)<\/em>/);
    if (!page) continue;
    const items = [];
    for (const m of brick.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>[\s\S]*?<strong>([\s\S]*?)<\/strong>/g))
      items.push({ title: clean(m[2]), url: m[1].split("?")[0] });
    pages.push({ page: page[1].trim(), items });
  }
  return pages;
}

export const frontOf = (pages) => pages.find((p) => ["A1", "1"].includes(p.page))?.items ?? [];
export const parseFront = (html, ymd) => frontOf(parsePaper(html, ymd));

// 사설·칼럼은 사안을 얼마나 다뤘는지가 아니라 논평이라 전체 지면 목록에서 뺀다.
const OPINION = /^\[?(사설|칼럼|기고)|\[(사설|칼럼|기고)/;

// 연합뉴스 주요뉴스 이력. 하루 100건에서 잘린다.
export function parseYna(html) {
  const items = [];
  const re = /href="(https:\/\/www\.yna\.co\.kr\/view\/AKR\d+)[^"]*" class="tit-news">\s*<span class="title01">([\s\S]*?)<\/span>/g;
  for (const m of html.matchAll(re))
    if (!items.some((i) => i.url === m[1])) items.push({ title: clean(m[2]), url: m[1] });
  return items;
}

// 월요일 신문은 앞 주 토·일 사건을 싣는다. 그래서 대상 주 화요일 신문부터 다음 주
// 월요일 신문까지 센다. 창 끝에 신문 없는 날(휴간)이 걸리면 휴간 뒤 첫 발행일까지 늘린다.
// 신문이 하나도 없는 날은 연합 주요뉴스로 메운다. 이 두 묶음은 따로 센다.
function front(from, to, papersFile) {
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const end0 = addDays(to, 1);
  const days = [];
  const out = [];
  const whole = [];
  const empty = [];
  for (let day = addDays(from, 1); day <= end0 || (empty.at(-1) === days.at(-1) && day <= addDays(end0, 7)); day = addDays(day, 1)) {
    if (day > today) {
      console.error(`경고: front ${day} 는 아직 오지 않았다. 창이 ${days.at(-1) ?? "-"} 에서 끊긴다.`);
      break;
    }
    days.push(day);
    const ymd = day.replace(/-/g, "");
    let papers = 0;
    let failed = 0;
    for (const [oid, name] of FRONT_PAPERS) {
      let pages;
      try {
        pages = parsePaper(get(`https://media.naver.com/press/${oid}/newspaper?date=${ymd}`), ymd);
      } catch (e) {
        failed++;
        console.error(`경고: front ${name} ${day} 를 못 받았다 (${e.message}). 이 신문의 지면이 빠진다.`);
        continue;
      }
      const all = pages.flatMap((p) => p.items).filter((i) => !OPINION.test(i.title));
      if (all.length) whole.push(`\n### ${day} (${weekday(day)}) · ${name}\n${all.map((i) => `- ${i.title}`).join("\n")}`);
      const items = frontOf(pages);
      if (!items.length) continue;
      papers++;
      out.push({ group: `${day} (${weekday(day)}) · ${name} A1`, items });
    }
    // 받기가 모두 실패한 날은 휴간이 아니다. 휴간으로 보지 않고 경고만 남긴다.
    if (papers || failed) continue;
    empty.push(day);
    console.error(`경고: front ${day} 는 신문이 없다. 연합 주요뉴스로 메운다.`);
  }
  if (papersFile) writeFileSync(papersFile, `# papers\n${whole.join("\n")}\n`);
  if (days.at(-1) > end0) console.error(`front: 휴간 탓에 창을 ${days.at(-1)} 까지 늘렸다.`);
  for (const day of empty) {
    try {
      const items = parseYna(get(`https://www.yna.co.kr/theme/headlines-history?date=${day.replace(/-/g, "")}`));
      if (!items.length) throw new Error("빈 목록");
      out.push({ group: `${day} (${weekday(day)}) · 연합뉴스 주요뉴스 (신문 없는 날)`, items });
    } catch (e) {
      console.error(`경고: front 연합뉴스 ${day} 를 못 받았다 (${e.message}). 이 날의 사안이 후보 풀에서 빠진다.`);
    }
  }
  return out;
}

// ---------- 해외 ----------

function wikipediaDay(day) {
  const [yy, mm, dd] = day.split("-").map(Number);
  const html = get(`https://en.wikipedia.org/wiki/Portal:Current_events/${yy}_${MONTHS[mm - 1]}_${dd}`);
  const body = html.slice(html.indexOf("current-events-content"));
  const out = [];
  // <div role="heading">분류</div> 뒤의 <ul> 묶음
  const re = /role="heading"[^>]*>([\s\S]*?)<\/div>([\s\S]*?)(?=role="heading"|<\/div>\s*<\/div>\s*<\/div>)/g;
  let m;
  while ((m = re.exec(body))) {
    const group = clean(m[1]);
    if (!group || group.length > 60) continue;
    const items = [];
    const li = /<li>([\s\S]*?)<\/li>/g;
    let n;
    while ((n = li.exec(m[2]))) {
      const t = clean(n[1]);
      // 사안마다 인용 기사 URL 을 남긴다. 검색 도구는 BBC·The Guardian 을 돌려주지
      // 않아서, 두 매체의 기사는 여기서 찾는다.
      const cites = [...n[1].matchAll(/<a rel="mw:ExtLink[^"]*" href="([^"]+)" class="external text">/g)]
        .map((c) => c[1].replace(/&amp;/g, "&"));
      if (t.length > 25) items.push({ title: t, url: cites.join("\n  ") });
    }
    if (items.length) out.push({ group, items });
  }
  return out;
}

// ---------- 기술 ----------

function tech(day) {
  const html = get(`https://news.ycombinator.com/front?day=${day}`);
  const items = [];
  const re = /class="titleline"><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) items.push({ title: clean(m[2]), url: m[1] });
  return items.length ? [{ group: "Hacker News front page", items }] : [];
}

// ---------- AI 1차 출처 ----------
// 연구소 뉴스룸과 공식 블로그를 직접 추적한다. 테크 매체 요약보다 앞선다.
// 날짜 구간 전체를 한 번에 받으므로 per-day 가 아니라 per-range 로 돈다.

const FEEDS = [
  ["OpenAI", "https://openai.com/news/rss.xml", "rss"],
  ["Anthropic", "https://www.anthropic.com/news", "anthropic"],
  ["Google AI", "https://blog.google/technology/ai/rss/", "rss"],
  ["Google DeepMind", "https://deepmind.google/blog/rss.xml", "rss"],
  ["NVIDIA", "https://blogs.nvidia.com/feed/", "rss"],
  ["Microsoft", "https://news.microsoft.com/source/feed/", "rss"],
  ["Hugging Face", "https://huggingface.co/blog/feed.xml", "rss"],
];

// 해외 보조였던 NPR world·business 날짜 아카이브는 2026-12-07 부터 수집하지 않는다. 2026-W49 정기 실행에서
// 7일 모두 Akamai "Access Denied" 가 왔고, NPR robots.txt 가 Claude 계열 접속(Claude-User 등)을 막는다.
// 그 전에는 The Guardian 날짜 목록을 썼고 2026-11-09 부터 막혔다(experiments/exp4-guardian-block).
// 지금 보조는 The Independent 다(아래 world).

// 응답이 200 이어도 기사 목록이 없으면 받지 못한 것으로 본다. 봇 확인 페이지가 200 으로 와서
// The Guardian 이 0건으로 조용히 빠진 적이 있다(2026-11-09).
export function assertListing(html, marker, name) {
  if (!html.includes(marker)) throw new Error(`${name} 응답에 기사 목록이 없다. 봇 확인 페이지일 수 있다`);
  return html;
}

// ---------- AI 테크 매체 ----------
// 뉴스룸은 회사마다 한 번 발표해서 "얼마나 크게 다뤄졌는가"를 셀 수 없다.
// 테크 매체의 날짜별 AI 기사로 며칠에 걸쳐 몇 개 매체가 다뤘는지 센다.
// Ars Technica 는 날짜 페이지에 인기 기사가 매일 섞여 세는 데 쓰지 않는다.

const kstDay = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 10);

function techcrunch(from, to) {
  // WordPress 의 after/before 는 사이트 시간대(미국)로 읽힌다. 하루 앞에서 받아 KST 날짜로 자른다(aimedia).
  // 그러지 않으면 대상 주 월요일 기사가 빠진다(2026-12-26 에 찾았다).
  const a = new Date(new Date(from + "T00:00:00+09:00").getTime() - 864e5).toISOString().slice(0, 19);
  const b = new Date(new Date(to + "T00:00:00+09:00").getTime() + 864e5).toISOString().slice(0, 19);
  const out = [];
  for (let page = 1; ; page++) {
    // 기사가 없는 구간은 "[]" 두 글자다.
    const body = get(`https://techcrunch.com/wp-json/wp/v2/posts?categories=577047203&after=${a}&before=${b}&per_page=100&page=${page}&_fields=date_gmt,title,link`, { min: 2 });
    const posts = JSON.parse(body);
    for (const p of posts) {
      const title = clean(p.title.rendered);
      // 행사 홍보 글은 기사가 아니다.
      if (/TechCrunch Disrupt|StrictlyVC|Disrupt 20\d\d/.test(title)) continue;
      out.push({ title, url: p.link, day: kstDay(p.date_gmt + "Z") });
    }
    if (posts.length < 100) break;
  }
  return out;
}

// 사이트맵의 날짜는 발행 시각이 아니라 수정 시각이다. 대부분 발행 당일이지만
// 뒤늦게 고친 기사는 날짜가 밀린다.
function verge(from, to) {
  const months = new Set();
  // 월요일이 1일이면 KST 새벽 기사가 앞달 목록에 있다. 하루 앞부터 센다.
  for (let dt = new Date(Date.parse(from + "T00:00:00Z") - 864e5); dt <= new Date(to + "T00:00:00Z"); dt.setUTCDate(dt.getUTCDate() + 1))
    months.add(`${dt.getUTCFullYear()}/${dt.getUTCMonth() + 1}`);
  const out = [];
  for (const mo of months) {
    const xml = get(`https://www.theverge.com/sitemaps/entries/${mo}`);
    for (const m of xml.matchAll(/<loc>(https:\/\/www\.theverge\.com\/ai-artificial-intelligence\/\d+\/([^<]+))<\/loc><lastmod>([^<]+)/g)) {
      const day = kstDay(m[3]);
      if (day >= from && day <= to) out.push({ title: m[2].replace(/-/g, " "), url: m[1], day });
    }
  }
  return out;
}

function aimedia(from, to) {
  const all = [];
  for (const [name, fn] of [["TechCrunch", techcrunch], ["The Verge", verge]]) {
    try {
      // 두 매체 모두 대상 주 밖 기사까지 받아 온다. KST 날짜로 자른다.
      for (const i of fn(from, to)) if (i.day >= from && i.day <= to) all.push({ ...i, name });
    } catch (e) {
      console.error(`경고: aimedia ${name} 를 못 받았다 (${e.message}). 보도량 세기에서 이 매체가 빠진다.`);
    }
  }
  const out = [];
  for (const day of [...new Set(all.map((i) => i.day))].sort()) {
    const wd = WEEKDAYS[new Date(day + "T00:00:00Z").getUTCDay()];
    for (const name of ["TechCrunch", "The Verge"]) {
      const items = all.filter((i) => i.day === day && i.name === name);
      if (items.length) out.push({ group: `${day} (${wd}) · ${name}`, items });
    }
  }
  return out;
}

function parseRss(xml) {
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const t = it.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
    const l = it.match(/<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/);
    const d = it.match(/<pubDate>([^<]+)<\/pubDate>/);
    if (!t || !d) continue;
    if (isNaN(new Date(d[1]))) continue;
    // 주 경계가 KST 라 날짜도 KST 로 센다. 테크 매체 목록(kstDay)과 같다.
    out.push({ title: clean(t[1]), url: l ? l[1].trim() : "", day: kstDay(d[1]) });
  }
  return out;
}

function parseAnthropic(html) {
  const out = [];
  // 카드마다 링크와 "Aug 31, 2026" 형태의 날짜가 함께 나온다. 모델 발표는 /news/ 밖의 /claude-sonnet-5-5
  // 같은 주소라, /news/ 만 잡던 때는 Opus 5.5·Sonnet 5.5·Haiku 5.5 가 빠졌다(2026-10-08).
  for (const m of html.matchAll(/href="(\/(?:news\/[^"]+|claude-[a-z0-9-]+))"[\s\S]{0,600}?([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/g)) {
    const mi = MONTHS.findIndex((x) => x.startsWith(m[2]));
    if (mi < 0) continue;
    const day = `${m[4]}-${String(mi + 1).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
    const slug = m[1].replace(/^\/(news\/)?/, "").replace(/-/g, " ");
    out.push({ title: slug, url: `https://www.anthropic.com${m[1]}`, day });
  }
  return out;
}

function collectFeeds(list, from, to) {
  const out = [];
  for (const [name, url, kind] of list) {
    let items;
    try {
      const body = get(url);
      items = kind === "rss" ? parseRss(body) : parseAnthropic(body);
    } catch (e) {
      out.push({ group: `${name} — 수집 실패: ${e.message}`, items: [] });
      continue;
    }
    // 최근 글만 담는 피드는 지난 주차를 덮지 못한다. 0건과 구분되지 않아 여기서 알린다.
    // 주 앞쪽 하루이틀이 빠지는 것은 짧은 피드의 평소 모습이라, 주 전체가 밖일 때만 알린다.
    const oldest = items.reduce((m, i) => (i.day < m ? i.day : m), "9999");
    if (items.length && oldest > to)
      console.error(`경고: ai ${name} 피드가 ${oldest} 부터만 담는다. 대상 주를 덮지 못해 이 출처가 빠진다.`);
    const hit = items
      .filter((i) => i.day >= from && i.day <= to)
      .filter((v, i, a) => a.findIndex((x) => x.url === v.url) === i)
      .sort((a, b) => a.day.localeCompare(b.day));
    if (hit.length) out.push({ group: name, items: hit.map((i) => ({ title: `[${i.day}] ${i.title}`, url: i.url })) });
  }
  return out;
}

const ai = (from, to) => collectFeeds(FEEDS, from, to);

// 위키 날짜 페이지에서 사안을 하나도 못 읽으면 한 번 더 받고, 그래도 없으면 실패로 본다.
// 2026-W47 정기 실행에서 11-18 하루가 경고 없이 비었고, 같은 명령을 다시 돌리자 받아졌다.
// 응답은 왔지만 본문 블록이 없어 사안 0건이 조용히 넘어간 것으로 보인다.
export function wikiGroups(day, fetchDay = wikipediaDay) {
  const groups = fetchDay(day);
  if (groups.length) return groups;
  const again = fetchDay(day);
  if (again.length) return again;
  throw new Error("위키 날짜 페이지에서 사안을 읽지 못했다(두 번)");
}

// The Independent 일별 사이트맵에서 해외·경제 기사를 꺼낸다. 제목이 없어 URL 의 단어열을 쓴다(The Verge 와 같다).
// news/world, news/business, 섹션 없는 news/<slug>(AP 통신 기사)만 둔다. news/uk 와 bulletin 은 영국 국내·연성 기사가 많다.
// 날짜는 lastmod 를 KST 로 바꾼 날이다. lastmod 는 파일 날짜(UTC)와 거의 늘 같아 발행 시각으로 쓴다(experiments/exp5-independent).
export function parseIndependent(xml) {
  const out = [];
  for (const m of xml.matchAll(/<loc>https:\/\/www\.independent\.co\.uk\/([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)) {
    const path = m[1];
    if (!/^news\/(world\/|business\/|[^/]+\.html$)/.test(path)) continue;
    if (isNaN(new Date(m[2]))) continue;
    const slug = path.split("/").pop().replace(/\.html$/, "").replace(/-b\d+$/, "");
    out.push({ title: slug.replace(/-/g, " "), url: `https://www.independent.co.uk/${path}`, day: kstDay(m[2]) });
  }
  return out;
}

// 사이트맵은 UTC 하루 1파일이다. KST 하루는 UTC 전날 15시에 시작하므로 월요일 전날 파일부터 받는다.
// 하루를 못 받으면 경고만 내고 이어 간다. 그날 Independent 몫만 빠진다.
function independent(from, to) {
  const out = [];
  const start = new Date(from + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - 1);
  for (let dt = start; dt <= new Date(to + "T00:00:00Z"); dt.setUTCDate(dt.getUTCDate() + 1)) {
    const file = dt.toISOString().slice(0, 10);
    try {
      const xml = assertListing(get(`https://www.independent.co.uk/sitemaps/sitemap-articles-${file}.xml`, { compressed: true }), "<urlset", "Independent");
      for (const i of parseIndependent(xml)) if (i.day >= from && i.day <= to) out.push(i);
    } catch (e) {
      console.error(`경고: world Independent ${file}(UTC) 를 못 받았다 (${e.message}). 보도량 세기에서 그날 몫이 빠진다.`);
    }
  }
  return out;
}

// 해외는 날짜별 Wikipedia 와 The Independent 를 받는다. 받기가 실패해도 경고만 내고 이어 간다.
// Independent 는 날마다 "<날짜> · The Independent" 묶음 하나로 내고, count-topics 가 하루 1곳으로 센다.
function world(from, to) {
  const out = [];
  const ind = independent(from, to);
  for (let dt = new Date(from + "T00:00:00Z"); dt <= new Date(to + "T00:00:00Z"); dt.setUTCDate(dt.getUTCDate() + 1)) {
    const day = dt.toISOString().slice(0, 10);
    try {
      for (const g of wikiGroups(day)) out.push({ group: `${day} · ${g.group}`, items: g.items });
    } catch (e) {
      out.push({ group: `${day} — 수집 실패: ${e.message}`, items: [] });
      console.error(`경고: world ${day} 를 못 받았다 (${e.message}). 이 날의 사안이 후보 풀에서 빠진다.`);
    }
    const items = ind.filter((i) => i.day === day);
    if (items.length) out.push({ group: `${day} · The Independent`, items });
  }
  return out;
}

// ---------- CNN 기사 목록 ----------
// 해외 보도량을 세고(experiments/exp8-quality-metrics), 고른 사안의 원문을 찾는다. 위키가 인용하지 않은 사안은
// 주요 매체 기사의 주소를 알 길이 없어 출처가 The Independent 로 쏠렸다(experiments/exp7-cnn-list).
// CNN 은 분야마다 달별 사이트맵이 있고 주소에 발행일이 있다. 제목이 없어 주소의 단어열을 쓴다.
export function parseCnn(xml) {
  const out = new Map();
  for (const [, url, y, m, d, slug] of xml.matchAll(/<loc>\s*(https:\/\/www\.cnn\.com\/(\d{4})\/(\d{2})\/(\d{2})\/[^<\s]*?([^/<\s]+))\s*<\/loc>/g))
    out.set(url, { title: slug.replace(/-/g, " "), url, day: `${y}-${m}-${d}` });
  return [...out.values()];
}

function cnn(from, to) {
  const all = new Map();
  for (const month of new Set([from.slice(0, 7), to.slice(0, 7)]))
    for (const section of ["world", "politics", "business"]) {
      try {
        const xml = assertListing(get(`https://www.cnn.com/sitemap/article/${section}/${month.replace("-", "/")}.xml`), "<urlset", "CNN");
        for (const i of parseCnn(xml)) if (i.day >= from && i.day <= to) all.set(i.url, i);
      } catch (e) {
        console.error(`경고: cnn ${section} ${month} 를 못 받았다 (${e.message}). 보도량에서 그 분야가 빠지고 원문도 찾지 못한다.`);
      }
    }
  const days = [...new Set([...all.values()].map((i) => i.day))].sort();
  return days.map((day) => ({ group: `${day} · CNN`, items: [...all.values()].filter((i) => i.day === day) }));
}

// ---------- 실행 ----------

const SOURCES = { domestic, tech };
const RANGE_SOURCES = { front, world, ai, aimedia, cnn };

// 테스트가 파싱 함수만 가져다 쓸 때는 받지 않는다.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const pi = args.indexOf("--papers");
  const papersFile = pi >= 0 ? args.splice(pi, 2)[1] : undefined;
  const ALL = { ...SOURCES, ...RANGE_SOURCES };
  const [from, to] = args.filter((a) => !ALL[a]);
  const want = args.filter((a) => ALL[a]);
  if (!from || !to) {
    console.error("usage: node scripts/collect-headlines.mjs <YYYY-MM-DD> <YYYY-MM-DD> [domestic|front|world|tech|ai|aimedia|cnn] [--papers <파일>]");
    process.exit(1);
  }
  const picked = want.length ? want : Object.keys(ALL);

  for (const src of picked) {
    console.log(`\n${"=".repeat(70)}\n# ${src}\n${"=".repeat(70)}`);
    if (RANGE_SOURCES[src]) {
      // 구간 단위로 한 번만 받는다.
      for (const g of RANGE_SOURCES[src](from, to, papersFile)) {
        console.log(`\n### ${g.group}`);
        for (const it of g.items) console.log(`- ${it.title}${it.url ? `\n  ${it.url}` : ""}`);
      }
      continue;
    }
    for (let dt = new Date(from + "T00:00:00Z"); dt <= new Date(to + "T00:00:00Z"); dt.setUTCDate(dt.getUTCDate() + 1)) {
      const day = dt.toISOString().slice(0, 10);
      const wd = WEEKDAYS[new Date(day + "T00:00:00Z").getUTCDay()];
      // 빈 목록으로 끝나는 날은 하루가 통째로 후보 풀에서 빠진다. 네이버가
      // 정상 응답에 빈 목록을 준 적이 있어 다시 받아 본다. 실패는 stdout 이
      // 아니라 stderr 로 낸다. stdout 은 파일로 보내져 수백 줄에 묻힌다.
      let groups = [];
      let err;
      for (let attempt = 1; attempt <= 3 && !groups.length; attempt++) {
        try {
          groups = SOURCES[src](day);
          err = null;
        } catch (e) {
          err = e;
        }
        if (!groups.length && attempt < 3)
          console.error(`재시도 ${attempt}/3 — ${src} ${day} 가 비었다`);
      }
      if (!groups.length) {
        const why = err ? `수집 실패: ${err.message}` : "빈 목록";
        console.log(`\n## ${day} (${wd}) — ${why}`);
        console.error(`경고: ${src} ${day} 를 못 받았다 (${why}). 이 날의 사안이 후보 풀에서 빠진다.`);
        continue;
      }
      console.log(`\n## ${day} (${wd}) — ${groups.length}개 묶음`);
      for (const g of groups) {
        console.log(`\n### ${g.group}`);
        for (const it of g.items) console.log(`- ${it.title}${it.url ? `\n  ${it.url}` : ""}`);
      }
    }
  }
}
