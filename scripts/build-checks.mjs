// 빌드의 검사. 원고 검사는 렌더링 전에, 사이트 검사는 페이지를 쓴 뒤에 돈다. build.mjs 가
// 부르고, 걸린 것을 모두 모아 내고 빌드를 멈춘다. scripts/build-checks.test.mjs 가 일부러 틀린
// 원고로 검사가 걸리는지 본다.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { marked } from "marked";
import { parseDefs, readLists, recountProblems } from "./count-topics.mjs";
import { gluedWords, sentencesOf, wordCount } from "./en-text.mjs";
import { FIELDS, GATES, MUST_OUTS, OFF, QUIET, blend, byCover, coverOf, isRef, isWeekRef, itemsOf, missingItems, mustHave, mustWhy, pick, refsOf, toWeekRefs, unpublished, weekCounts } from "./judge.mjs";
import { OUTLETS_EN } from "./outlets-en.mjs";
import { bySize } from "./quality.mjs";

// 날짜 칸("9월 21일–26일 (월–토)", "6월 29일–7월 3일 (월–금)", "Sep 21–26 (Mon–Sat)", "Mar 31–Apr 2 (Tue–Thu)")을
// 읽어 문제를 낸다. 연도는 주차에서 정하고, 주 경계를 넘는 1월·12월은 그 주에 가까운 해로 본다.
// 형식은 한 가지만 쓴다. 2026-W28~W35 가 "7월 28일 (화)~7월 31일 (금)"으로 써서 목록에서 두 형식이 섞였다.
const DOW = { ko: [..."일월화수목금토"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
const MONTH_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATE_FORM = {
  ko: /^\d{1,2}월 \d{1,2}일(–(\d{1,2}월 )?\d{1,2}일)? \([일월화수목금토](–[일월화수목금토])?\)$/,
  en: /^[A-Z][a-z]{2} \d{1,2}(–([A-Z][a-z]{2} )?\d{1,2})? \([A-Z][a-z]{2}(–[A-Z][a-z]{2})?\)$/,
};
export function dateProblems(value, weekId, lang = "ko") {
  if (!DATE_FORM[lang].test(value)) return [`형식이 다르다(${lang === "en" ? "Sep 21–26 (Mon–Sat)" : "9월 21일–26일 (월–토)"})`];
  const [y, w] = weekId.split("-W").map(Number);
  const jan4 = Date.UTC(y, 0, 4), monday = jan4 - (((new Date(jan4).getUTCDay() + 6) % 7) - (w - 1) * 7) * 864e5;
  const dates = [];
  let month = null;
  const re = lang === "en" ? new RegExp(`(?:(${MONTH_EN.join("|")})\\s+)?(\\d{1,2})\\b`, "g") : /(?:(\d{1,2})월\s*)?(\d{1,2})일/g;
  for (const [, m, day] of value.replace(/\([^)]*\)/g, (s) => s.replace(/\d/g, "")).matchAll(re)) {
    if (m) month = lang === "en" ? MONTH_EN.indexOf(m) : Number(m) - 1;
    if (month === null) return ["날짜를 읽지 못했다"];
    const near = [y - 1, y, y + 1].map((yy) => Date.UTC(yy, month, Number(day))).sort((a, b) => Math.abs(a - monday) - Math.abs(b - monday))[0];
    dates.push(near);
  }
  const days = [...value.matchAll(/\(([^)]*)\)/g)].flatMap((m) => m[1].split(/[–~-]/).map((s) => s.trim()));
  if (!dates.length || dates.length > 2 || days.length !== dates.length) return ["날짜를 읽지 못했다"];
  const out = [];
  dates.forEach((t, i) => {
    const real = DOW[lang][new Date(t).getUTCDay()];
    if (days[i] !== real) out.push(`${new Date(t).getUTCMonth() + 1}/${new Date(t).getUTCDate()} 은 ${real}${lang === "ko" ? "요일" : ""}이다`);
  });
  if (dates.length === 2 && dates[0] >= dates[1]) out.push("시작이 끝보다 늦거나 같다");
  return out;
}

