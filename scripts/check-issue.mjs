// 발행물의 기계 검사를 한 번에 돌린다. 무엇이 걸리면 어떻게 하는지는 docs/QUALITY_CHECKS.md 3절에 있고, 절 번호가 같다.
//
//   node scripts/check-issue.mjs content/week/2026-W52.md      # 3절 전부
//   node scripts/check-issue.mjs content/quarter/2026-Q4.md    # 분기호와 연간호는 3.3(상투 표현)만
//
// 고치지 않으면 발행할 수 없는 것(건수, 빠진 칸, 깨진 링크)이나 돌지 못한 검사가 있으면 exit 1 이다.
// 나머지는 확인할 곳을 좁혀 줄 뿐이고, 고칠지는 읽고 정한다.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { weekRange } from "./period.mjs";

// ---------- 3.3 낱말 목록 ----------
// 새로 눈에 걸린 상투 표현은 여기에 더한다.
const CLICHES = /관통했|쏠림|흔들었|겨눴|신호탄|분수령|불붙|제동을 걸|막을 올|화두를 던|촉각을 곤두|지각변동|판도를 바꾸|사실상의 표준|관전 지점|눈에 띈다|주목된다|의미가 크다|새로운 국면|출구가 보이지|갈랐|맞물|굳어|축을 재편|한 몸|현실화|짚었|지평을 열/g;
const OUTLET_TALK = /.{0,25}(?:취재에 따르면|보도에 따르면|에 따르면|보도됐다|가 보도|로 전했다).{0,25}/g;
const MAKER_TALK = /.{0,30}(?:대상 주|수집 풀|후보 풀|보조 매체|주요 매체|1차 출처|단일 매체|주간호|헤드라인|빈도|많이 다뤄|크게 다뤄|많이 등장|많이 반복|번 반복|건이 다뤄|많이 본|최대 사안|가장 큰 뉴스|가장 큰 사안).{0,30}/g;
const RELATIVE = /.{0,20}(?:이번 주|지난주|다음 주|이달|지난달|최근).{0,20}/g;

// 걸린 곳을 "줄 번호:글" 로 낸다. grep -n -o 와 같다.
const grep = (re) => (md) => md.split("\n").flatMap((l, i) => [...l.matchAll(re)].map((m) => `${i + 1}:${m[0]}`));

// ---------- 3.1 건수와 항목 구성 ----------

const itemsOf = (md) => md.split(/\n### /).slice(1);
const titleOf = (item) => item.split("\n")[0];
const bodyOf = (item) => item.match(/\*\*무슨 일\*\*:([\s\S]*?)\n- \*\*왜/)?.[1];
const FIELDS = ["국내", "해외", "AI"];

export function counts(md) {
  return md.split(/\n## /).slice(1).map((s) => ({ field: titleOf(s), n: (s.match(/\n### /g) ?? []).length }));
}
export function missingParts(md) {
  return itemsOf(md).flatMap((s) => {
    const m = ["날짜", "무슨 일", "왜 중요한가", "출처"].filter((k) => !s.includes(`**${k}**`));
    return m.length ? [`누락: ${titleOf(s)} → ${m.join(",")}`] : [];
  });
}

// ---------- 3.1.1 한 덩어리로 쓴 본문 ----------

export function unsplit(md) {
  return itemsOf(md).flatMap((s) => {
    const b = bodyOf(s);
    if (b === undefined) return [];
    const n = (b.match(/다\./g) ?? []).length;
    return n > 4 && b.trim().split(/\n\s*\n/).length === 1 ? [`문단 미분리: ${titleOf(s)} (${n}문장)`] : [];
  });
}

// ---------- 3.2 출처 라벨 ----------

// 네이버 링크는 매체가 주소에 안 보여서 기사 페이지의 매체 이름과 견준다. 받지 못하면 그렇다고 낸다.
export function naverLabels(md, get) {
  return [...md.matchAll(/\[([^\]\n]*)\]\((https:\/\/n\.news\.naver\.com\/article\/\d*\/\d*)\)/g)].flatMap(([, label, url]) => {
    const real = get(url).match(/og:article:author" content="([^"|\n]*)/)?.[1].trim();
    if (!real) return [`확인 못 함: ${label} / ${url}`];
    return label.startsWith(real) ? [] : [`불일치: ${label} / 실제 ${real} / ${url}`];
  });
}
export const dashLabels = grep(/\[[^\]]* — [^\]]*\]/g);
export const otherLinks = (md) =>
  [...md.matchAll(/\[([^\]\n]*)\]\((https?:\/\/[^)\n]*)\)/g)]
    .filter(([all]) => !all.includes("n.news.naver"))
    .map(([, label, url]) => `${label} → ${url.replace(/\/[^/]*$/, "")}`);

// ---------- 3.3 표현 ----------

export const cliches = grep(CLICHES);
export const outletTalk = grep(OUTLET_TALK);
export const makerTalk = grep(MAKER_TALK);
export const relativeDates = grep(RELATIVE);