// 원고에 섞인 HTML 태그, 그림, 바깥으로 가는 http(s) 도 사이트 안도 아닌 링크를 찾는다. 원고는 외부 기사를
// 읽은 에이전트가 쓰고 사람 검토 없이 배포된다. 마크다운 변환기는 HTML 을 그대로 내보내므로, 기사에
// 심어 둔 코드가 원고로 따라오면 독자의 브라우저에서 돈다.
export function unsafeMarkup(body) {
  const found = [];
  marked.walkTokens(marked.lexer(body), (t) => {
    if (t.type === "html" || t.type === "image") found.push(t.raw.trim().slice(0, 80));
    if (t.type === "link" && !/^(https?:\/\/|\.\.?\/|#)/.test(t.href)) found.push(t.raw.slice(0, 80));
  });
  return found;
}

// 원고 검사. SETS 는 언어판 → 종류 → 발행물 목록이다. 경고는 빌드를 멈추지 않는다.
export function checkContent({ SETS, TEXT, KINDS, CONTENT, placeOf }) {
  const KIND_NAMES = Object.keys(KINDS);
  const sets = SETS.ko;
  const errors = [], warnings = [];

  // 영문판은 한국어판을 옮긴 것이다. 원본이 없거나, 구획과 항목 수가 다르거나, 출처 링크가
  // 하나라도 다르거나, 영문판을 만든 뒤 원본이 고쳐졌으면 빌드를 멈춘다. 영문판은 자주 들여다보지
  // 않아 어긋나도 늦게 알게 된다(2026-10-01 사용자). 원본을 고친 세션이 영문판도 고친다.
  // 영문 원고의 source 는 번역할 때 읽은 원본 파일의 sha256 앞 12자리다.
  const linksOf = (d) => [...d.body.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).join("\n");
  // 근거 줄의 링크 이름. "W35 국내 3" 은 영문판에서 "W35 Korea 3" 이다.
  const GROUP_EN = Object.fromEntries(Object.keys(TEXT.ko.groups).map((g, i) => [g, Object.keys(TEXT.en.groups)[i]]));
  const basisOf = (d, en) =>
    d.body.split("\n").filter((l) => /^- \*\*(근거|Basis)\*\*/.test(l))
      .flatMap((l) => [...l.matchAll(/\[([^\]]+)\]\(/g)].map((m) => (en ? m[1].replace(/국내|해외/g, (g) => GROUP_EN[g]) : m[1])));
  // 출처 줄의 매체 이름. 영문판은 OUTLETS_EN 의 이름을 쓴다.
  const outletsOf = (d, en) =>
    d.body.split("\n").filter((l) => /^- \*\*(출처|Sources)\*\*/.test(l))
      .flatMap((l) => [...l.matchAll(/\[([^\]]+)\]\(/g)].map((m) => (en ? OUTLETS_EN[m[1]] ?? m[1] : m[1])));
  const shapeOf = (d) => Object.entries(d.n).map(([g, n]) => `${TEXT[d.lang].groups[g] ?? g} ${n}`).join(", ");
  const badTranslations = [];
  const sourceHash = (kind, id) => createHash("sha256").update(readFileSync(join(CONTENT, kind, `${id}.md`))).digest("hex").slice(0, 12);
  for (const kind of KIND_NAMES)
    for (const d of SETS.en[kind]) {
      const ko = sets[kind].find((x) => x.id === d.id);
      const at = `en/${kind}/${d.id}`;
      if (!ko) badTranslations.push(`${at}: 한국어 원본이 없다`);
      else if ((d.meta.through ?? "") !== (ko.meta.through ?? "")) badTranslations.push(`${at}: 기준 주(through)가 원본과 다르다`);
      else if (shapeOf(d) !== shapeOf(ko)) badTranslations.push(`${at}: 구획·항목 수가 원본과 다르다 (${shapeOf(d)} / 원본 ${shapeOf(ko)})`);
      else if (linksOf(d) !== linksOf(ko)) badTranslations.push(`${at}: 링크가 원본과 다르다`);
      else if (outletsOf(d).join() !== outletsOf(ko, true).join()) badTranslations.push(`${at}: 출처 매체 이름이 OUTLETS_EN 과 다르다`);
      else if (basisOf(d).join() !== basisOf(ko, true).join()) badTranslations.push(`${at}: 근거 링크 이름이 원본과 다르다`);
      // 영문 제목은 60자까지다. 한국어 제목의 26자와 같이 목차에서 두 줄을 넘지 않는 길이다.
      for (const [, t] of d.body.matchAll(/^### \d+\.\s*(.+)$/gm))
        if (t.length > 60) badTranslations.push(`${at}: 제목이 ${t.length}자다(60까지) "${t}"`);
      // 영문은 둥근 따옴표(“ ” ’)를 쓴다. 링크 주소 밖의 곧은 따옴표를 막는다.
      const straight = d.body.replace(/\]\([^)]*\)/g, "").match(/.{0,20}["'].{0,20}/);
      if (straight) badTranslations.push(`${at}: 곧은 따옴표가 있다 "${straight[0]}"`);
      else if (d.meta.source !== sourceHash(kind, d.id))
        badTranslations.push(`${at}: 영문판을 만든 뒤 원본이 바뀌었다. 바뀐 곳을 다시 옮기고 source 를 ${sourceHash(kind, d.id)} 로 바꾼다`);
    }
  if (badTranslations.length) errors.push(`영문판이 원본과 맞지 않는다:\n  ${badTranslations.join("\n  ")}`);
  // 영문 문장은 40단어까지 권한다. 비원어민이 한 번에 읽는 길이다(사용자 2026-10-01).
  // 막지는 않고 알리기만 한다.
  const proseOf = (d) => d.body.split("\n").filter((l) => !/^(#|- \*\*(Date|Sources|Basis)\*\*)/.test(l)).map((l) => l.trim().replace(/^- \*\*[^*]+\*\*: /, ""));
  const longSentences = KIND_NAMES.flatMap((kind) => SETS.en[kind].flatMap((d) =>
    proseOf(d).flatMap(sentencesOf).filter((s) => wordCount(s) > 40).map((s) => `en/${kind}/${d.id}: ${s.slice(0, 80)}…`)));
  if (longSentences.length) warnings.push(`40단어가 넘는 영문 문장이 있다(나누기를 권한다):\n  ${longSentences.join("\n  ")}`);

  // 빈칸이 빠져 붙은 낱말. 2026-W24 영문판에 "Kim Min-jeoncovered" 가 있었다(2026-12-25).
  const enDocs = KIND_NAMES.flatMap((kind) => SETS.en[kind].map((d) => ({ at: `en/${kind}/${d.id}`, text: d.body.split("\n").filter((l) => !/^- \*\*(Date|Sources|Basis)\*\*/.test(l)).join("\n") })));
  const glued = gluedWords(enDocs.map((d) => d.text)).map((w) => `${enDocs.find((d) => d.text.includes(w)).at} "${w}"`);
  if (glued.length) warnings.push(`낱말이 붙은 것 같다(멀쩡한 낱말이면 en-text.mjs 의 FINE 에 더한다):\n  ${glued.join("\n  ")}`);

  // 영문판에 "this week" 같은 주 단위 상대 시점을 쓰면 빌드를 멈춘다(주간 런북 13절). 한국어판은
  // 품질 점검 3.3.4 가 보지만 영문판은 보지 않아, 번역에서 세 곳이 새로 생긴 적이 있다(2026-10-06).
  // 따옴표 안의 인용은 원문 그대로 두므로 보지 않는다.
  const relWeeks = KIND_NAMES.flatMap((kind) => SETS.en[kind].flatMap((d) =>
    [...d.body.replace(/“[^”]*”/g, "").matchAll(/.{0,20}\b(?:this|last|next) week\b.{0,20}/gi)].map((m) => `en/${kind}/${d.id}: …${m[0]}…`)));
  if (relWeeks.length) errors.push(`영문판에 상대 시점 표기가 있다. 날짜로 바꾸거나 뺀다:\n  ${relWeeks.join("\n  ")}`);

  const unsafe = [...Object.values(sets), ...KIND_NAMES.map((k) => SETS.en[k])].flat()
    .flatMap((p) => unsafeMarkup(p.body).map((m) => `${p.lang === "en" ? "en/" : ""}${p.kind}/${p.id} "${m}"`));
  if (unsafe.length) errors.push(`원고에 HTML 태그, 그림, 허용하지 않은 링크가 있다:\n  ${unsafe.join("\n  ")}\n  원고는 글과 http(s) 링크만 담는다. 기사에서 따라온 것인지 본다.`);

  // 다른 항목을 번호로 가리키면 빌드를 멈춘다. "(국내 2번)" 은 분기호가 항목을 떼어
  // 다시 묶으면 가리킬 곳이 없다. 2026-W31~W38 에서 16곳이 나와 모두 고쳤다.
  const crossRefs = Object.values(sets).flat().flatMap((p) =>
    [...p.body.matchAll(/(?:국내|해외|AI) ?[1-5] ?번(?!째)/g)].map((m) => `${p.kind}/${p.id} "${m[0]}"`)
  );
  if (crossRefs.length) errors.push(`다른 항목을 번호로 가리켰다: ${crossRefs.join(", ")}. 그 사안을 이름과 사실로 다시 쓴다.`);

  // 항목 제목은 한 사안을 짧게 쓴다(주간 런북 11절). 한글은 1자, 영문·숫자·공백은 반 자로 세어
  // 26자를 넘거나 " — " 부제를 달면 빌드를 멈춘다.
  const titleWidth = (t) => [...t].reduce((w, c) => w + (/[\uac00-\ud7a3]/.test(c) ? 1 : 0.5), 0);
  const longTitles = Object.values(sets).flat().flatMap((p) =>
    [...p.body.matchAll(/^### \d+\.\s*(.+)$/gm)]
      .map((m) => m[1].trim())
      .filter((t) => titleWidth(t) > 26 || t.includes(" — "))
      .map((t) => `${p.kind}/${p.id} "${t}" (${titleWidth(t)}자)`)
  );
  if (longTitles.length) errors.push(`제목이 길거나 부제가 있다:\n  ${longTitles.join("\n  ")}`);

  // 한 이름은 한 표기로만 쓴다(주간 런북 10절). AI 기업과 AI 모델·제품은 영문, 빅테크는 한글이다.
  // 출처 줄은 매체 이름이라 보지 않는다. 솔·루나·뮤즈처럼 일반어와 겹치는 이름은 오탐이 나서 뺐다.
  const HANGUL_AI = /(?<![가-힣])(앤트로픽|오픈AI|클로드|오퍼스|소네트|하이쿠|페이블|미토스|제미나이|젬마|챗GPT|코덱스|코파일럿|딥마인드|딥시크|미스트랄|허깅페이스|퍼플렉시티|알파폴드|알파지놈|싱킹머신즈)/g;
  const LATIN_BIGTECH = /\b(Google|Microsoft|Meta|NVIDIA|Nvidia|Apple|Amazon|SpaceX)\b(?! [A-Z0-9])/g;
  const mixedNames = Object.values(sets).flat().flatMap((p) =>
    p.body.split("\n")
      .filter((l) => !/^- \*\*(출처|근거)\*\*/.test(l))
      .flatMap((l) => [...l.matchAll(HANGUL_AI), ...l.matchAll(LATIN_BIGTECH)])
      .map((m) => `${p.kind}/${p.id} "${m[0]}"`)
  );
  if (mixedNames.length) errors.push(`이름 표기가 규칙과 다르다: ${mixedNames.join(", ")}`);

  // 사람 이름은 앞선 호의 표기를 그대로 쓴다(주간 런북 10절). 2026-10-06 지난 호를 읽어 보니 같은 사람이
  // 호마다 다르게 적혀 있었다. 그때 하나로 맞춘 이름의 다른 표기를 막는다. 새로 갈린 이름은 여기에 더한다.
  const PERSON_VARIANTS = {
    "그렉 브록먼": "그레그 브록먼", "술료크": "셔요크", "페도로프": "페도로우", "번햄": "버넘", "아락치": "아라그치",
    "탕 유 탄": "탕 탄", "마저르": "머저르", "페테르 머저르": "머저르 페테르", "J.D. 밴스": "JD 밴스",
    "나임 카심": "나임 카셈", "로드리게스 권한대행": "로드리게스 임시 대통령", "분디부조": "분디부교",
  };
  const variantRe = new RegExp(Object.keys(PERSON_VARIANTS).map((k) => k.replace(/[.]/g, "\\.")).join("|"), "g");
  const personVariants = Object.values(sets).flat().flatMap((p) =>
    p.body.split("\n")
      .filter((l) => !/^- \*\*(출처|근거)\*\*/.test(l))
      .flatMap((l) => [...l.matchAll(variantRe)])
      .map((m) => `${p.kind}/${p.id} "${m[0]}" → "${PERSON_VARIANTS[m[0]]}"`)
  );
  if (personVariants.length) errors.push(`사람 이름이 앞선 호와 다르게 적혔다: ${personVariants.join(", ")}`);


  // 주간호 날짜 칸의 요일이 날짜와 맞는지, 범위의 시작이 끝보다 늦지 않은지 본다(주간 런북 11절).
  // 날짜는 손으로 옮겨 적어 하루 어긋나도 눈에 띄지 않는다. 영문판도 같은 칸을 본다.
  // 주 범위 밖은 주 경계의 현지 날짜일 수 있어 막지 않는다. QUALITY_CHECKS 3.4 가 알린다.
  const badDates = ["ko", "en"].flatMap((lang) => SETS[lang].week.flatMap((d) =>
    d.body.split("\n").filter((l) => /^- \*\*(날짜|Date)\*\*/.test(l))
      .map((l) => l.replace(/^- \*\*(날짜|Date)\*\*:\s*/, "").trim())
      .flatMap((v) => dateProblems(v, d.id, lang).map((m) => `${lang === "en" ? "en/" : ""}week/${d.id} "${v}": ${m}`))));
  if (badDates.length) errors.push(`날짜 칸이 맞지 않는다:\n  ${badDates.join("\n  ")}`);

  // 분기호와 연간호의 근거 링크가 실제 항목을 가리키는지 본다. 분기호는 그 분기의
  // 주간호와 앞선 분기호만, 연간호는 그 해의 분기호·주간호와 앞선 연간호만 가리킨다. 앵커가 없는 항목으로 가면
  // 브라우저는 오류 없이 페이지 맨 위를 연다.
  const NAME_OF = Object.fromEntries(Object.entries(KINDS.week.groups).map(([name, slug]) => [slug, name]));
  const SOURCE = { quarter: "week", year: "quarter" };
  const badLinks = ["quarter", "year"].flatMap((kind) =>
    sets[kind].flatMap((d) =>
      [...d.body.matchAll(/\]\((\.\.\/\.\.\/(\w+)\/([^/)]+)\/#(\w+)-(\d+))\)/g)].flatMap(([, href, k, id, slug, num]) => {
        const target = sets[k]?.find((t) => t.id === id);
        const count = target?.n[NAME_OF[slug]] ?? 0;
        const at = placeOf({ kind: k, id }), here = placeOf(d);
        const earlier = Number(at.year) < Number(here.year) || (at.year === here.year && at.q < here.q);
        const inside = k === SOURCE[kind] || (kind === "year" && k === "week")
          ? at.year === here.year && (kind === "year" || at.q === here.q)
          : k === kind && earlier;
        // 진행 중인 분기호는 근거로 걸 수 없고, 진행 중인 판은 기준 주 뒤의 주간호를 걸 수 없다.
        const settled = !target?.meta.through && !(d.meta.through && k === "week" && id > d.meta.through);
        return target && inside && settled && Number(num) <= count ? [] : [`${d.id} → ${href}`];
      })
    )
  );
  const badThrough = sets.year.filter((d) => d.meta.through).map((d) => `${d.id}: 연간호에는 through 를 두지 않는다`)
    .concat(sets.quarter.filter((d) => d.meta.through).flatMap((d) => {
      const w = d.meta.through.match(/^(\d{4})-W(\d{2})$/);
      const at = w && placeOf({ kind: "week", id: d.meta.through }), here = placeOf(d);
      return w && at.year === here.year && at.q === here.q ? [] : [`${d.id}: through ${d.meta.through} 가 그 분기의 주차가 아니다`];
    }));
  if (badThrough.length) errors.push(`진행 중 분기호의 기준 주가 맞지 않는다: ${badThrough.join(", ")}`);
  if (badLinks.length) errors.push(`근거 링크가 가리키는 항목이 없거나 범위 밖이다: ${badLinks.join(", ")}`);

  // 분기호와 연간호의 항목 모양을 본다. 2026-Q2·Q3 첫 발행에서 흐름이 주제 묶음으로
  // 불어나고 전개가 연표가 된 것을 막는다(분기 런북 3·5절).
  // - 분야마다 5건이다. 건수가 다르면 홈 카드에 건수가 붙어 다른 호와 모양이 달라진다(사용자 2026-10-26).
  // - 흐름은 서로 다른 주 둘 이상에 근거가 있다. 연간호는 분기호 근거를 그 항목이 건 주간호로 풀어 센다.
  //   한 분기에만 실린 사안도 여러 주에 걸쳤으면 연간호에서 전개로 쓸 수 있다(사용자 2026-12-27).
  // - 단발은 한 주에, 연간호의 단발은 한 분기의 분기호 항목에만 근거가 있다.
  // - 한 항목의 근거는 주마다 하나다. 같은 주 항목을 더 붙여 흐름을 키우지 않는다.
  // - 한 주간호 항목은 한 번만 쓴다. 한 사안을 흐름과 단발에 나눠 싣지 않는다.
  // - 지난 분기호(연간호는 지난 연간호) 링크는 흐름에만, 근거 맨 앞에 하나까지 단다.
  // - 전개는 여덟 문장, 세 문단이다(배경·전환점·분기 말). 무슨 일은 네 문장까지다. 한 호가 주간호 한 호
  //   길이를 넘지 않게 한다(사용자 2026-10-04).
  // - 흐름과 단발 모두 왜 중요한가를 두 문장까지 둔다. 연간호도 분기호와 같다(사용자 2026-10-01).
  const bodies = Object.fromEntries([...sets.week, ...sets.quarter].map((d) => [d.id, d.body]));
  const weeksOf = (links) => new Set(toWeekRefs(links.map((l) => `${l.id}#${l.a}`).filter(isRef), bodies).map((r) => r.split("#")[0]));
  const sentences = (t) => (t.match(/다\.["”’')]*(?=\s|$)/g) ?? []).length;
  const badShape = ["quarter", "year"].flatMap((kind) =>
    sets[kind].flatMap((d) => {
      const out = [], seen = new Map();
      for (const chunk of d.body.split(/^## /m).slice(1)) {
        const field = chunk.split("\n")[0].trim();
        const flows = [], singles = [];
        for (const item of chunk.split(/^### /m).slice(1)) {
          const num = Number(item.match(/^(\d+)\./)?.[1]);
          const at = `${field} ${num}`;
          // 흐름은 전개 칸이 있는 항목이다. 순위대로 번호를 매겨 흐름과 단발이 섞이므로 번호로 가리지 않는다.
          const flow = /\*\*전개\*\*/.test(item);
          (flow ? flows : singles).push(num);
          // 필드는 다음 필드 줄 앞까지다. 전개처럼 문단을 나눈 필드도 통째로 읽는다. 라벨 뒤 공백에
        // 줄바꿈을 넣지 않는다. 넣으면 비어 있는 필드가 다음 필드를 제 내용으로 읽는다.
          const line = (label) => item.match(new RegExp(`\\*\\*${label}\\*\\*[ \\t]*:?[ \\t]*([\\s\\S]*?)(?=\\n- \\*\\*|$)`))?.[1] ?? "";
          const links = [...line("근거").matchAll(/\]\(\.\.\/\.\.\/(\w+)\/([^/)]+)\/#(\w+-\d+)\)/g)].map(([, k, id, a]) => ({ k, id, a }));
          const own = links.filter((l) => l.k === SOURCE[kind]);
          const past = links.filter((l) => l.k === kind);
          // 주간호에 한 번도 실리지 않은 사안은 싣지 않는다(사용자 2026-12-29).
          if (!links.some((l) => l.k === "week" || (kind === "year" && l.k === "quarter"))) out.push(`${at}: 근거에 ${kind === "quarter" ? "주간호" : "분기호나 주간호"} 항목이 없다. 주간호에 실린 사안만 싣는다`);
          if (past.length > 1) out.push(`${at}: 지난 ${kind === "quarter" ? "분기호" : "연간호"} 링크가 ${past.length}개다(하나까지)`);
          if (past.length && links[0].k !== kind) out.push(`${at}: 지난 ${kind === "quarter" ? "분기호" : "연간호"} 링크가 근거 맨 앞이 아니다`);
          if (past.length && !flow) out.push(`${at}: 단발에 지난 ${kind === "quarter" ? "분기호" : "연간호"} 링크가 있다`);
          const ids = own.map((l) => l.id);
          if (new Set(ids).size !== ids.length) out.push(`${at}: 근거에 같은 ${kind === "quarter" ? "주" : "분기"}가 두 번 있다`);
          if (flow && weeksOf(kind === "year" ? links : own).size < 2) out.push(`${at}: 흐름인데 근거가 두 주에 걸치지 않는다`);
          if (!flow && new Set(ids).size > 1) out.push(`${at}: 단발인데 근거가 여러 ${kind === "quarter" ? "주" : "분기"}에 걸친다(전개로 쓴다)`);
          for (const l of own) {
            const key = `${l.id}#${l.a}`;
            if (seen.has(key)) out.push(`${at}: ${key} 를 ${seen.get(key)} 에서 이미 썼다`);
            else seen.set(key, at);
          }
          if (sentences(line("전개")) > 8) out.push(`${at}: 전개가 ${sentences(line("전개"))}문장이다(8까지)`);
          const paras = line("전개").trim() ? line("전개").trim().split(/\n\s*\n/).length : 0;
          if (flow && paras !== 3) out.push(`${at}: 전개가 ${paras}문단이다(세 문단으로 나눈다)`);
          if (sentences(line("무슨 일")) > 4) out.push(`${at}: 무슨 일이 ${sentences(line("무슨 일"))}문장이다(4까지)`);
          if (!line("왜 중요한가").trim()) out.push(`${at}: 왜 중요한가가 없다`);
          if (sentences(line("왜 중요한가")) > 2) out.push(`${at}: 왜 중요한가가 ${sentences(line("왜 중요한가"))}문장이다(2까지)`);
        }
        if (flows.length + singles.length !== 5) out.push(`${field}: ${flows.length + singles.length}건이다(5건)`);
        // 순위대로 번호를 매겨 흐름과 단발이 섞인다(분기호 사용자 2026-10-26, 연간호 2026-11-10).
      }
      return out.map((m) => `${d.id} ${m}`);
    })
  );
  if (badShape.length) errors.push(`분기호·연간호 항목이 런북과 맞지 않는다:\n  ${badShape.join("\n  ")}`);


  return { errors, warnings };
}

// 실행 기록이 없는 발행물. 런북은 기록을 발행물과 같은 커밋에 넣게 한다.
// 빠지면 통계에서 그 호가 소리 없이 빠진다.
export function missingRuns(ids, runs) {
  const have = new Set(runs.map((r) => r.week));
  return [...new Set(ids)].filter((id) => !have.has(id)).sort();
}

// 발행 전 화면 확인 기록이 없는 실행. 런북은 발행 전에 홈과 새 호를 폰 폭으로 찍어 눈으로 보고,
// 본 그림과 판정을 /tmp/<ID>/screens.json 에 적게 한다(2026-12-08 홈 목록 사고 뒤). record-run 이 screens 로
// 담는다. 이 규칙이 생긴 뒤 발행한 실행부터 본다. ok 가 true 가 아니면 깨진 화면을 본 것이니 배포하지 않는다.
export const SCREENS_FROM = "2026-12-10T00:00:00+09:00";
export function badScreens(runs) {
  return runs
    .filter((r) => typeof r.published === "string" && new Date(r.published) >= new Date(SCREENS_FROM))
    .flatMap((r) => {
      const s = r.screens;
      if (!s) return [`${r.week}: screens 가 없다`];
      const bad = [];
      if (!Array.isArray(s.seen) || !s.seen.length || !s.seen.every((x) => typeof x === "string" && x)) bad.push("seen 이 본 그림 이름 목록이 아니다");
      if (s.ok !== true) bad.push(`ok 가 true 가 아니다${s.note ? ` (${s.note})` : ""}`);
      if (s.note !== undefined && typeof s.note !== "string") bad.push("note 가 글이 아니다");
      return bad.map((b) => `${r.week}: ${b}`);
    });
}

// 사실 검사 기록의 모양이 틀린 실행. 검사를 못 돌린 주도 발행하므로 없는 것은 막지 않는다(주간 런북 14절).
// claims 는 대조한 사실의 수, wrong 은 원문과 달라 고친 수, unconfirmed 는 원문에서 찾지 못한 수다.
export function badFacts(runs) {
  const count = (n) => Number.isInteger(n) && n >= 0;
  return runs
    .filter((r) => r.facts !== undefined)
    .flatMap((r) => {
      const f = r.facts ?? {};
      if (![f.claims, f.wrong, f.unconfirmed].every(count) || !f.claims) return [`${r.week}: claims·wrong·unconfirmed 가 0 이상의 정수가 아니거나 claims 가 0 이다`];
      return f.wrong + f.unconfirmed > f.claims ? [`${r.week}: wrong 과 unconfirmed 의 합이 claims 보다 크다`] : [];
    });
}

// 분기호와 연간호의 순위 표가 없거나 규칙에 맞지 않는 실행. 런북이 분야마다 후보 사안을 근거(refs)와 함께
// /tmp/<ID>/ranking.json 에 적고 심사(judge.mjs)를 거치게 한다. record-run 이 ranking 으로 담는다. 기록은 마지막 판의 것이다.
// 후보에는 주간호에 실린 사안만 있고, 표의 앞 다섯이 본문과 같고, 꼭 봐야 할 항목이 표에 있어야 한다.
// 2026-12-11 검토에서 몇 주 떨어져 다시 실린 사안이 후보에서 빠졌는데, 표가 남지 않아 놓친 것인지 판단한 것인지 알 수 없었다.
export const RANKING_FROM = "2026-12-12T00:00:00+09:00";
// 진행 중인 판은 지난 판의 표(previous, record-run --add 가 담는다)와도 견준다. 매주 처음부터 묶던 때는
// 새 소식이 없는 사안의 묶음이 판마다 달라졌다(2026-12-21 점검). 이 규칙이 생긴 뒤의 판부터 본다.
export const PREVIOUS_FROM = "2026-12-21T00:00:00+09:00";
// 순서를 심사에 맡긴 첫 발행(2026-12-29, exp11). 앞선 표에는 심사 순서와 이유가 없다.
export const JUDGE_FROM = "2026-12-30T00:00:00+09:00";
const JUDGE_WEEK = "2026-W53";
const filled = (s) => typeof s === "string" && s.trim() !== "";
const at = (e) => (e.rank ? `rank ${e.rank} ` : "") + `"${e.topic}"`;

// 심사 순서와 이유, 순위. 후보마다 심사 순서(judge)와 이유(why)가 있고, 앞 다섯이 심사와 보도량을 합친 순서와 같아야 한다.
// 다르게 둔 사안에는 over 에 이유가 있어야 한다. size 는 심사한 수(judge.ask), mix 는 그때의 비율과 선, cmp 는 보도량 비교다.
// 국내 클릭 1위(2026-11-24)와 해외 보도량이 가장 큰 사안(2026-12-23, 분기호와 연간호는 2026-12-30)은 순서와 관계없이 싣는다.
function judgeProblems(where, list, size, mix, cmp, field) {
  const must = mustHave(field, list, mix, cmp);
  const gone = must.filter((t) => GATES.includes(t.out)).map((t) => `${where} "${t.topic}" 는 ${mustWhy(field, mix)} "${t.out}" 로 뺄 수 없다. 빼도 되는 이유는 ${MUST_OUTS.join(", ")} 뿐이다`);
  if (gone.length) return gone;
  const out = [];
  const judged = list.filter((e) => e.judge !== undefined);
  for (const e of list) {
    if (e.judge === undefined && !GATES.includes(e.out)) out.push(`${where} "${e.topic}" 에 심사 순서(judge)가 없다`);
    if (e.judge !== undefined && ([e.judge].flat().length !== size || [e.why].flat().length !== size || ![e.why].flat().every(filled))) out.push(`${where} "${e.topic}" 의 심사 순서와 이유(why)가 ${size}개씩 있지 않다`);
    if (e.out && ![...GATES, OFF, QUIET].includes(e.out)) out.push(`${where} "${e.topic}" 를 "${e.out}" 로 뺐다. 뺄 수 있는 이유는 ${GATES.join(", ")} 뿐이고, 나머지는 judge.mjs 가 "${OFF}" 나 "${QUIET}" 으로 적는다`);
  }
  if (out.length) return out;
  for (let i = 0; i < size; i++) {
    const order = judged.map((e) => [e.judge].flat()[i]).sort((a, b) => a - b);
    if (order.some((n, k) => n !== k + 1)) return [`${where} 의 심사 순서가 1부터 빠짐없이 이어지지 않는다`];
  }
  const order = blend(list, mix, cmp), five = pick(order, must);
  for (const e of list) {
    if (e.rank && five[e.rank - 1] !== e && !filled(e.over)) out.push(`${where} ${at(e)} 가 심사와 보도량으로 정한 순서와 다른데 over 에 이유가 없다. 그 자리는 "${five[e.rank - 1]?.topic}" 다`);
    if ([OFF, QUIET].includes(e.out) && order.includes(e) !== (e.out === OFF)) out.push(`${where} "${e.topic}" 의 out 이 "${e.out}" 인데 보도량 ${mix.within}위 ${e.out === OFF ? "밖" : "안"}이다`);
  }
  return out;
}

// 지난 판과 묶음이 달라졌는데 이유(change)가 없는 사안. 지난 표에 있던 근거를 나누거나 합쳤거나 사안이 표에서 사라진 것을 찾는다.
// 순서는 판마다 새로 심사하므로 보지 않는다.
export function changedTopics(table, previous) {
  const all = (t) => FIELDS.flatMap((f) => (t[f] ?? []).map((e) => ({ f, e })));
  const prior = all(previous);
  const owner = new Map(prior.flatMap((p) => p.e.refs.map((r) => [r, p])));
  const out = [];
  const seen = new Set();
  for (const { f, e } of all(table)) {
    const from = [...new Set(e.refs.map((r) => owner.get(r)).filter(Boolean))];
    from.forEach((p) => seen.add(p));
    if ((from.length > 1 || from.some((p) => p.e.refs.some((r) => !e.refs.includes(r)))) && !filled(e.change))
      out.push(`${f} "${e.topic}" 의 묶음이 지난 판(${from.map((p) => `"${p.e.topic}"`).join(", ")})과 다른데 change 에 이유가 없다`);
  }
  for (const p of prior) if (!seen.has(p)) out.push(`${p.f} 지난 판의 "${p.e.topic}" 가 표에 없다`);
  return out;
}

export function badRankings(runs, quarters, weeks, placeOf, years = [], recount = {}) {
  const counts = weekCounts(runs, recount);
  const docs = Object.fromEntries([...weeks, ...quarters].map((d) => [d.id, d.body]));
  return runs
    .filter((r) => /^\d{4}(-Q[1-4])?$/.test(r.week) && (r.ranking || (typeof r.published === "string" && new Date(r.published) >= new Date(RANKING_FROM))))
    .flatMap((r) => {
      const t = r.ranking, year = r.week.length === 4;
      if (!t) return [`${r.week}: ranking 이 없다`];
      const doc = (year ? years : quarters).find((d) => d.id === r.week);
      const items = doc ? itemsOf(doc.body) : [];
      const judged = new Date(r.published) >= new Date(JUDGE_FROM) || FIELDS.some((f) => t[f]?.some?.((e) => e?.judge !== undefined));
      const out = judged ? badJudge(r) : [];
      for (const [fi, f] of FIELDS.entries()) {
        const list = t[f];
        const where = `${r.week}: ${f}`;
        if (!Array.isArray(list) || !list.length) { out.push(`${where} 가 비었다`); continue; }
        const shape = list.flatMap((e) => {
          const name = typeof e?.topic === "string" ? e.topic : JSON.stringify(e);
          const bad = [];
          if (typeof e?.topic !== "string" || !e.topic) bad.push("topic");
          if (!Array.isArray(e?.refs) || !e.refs.length || !e.refs.every(year ? isRef : isWeekRef)) bad.push(`refs(${year ? "2026-Q4#world-3 이나 " : ""}2026-W45#world-3 꼴)`);
          const isRank = [1, 2, 3, 4, 5].includes(e?.rank), isOut = typeof e?.out === "string" && e.out !== "";
          if (isRank === isOut || (e?.rank !== undefined && !isRank) || (e?.out !== undefined && !isOut)) bad.push("rank 1~5 와 out 중 하나");
          if (!bad.length && !year && new Set(e.refs.map((x) => x.split("#")[0])).size > 1 && !filled(e.line)) bad.push("여러 주에 걸친 사안의 한 문장(line)");
          // 근거로 건 주간호가 이미 원문을 확인하고 썼다. 원문이 지금 안 열린다고 사안을 빼지 않는다(2026-12-21).
          if (isOut && /원문[^.]*(불가|못|않|안 열)/.test(e.out)) bad.push("out(원문이 안 열리는 것은 빼는 이유가 아니다)");
          return bad.length ? [`${where} "${name}" 에 ${bad.join(", ")} 가 맞지 않다`] : [];
        });
        const ranks = list.map((e) => e?.rank).filter((n) => n !== undefined);
        const lack = [1, 2, 3, 4, 5].filter((n) => ranks.filter((x) => x === n).length !== 1);
        if (lack.length) shape.push(`${where} 에 rank ${lack.join(",")} 가 하나씩 있지 않다`);
        if (shape.length) { out.push(...shape); continue; }
        // 실린 자리의 근거가 본문의 그 번호 항목 근거와 같아야 표가 본문을 설명한다. 연간호 본문은 뒷이야기의 근거로
        // 주간호를 더 걸 수 있으므로, 분기호 링크는 같고 표의 주간호는 본문에 있기만 하면 된다.
        for (const e of list.filter((e) => e.rank)) {
          const have = refsOf(items[fi]?.[e.rank - 1]).filter((x) => year || isWeekRef(x));
          const main = (refs) => refs.filter((x) => !year || !isWeekRef(x)).sort().join(" ");
          if (main(have) !== main(e.refs) || e.refs.some((x) => !have.includes(x))) out.push(`${where} ${at(e)} 의 refs 가 본문 ${f}-${e.rank} 의 근거와 다르다`);
        }
      }
      if (out.length) return out;
      out.push(...unpublished(t, docs).map((x) => `${r.week}: ${x}`));
      if (out.length) return out;
      if (judged) for (const f of FIELDS) {
        const off = t[f].filter((e) => e.judge !== undefined && e.cover !== coverOf(e.refs, docs, counts));
        out.push(...(off.length ? off.map((e) => `${r.week}: ${f} "${e.topic}" 의 보도량(cover) ${e.cover} 이 주간호 기록에서 센 ${coverOf(e.refs, docs, counts)} 와 다르다. judge.mjs apply 를 다시 돌린다`) : judgeProblems(`${r.week}: ${f}`, t[f], r.judge.ask.length, r.judge, byCover, f)));
      }
      if (!year && doc?.meta.through && (r.editions ?? 1) > 1 && new Date(r.published) >= new Date(PREVIOUS_FROM))
        out.push(...(r.previous ? changedTopics(t, r.previous).map((x) => `${r.week}: ${x}`) : [`${r.week}: previous(지난 판의 순위 표)가 없다. record-run 을 --add 로 돌린다`]));
      // 몇 주 떨어져 다시 실린 사안을 놓치지 않게, 분기호는 주간호의 분야별 1·2번을, 연간호는 분기호의 모든 항목을 표에 둔다.
      const here = placeOf({ kind: year ? "year" : "quarter", id: r.week });
      const mine = (year ? quarters : weeks).filter((d) => {
        const p = placeOf(d);
        return p.year === here.year && (year || (p.q === here.q && (!doc?.meta.through || d.id <= doc.meta.through)));
      });
      out.push(...missingItems(t, mine, year ? 5 : 2).map((x) => `${r.week}: ${x} 가 순위 표에 없다. 어느 사안의 refs 에 넣거나 후보로 더해 다시 심사한다`));
      return out;
    })
    .sort();
}

// 심사를 누가 했고(따로 띄운 agent, 띄우지 못해 세션이 직접 한 self) 무엇을 물었고(ask, 분기호와 연간호) 보도량과 어떻게 합쳤는지(weight, within, world).
const evenAsk = (ask) => Array.isArray(ask) && ask.length > 0 && ask.filter((a) => a === "buzz").length === ask.length / 2 && ask.filter((a) => a === "impact").length === ask.length / 2;
const badJudge = (r) => ((r.week.includes("-W") || evenAsk(r.judge?.ask)) && ["agent", "self"].includes(r.judge?.by) && r.judge.weight >= 0 && r.judge.weight <= 1 && r.judge.within >= 5 && r.judge.world >= 2 ? [] : [`${r.week}: judge(심사한 쪽과 합친 방법)가 없다. judge.mjs apply 를 돌리고 다시 기록한다`]);

// 선정 기록이 없거나 모자란 주간호. 런북 4절이 분야마다 후보 전부를 보도량과 함께 적게 한다. 선정 기록은
// 2026-10-08 에 정했으므로 그 뒤 첫 호인 2026-W41 부터 모양을 본다. W53 부터는 순서를 심사에 맡기므로, 후보마다
// 심사 순서와 이유가 있고 앞 다섯이 심사와 보도량을 합친 순서와 같은지 본다. 앞선 호의 순서는 발행 때의 규칙으로 이미 봤다.
const SELECTION_FROM = "2026-W41";
// 해외 보도량을 국내 신문·The Independent·CNN 의 보도 비율로, AI 보도량을 기사 수로 바꾼 첫 호(2026-12-23, exp8).
const COVERAGE_FROM = "2026-W52";
export function badSelections(runs) {
  return runs
    .filter((r) => /^\d{4}-W\d{2}$/.test(r.week) && r.week >= SELECTION_FROM)
    .flatMap((r) => {
      if (!r.selection) return [`${r.week}: selection 이 없다`];
      const judged = r.week >= JUDGE_WEEK;
      const unjudged = judged ? badJudge(r) : [];
      return unjudged.length ? unjudged : FIELDS.flatMap((f) => {
        const list = r.selection[f];
        if (!Array.isArray(list) || !list.length) return [`${r.week}: ${f} 가 비었다`];
        const where = `${r.week}: ${f}`;
        const shape = list.flatMap((t) => {
          const name = typeof t?.topic === "string" ? t.topic : JSON.stringify(t);
          const bad = [];
          if (typeof t?.topic !== "string") bad.push("topic");
          const need = r.week < COVERAGE_FROM || f === "korea" ? ["days", "outlets"] : f === "world" ? ["score"] : ["articles", "outlets", "days"];
          if (need.some((k) => typeof t?.[k] !== "number")) bad.push(need.join("·"));
          if (f === "korea" && !(Array.isArray(t?.click) && t.click.length === 2 && t.click.every((n) => typeof n === "number"))) bad.push("click");
          const isRank = [1, 2, 3, 4, 5].includes(t?.rank), isOut = typeof t?.out === "string" && t.out !== "";
          if (isRank === isOut || (t?.rank !== undefined && !isRank) || (t?.out !== undefined && !isOut)) bad.push("rank 1~5 와 out 중 하나");
          return bad.length ? [`${where} "${name}" 에 ${bad.join(", ")} 가 맞지 않다`] : [];
        });
        const ranks = list.map((t) => t?.rank);
        const lack = [1, 2, 3, 4, 5].filter((n) => ranks.filter((x) => x === n).length !== 1);
        if (lack.length) shape.push(`${where} 에 rank ${lack.join(",")} 가 하나씩 있지 않다`);
        if (shape.length) return shape;
        // 매체 보도 없는 AI 발표는 막지 않고, 실을 이유와 그 사안을 다룬 다른 매체를 over 에 남긴다(2026-10-11, exp2).
        const silent = f === "ai" ? list.filter((t) => t.rank && t.outlets === 0 && !filled(t.over)).map((t) => `${where} ${at(t)} 는 aimedia 0곳이라 over 가 있어야 한다`) : [];
        if (!judged) return silent;
        return silent.concat(judgeProblems(where, list, 1, r.judge, bySize(f), f));
      });
    })
    .sort();
}

// 발행한 주간호의 헤드라인 목록과 사안 정의가 남아 있고, 다시 센 값이 기록과 같은지 본다. 어느 후보가 얼마나
// 다뤄졌는지를 나중에 누구나 다시 셀 수 있게 한다. 다시 세기는 한 호에 0.1초 가까이 걸려 최근 네 호만 한다.
const RECOUNT_WEEKS = 4;
export function badArchives(runs, dir = "data") {
  const weeks = runs.filter((r) => /^\d{4}-W\d{2}$/.test(r.week) && r.week >= JUDGE_WEEK && r.selection).sort((a, b) => b.week.localeCompare(a.week));
  return weeks.flatMap((r, i) => {
    const lists = join(dir, "headlines", `${r.week}.md.gz`), defs = join(dir, "topics", `${r.week}.json`);
    const gone = [lists, defs].filter((f) => !existsSync(f));
    if (gone.length) return [`${r.week}: ${gone.join(", ")} 가 없다`];
    return i < RECOUNT_WEEKS ? recountProblems(r.selection, readLists(lists), parseDefs(readFileSync(defs, "utf8"))).map((x) => `${r.week}: ${x}`) : [];
  });
}

// 호마다 갖춰야 할 것. 주간호는 분야마다 5건이고 항목마다 출처가 있다. 어느 호든 영문판이 함께 있다.
// 발행 전의 check-issue 와 배포 뒤의 check-live 도 보지만, 그 단계를 건너뛴 PR 은 여기서 막는다.
export function incomplete(SETS, groups) {
  const out = [];
  for (const [kind, docs] of Object.entries(SETS.ko))
    for (const d of docs) {
      if (!SETS.en[kind].some((e) => e.id === d.id)) out.push(`${d.id} 영문판이 없다`);
      if (kind !== "week") continue;
      for (const g of groups) if (d.n[g] !== 5) out.push(`${d.id} ${g} ${d.n[g] ?? 0}건(5건이어야 한다)`);
      for (const item of d.body.split(/^### /m).slice(1))
        if (!/^- \*\*출처\*\*: .*\]\(http/m.test(item)) out.push(`${d.id} 출처가 없다: ${item.split("\n")[0]}`);
    }
  return out;
}

// 만든 사이트 검사. SITE 에 페이지를 다 쓴 뒤에 부른다.
export function checkSite({ SETS, TEXT, KINDS, SITE, CSS, runs, recount, statViews, placeOf }) {
  const KIND_NAMES = Object.keys(KINDS);
  const LANG_NAMES = Object.keys(TEXT);
  const errors = [];

  const short = incomplete(SETS, Object.keys(TEXT.ko.groups));
  if (short.length) errors.push(`호가 덜 갖춰졌다:\n  ${short.join("\n  ")}`);
  const noRun = missingRuns(LANG_NAMES.flatMap((lang) => KIND_NAMES.flatMap((kind) => SETS[lang][kind].map((d) => d.id))), runs);
  if (noRun.length) errors.push(`실행 기록이 없는 발행물: ${noRun.join(", ")}. node scripts/record-run.mjs <호> 로 남긴다.`);
  const noSel = badSelections(runs);
  if (noSel.length) errors.push(`선정 기록이 모자란 주간호:\n  ${noSel.join("\n  ")}\n  주간 런북 4절대로 /tmp/<WEEK>/selection.json 을 고치고 node scripts/record-run.mjs <WEEK> 로 다시 남긴다.`);
  const noList = badArchives(runs);
  if (noList.length) errors.push(`보관한 헤드라인 목록이 선정 기록과 맞지 않다:\n  ${noList.join("\n  ")}\n  사안 정의를 고쳤으면 count-topics --fill 부터 다시 하고 node scripts/record-run.mjs <WEEK> 로 다시 남긴다.`);
  const noRank = badRankings(runs, SETS.ko.quarter ?? [], SETS.ko.week ?? [], placeOf, SETS.ko.year ?? [], recount);
  if (noRank.length) errors.push(`분기호·연간호 순위 표가 맞지 않다:\n  ${noRank.join("\n  ")}\n  분기 런북 3절(연간호는 연간 런북 3절)대로 /tmp/<ID>/ranking.json 을 고치고 처음과 같은 record-run 명령으로 다시 남긴다.`);
  const noFacts = badFacts(runs);
  if (noFacts.length) errors.push(`사실 검사 기록이 맞지 않다:\n  ${noFacts.join("\n  ")}\n  /tmp/<WEEK>/facts.json 을 고치고 처음과 같은 record-run 명령으로 다시 남긴다.`);
  const noScreens = badScreens(runs);
  if (noScreens.length) errors.push(`발행 전 화면 확인 기록이 맞지 않다:\n  ${noScreens.join("\n  ")}\n  node scripts/screens.mjs 로 찍은 그림을 보고 /tmp/<ID>/screens.json 을 적은 뒤 처음과 같은 record-run 명령으로 다시 남긴다.`);

  // 기간별 통계가 기록을 빠뜨리거나 겹치지 않는지 본다. 분기 페이지의 표(주간호 표와
  // 분기호·연간호 표)를 모두 합치면 기록 전체와 한 번씩 맞아야 한다.
  const tableWeeks = (v) =>
    [...readFileSync(join(SITE, v.path, "index.html"), "utf8").matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)]
      .flatMap((t) => [...t[1].matchAll(/<tr[^>]*>\s*<td>([^<]+)<\/td>/g)].map((m) => m[1]));
  const inQuarters = statViews.filter((v) => v.q).flatMap(tableWeeks).sort();
  const expected = runs.map((r) => r.week).sort();
  if (inQuarters.join() !== expected.join() || statViews.some((v) => tableWeeks(v).length !== v.runs.length)) errors.push(`기간별 통계 표가 기록과 다르다. 기록 ${expected.length}개, 분기 표 합 ${inQuarters.length}개.`);

  // 목차가 항목을 빠짐없이 가리키는지 본다. 목차는 빌드가 만든 HTML 을 다시 읽어
  // 만들므로, 항목 마크업이 바뀌면 목차가 오류 없이 비거나 모자랄 수 있다. 원고의 항목
  // 수(보통 15개)와 목차 줄 수가 같아야 한다.
  const badToc = LANG_NAMES.flatMap((lang) => KIND_NAMES.flatMap((kind) =>
    SETS[lang][kind].flatMap((d) => {
      const html = readFileSync(join(SITE, TEXT[lang].dir, kind, d.id, "index.html"), "utf8");
      const want = Object.values(d.n).reduce((a, b) => a + b, 0);
      const lines = (html.match(/<nav class="toc"[\s\S]*?<\/nav>/)?.[0].match(/<li>/g) ?? []).length;
      return lines === want ? [] : [`${TEXT[lang].dir}${d.id} 항목 ${want} · 목차 ${lines}`];
    })
  ));
  if (badToc.length) errors.push(`목차가 항목과 맞지 않는다: ${badToc.join(", ")}. 항목 마크업이 바뀌었는지 본다.`);


  // ---------- 쓰이지 않는 스타일 ----------
  // CSS 에 정의된 클래스가 어느 페이지에도 없으면 빌드를 멈춘다. 마크업의 클래스 이름이
  // 바뀌면 스타일이 오류 없이 떨어져 나간다. 52dcefa 가 번호 배지를 그렇게 지웠다.
  // 아래는 특정 내용이 있을 때만 나오는 클래스라, 지금 콘텐츠에 없어도 정상이다.
  const CONDITIONAL = new Set([
    "quarter", // 분기호가 있을 때
    "year", // 연간호가 있을 때
    "empty", // 목록이나 기록이 비었을 때
    "pending", "note", // 새 분기의 1~3주차, 진행 중 분기호가 나오기 전
    "counts", "issue-meta", // 건수가 국내·해외·AI 5건씩이 아닌 호
    "issue-note", // 빠진 분기가 있는 연간호
    "wide", "plot", "yaxis", "scroll", // 한 그래프의 막대가 본문 폭을 넘을 때
    "old", "more-toggle", "more", // 기록이 16개를 넘을 때
  ]);
  const usedClasses = new Set();
  for (const f of readdirSync(SITE, { recursive: true }))
    if (f.endsWith(".html"))
      for (const m of readFileSync(join(SITE, f), "utf8").matchAll(/class="([^"]*)"/g))
        for (const c of m[1].split(/\s+/)) usedClasses.add(c);
  const cssSelectors = CSS.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{[^{}]*\}/g, "{}");
  const unusedClasses = [...new Set([...cssSelectors.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))]
    .filter((c) => !usedClasses.has(c) && !CONDITIONAL.has(c));
  // 취소선이 다시 생기면 빌드를 멈춘다. 마크다운 변환기를 바꾸거나 올릴 때 위 설정이 빠질 수 있다.
  const struck = readdirSync(SITE, { recursive: true }).filter(
    (f) => f.endsWith(".html") && readFileSync(join(SITE, f), "utf8").includes("<del>")
  );
  if (struck.length) errors.push(`취소선이 렌더링됐다: ${struck.join(", ")}. 물결표가 취소선으로 바뀌었는지 본다.`);
  if (unusedClasses.length) errors.push(`쓰이지 않는 CSS 클래스: ${unusedClasses.join(", ")}. 마크업의 클래스 이름이 바뀌었는지 본다.`);

  // ---------- 화면 ----------
  errors.push(...checkSelectedFill(SITE, CSS), ...checkThemeContrast(CSS), ...checkStickyHover(CSS));


  return errors;
}

// 고른 탭·칩은 채워서 보인다. HTML 에 "X on" 으로 나오는 클래스마다 CSS 의 .X.on 에 배경이 있어야
// 한다. 통계의 연도 탭(yr)만 채움이 빠져 굵은 글씨로 남은 적이 있다(2026-10-05).
export function checkSelectedFill(SITE, CSS) {
  const selected = new Set();
  for (const f of readdirSync(SITE, { recursive: true }))
    if (f.endsWith(".html"))
      for (const m of readFileSync(join(SITE, f), "utf8").matchAll(/class="([^"]*)"/g)) {
        const cls = m[1].split(/\s+/);
        if (cls.includes("on")) for (const c of cls) if (c !== "on") selected.add(c);
      }
  const rules = [...CSS.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const filled = (c) => rules.some(([, sel, body]) => sel.split(",").some((s) => new RegExp(`\\.${c}\\.on\\b`).test(s)) && /background\s*:/.test(body));
  const missing = [...selected].filter((c) => !filled(c));
  return missing.length ? [`고른 상태에 배경이 없는 클래스: ${missing.map((c) => `.${c}.on`).join(", ")}. 고른 탭·칩은 채워서 보인다.`] : [];
}

// 화면 색의 명암비. 밝은 화면과 어두운 화면 각각에서 바탕(--bg)과 견준다.
// - 글씨: --text·--dim·--muted 는 작은 글씨 대비 기준(4.5:1) 이상. 회색 글씨가 흐렸다(2026-10-05).
// - 선: --line 은 LINE_CONTRAST 이상. 1.2~1.4 이던 때는 선이 있는지 알기 어려웠다(2026-10-05).
// - 눌림·현재 표시: --press 는 PRESS_CONTRAST 이상. --sunken(1.1 안팎)을 쓰던 때는 폰에서 거의 안 보였다(2026-10-05).
const TEXT_CONTRAST = 4.5;
const LINE_CONTRAST = 2.5;
const PRESS_CONTRAST = 1.25;
export function checkThemeContrast(CSS) {
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // --press 는 :root 에 한 번만 color-mix 로 정하고, 테마마다 그 테마의 --line·--bg 로 다시 계산된다.
  const pressMix = CSS.match(/--press:\s*color-mix\(in srgb,\s*var\(--line\)\s*([\d.]+)%,\s*var\(--bg\)\)/);
  const mix = (a, b, w) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * w + parseInt(b.slice(i, i + 2), 16) * (1 - w)).toString(16).padStart(2, "0")).join("");
  const out = [];
  if (!pressMix) out.push("--press 를 color-mix(in srgb, var(--line) N%, var(--bg)) 로 찾지 못했다. 정하는 방식이 바뀌었으면 이 검사를 고친다.");
  for (const block of CSS.match(/\{[^{}]*--line:[^{}]*\}/g) ?? []) {
    const get = (name) => block.match(new RegExp(`--${name}:(#[0-9a-f]{6})`, "i"))?.[1];
    const bg = get("bg"), line = get("line");
    if (!bg || !line) { out.push(`--line 과 --bg 를 같은 블록에서 #rrggbb 로 정해야 명암비를 볼 수 있다: ${block.slice(0, 60)}`); continue; }
    for (const name of ["text", "dim", "muted"]) {
      const c = get(name);
      if (!c) out.push(`--${name} 을 --bg 와 같은 블록에서 #rrggbb 로 정해야 명암비를 볼 수 있다.`);
      else if (ratio(c, bg) < TEXT_CONTRAST) out.push(`글씨 색 --${name} ${c} 이 바탕 ${bg} 에서 명암비 ${ratio(c, bg).toFixed(2)} 로 흐리다(${TEXT_CONTRAST} 이상).`);
    }
    if (ratio(line, bg) < LINE_CONTRAST) out.push(`선 색 ${line} 이 바탕 ${bg} 에서 명암비 ${ratio(line, bg).toFixed(2)} 로 흐리다(${LINE_CONTRAST} 이상).`);
    if (pressMix) {
      const press = mix(line, bg, pressMix[1] / 100);
      if (ratio(press, bg) < PRESS_CONTRAST) out.push(`눌림 색 ${press} 이 바탕 ${bg} 에서 명암비 ${ratio(press, bg).toFixed(2)} 로 흐리다(${PRESS_CONTRAST} 이상).`);
    }
  }
  if (!/--line:/.test(CSS)) out.push("CSS 에서 --line 을 찾지 못했다.");
  // 어두운 화면은 기기 설정과 버튼 선택으로 두 번 정하므로 같은 말이 겹칠 수 있다.
  return [...new Set(out)];
}

// 배경을 바꾸는 호버는 마우스가 있을 때만 준다. 폰에서는 누른 뒤 다른 곳을 누를 때까지 :hover 가
// 남아, 다크모드 버튼에 강조가 남아 있었다(2026-10-05). 그런 규칙은 @media (hover:hover) 안에 둔다.
export function checkStickyHover(CSS) {
  let rest = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  for (let m; (m = rest.match(/@media\s*\(hover:\s*hover\)\s*\{/)); ) {
    let i = m.index + m[0].length, depth = 1;
    while (depth && i < rest.length) depth += rest[i] === "{" ? 1 : rest[i] === "}" ? -1 : 0, i++;
    rest = rest.slice(0, m.index) + rest.slice(i);
  }
  const bad = [...rest.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, sel, body]) => /:hover/.test(sel) && /background(-color)?\s*:/.test(body))
    .map(([, sel]) => sel.trim());
  return bad.length ? [`배경을 바꾸는 호버가 @media (hover:hover) 밖에 있다: ${bad.join(" / ")}. 폰에서 누른 뒤에도 강조가 남는다.`] : [];
}