export function chronicles(md) {
  return itemsOf(md).flatMap((s) => {
    const n = (bodyOf(s) ?? "").trim().split(/\n\s*\n/).filter((p) => /^\s*\d{1,2}일/.test(p)).length;
    return n >= 2 ? [`연표: ${titleOf(s)} (날짜로 시작하는 문단 ${n}개)`] : [];
  });
}

// ---------- 3.4 대상 주를 벗어난 날짜 ----------

export function outsideWeek(md, week) {
  const DAY = 864e5, y = Number(week.slice(0, 4));
  const { from, to } = weekRange(week);
  const mon = Date.parse(from), sun = Date.parse(to);
  // 1월이 걸친 주에서 7~12월은 지난해, 1~6월은 새해로 본다. 주차의 해로만 보면 W53 에서 "1월 5일"을 놓친다.
  const newYear = to.slice(5, 7) === "01";
  const yearOf = (month) => (newYear ? Number(to.slice(0, 4)) - (month > 6 ? 1 : 0) : y);
  const after = new Set([...md.matchAll(/(\d{1,2})월 (\d{1,2})일/g)].filter((m) => Date.UTC(yearOf(+m[1]), m[1] - 1, +m[2]) > sun).map((m) => m[0]));
  const out = [...after].map((d) => `주 이후: ${d}`);
  for (const l of md.split("\n").filter((l) => /^- \*\*날짜\*\*/.test(l))) {
    let month;
    const days = [...l.matchAll(/(?:(\d{1,2})월\s*)?(\d{1,2})일/g)].map((m) => {
      if (m[1]) month = +m[1];
      const d = Date.UTC(y, month - 1, +m[2]);
      // 주 경계를 넘는 1월·12월은 그 주에 가까운 해로 본다.
      return d - mon > 180 * DAY ? d - 365 * DAY : mon - d > 180 * DAY ? d + 365 * DAY : d;
    });
    if (days.some((d) => d < mon || d > sun)) out.push(`날짜 칸이 주 밖: ${l.replace(/^- \*\*날짜\*\*:\s*/, "")}`);
  }
  return out;
}

// ---------- 실행 ----------

function curl(url) {
  try {
    return execFileSync("curl", ["-s", "-m", "30", "-A", "Mozilla/5.0", url], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return "";
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, ...more] = process.argv.slice(2);
  const id = basename(file ?? "", ".md");
  if (more.length || !/^\d{4}(-W\d{2}|-Q[1-4])?$/.test(id)) {
    console.error("사용법: node scripts/check-issue.mjs content/week/<WEEK>.md");
    process.exit(2);
  }
  const md = readFileSync(file, "utf8");
  const stop = [];
  const head = (title) => console.log(`\n== ${title}`);
  const show = (title, lines) => {
    head(title);
    console.log(lines.length ? lines.join("\n") : "(없음)");
  };
  const script = (title, name, why) => {
    head(title);
    if (spawnSync("node", [`scripts/${name}`, file], { stdio: "inherit" }).status !== 0) stop.push(why);
  };

  if (id.includes("-W")) {
    const n = counts(md), missing = missingParts(md);
    show("3.1 건수와 항목 구성", [...n.map((c) => `${c.field} ${c.n}건`), ...missing]);
    if (n.map((c) => c.field).join() !== FIELDS.join() || n.some((c) => c.n !== 5)) stop.push("국내·해외·AI 가 각 5건이 아니다");
    if (missing.length) stop.push("칸이 빠진 항목이 있다");
    show("3.1.1 한 덩어리로 쓴 본문", unsplit(md));
    show("3.2 출처 라벨과 실제 매체", [...naverLabels(md, curl), ...dashLabels(md)]);
    script("3.2.1 출처 순서", "check-sources.mjs", "출처 순서 검사가 돌지 못했다");
    show("3.2.1 네이버 외 링크 — 매체 이름과 주소가 맞는지 읽는다", otherLinks(md));
    script("3.2.2 출처 링크가 열리는지", "check-links.mjs", "깨진 링크가 있거나 링크 검사가 돌지 못했다");
    script("3.2.3 본문이 출처 원문에 있는지", "check-figures.mjs", "수치 검사가 돌지 못했다");
  }
  show("3.3 상투 표현", cliches(md));
  if (id.includes("-W")) {
    show("3.3.1 본문에 들어간 매체 언급", outletTalk(md));
    show("3.3.2 만드는 쪽의 용어와 측정값", makerTalk(md));
    show("3.3.3 날짜순 연표로 쓴 본문", chronicles(md));
    show("3.3.4 상대 시점 표기", relativeDates(md));
    const { from, to } = weekRange(id);
    show(`3.4 대상 주를 벗어난 날짜 (${from} ~ ${to})`, outsideWeek(md, id));
  }
  console.log(stop.length ? `\n발행하지 않는다: ${stop.join(", ")}` : "\n발행을 막는 것은 없다. 위에 걸린 줄은 QUALITY_CHECKS 3절대로 읽고 정한다.");
  process.exit(stop.length ? 1 : 0);
}
