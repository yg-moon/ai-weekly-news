// 사안별 보도량을 센다. 사안 묶기는 사람이 정규식으로 하고, 세기는 이 도구가 한다.
// 정기 발행과 백필이 같은 셈을 쓰게 한다. RUNBOOK_WEEKLY 2절·4절 참고.
//
//   node scripts/count-topics.mjs /tmp/<WEEK> <사안정의.json> [--detail] [--exclude <정규식>] [--fill <selection.json>]
//
// 입력 폴더는 collect-headlines 출력(front.md, papers.md, domestic.md, world.md, cnn.md, aimedia.md)이다.
// 사안 정의는 JSON 배열이다. pattern·exclude 는 제목에 거는 정규식(대소문자 무시)이다.
//   [{ "field": "korea|world|ai", "topic": "사안 이름", "pattern": "정규식", "exclude": "선택" }]
// .tsv 도 받는다(사안<TAB>정규식[<TAB>제외], 분야는 korea). 실험 data 의 topics.tsv 형식이다.
//
// 출력(stdout)은 분야별 목록이다. 큰 순서로 정렬한다. --fill 은 selection.json 의 사안마다 이 숫자를 채워 넣는다.
// 사안 이름이 정의와 같아야 하고, 없는 이름이 있으면 파일을 고치지 않고 멈춘다. rank·out·over 는 건드리지 않는다.
// korea  days·outlets = 1면(front)에 실린 날 수·신문 수. 창은 수집기가 정해 front.md 에 담은 그대로다.
//        click = [날, 곳] 네이버 랭킹(domestic). yna = 신문 없는 날 연합 주요뉴스에 걸린 건수(참고).
//        articles = 1면 기사 수(참고).
// world  score = 국내 신문·The Independent·CNN 세 곳 보도 비율의 평균(0~100) — 해외 보도량 그 자체다.
//        papers = 모든 면 가운데 하나라도 다룬 (날짜, 신문) 쌍의 비율, ind·cnn = 다룬 날의 비율. 모두 %.
//        분모는 받은 만큼이다. 휴간이나 하루 수집 실패가 있어도 값이 내려가지 않고, 통째로 못 받은 곳은 평균에서 뺀다.
//        Wikipedia 는 후보를 찾는 데만 쓰고 세지 않는다(experiments/exp8-quality-metrics).
//        국내 신문은 한국어, 나머지는 영어 제목이라 정의의 pattern 에 두 언어를 함께 적는다.
// ai     articles = aimedia 기사 수 — AI 보도량 그 자체다. 같으면 매체 수(outlets), 날 수(days)로 가른다.
// --detail 은 사안마다 걸린 제목을 stderr 로 낸다(F 1면, Y 연합, C 클릭, P 신문 모든 면, I Independent, N CNN, A 매체).
// 오탐은 정의의 exclude 나 --exclude(모든 사안에 적용)로 뺀다.

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// 헤드라인 파일 하나를 항목 목록으로 바꾼다. 파일 안의 "# <소스>" 머리가 소스를 정하고,
// 없으면 fallback(파일 이름)을 쓴다. 항목: { source, kind, day, outlet, title, urls }
export function parseHeadlines(text, fallback) {
  const out = [];
  let source = fallback;
  let day = null;
  let group = null;
  let last = null;
  for (const line of text.split("\n")) {
    let m;
    if ((m = line.match(/^# (\w+)\s*$/))) {
      source = m[1];
      day = group = last = null;
    } else if ((m = line.match(/^## (\d{4}-\d\d-\d\d)/))) {
      day = m[1];
      group = last = null;
    } else if (line.startsWith("### ")) {
      group = line.slice(4).trim();
      last = null;
    } else if (line.startsWith("- ") && group) {
      const it = itemOf(source, day, group, line.slice(2).trim());
      if (it) out.push((last = it));
      else last = null;
    } else if (last && /^\s+https?:\/\//.test(line)) {
      last.urls.push(line.trim());
    }
  }
  return out;
}

function itemOf(source, day, group, title) {
  const g = group.match(/^(\d{4}-\d\d-\d\d)\b(?:\s*\([^)]*\))?\s*·\s*(.+)$/);
  const base = { source, title, urls: [] };
  if (source === "domestic") return day ? { ...base, kind: "click", day, outlet: group } : null;
  if (!g) return null;
  const [, d, rest] = g;
  if (source === "front") {
    if (/연합뉴스 주요뉴스/.test(rest)) return { ...base, kind: "yna", day: d, outlet: "연합뉴스" };
    return { ...base, kind: "front", day: d, outlet: rest.replace(/\s*A1$/, "") };
  }
  if (source === "world") {
    if (rest === "The Independent") return { ...base, kind: "independent", day: d, outlet: "independent.co.uk" };
    return { ...base, kind: "wiki", day: d, outlet: null };
  }
  if (source === "papers") return { ...base, kind: "paper", day: d, outlet: rest };
  if (source === "cnn") return { ...base, kind: "cnn", day: d, outlet: "cnn.com" };
  if (source === "aimedia") return { ...base, kind: "aimedia", day: d, outlet: rest };
  return null;
}

// 사안 정의 파일을 읽는다. JSON 배열, 또는 실험 형식의 TSV.
export function parseDefs(text, name = "") {
  const defs = name.endsWith(".tsv")
    ? text.split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => {
        const [topic, pattern, exclude] = l.split("\t");
        return { field: "korea", topic: topic.trim(), pattern: pattern?.trim(), exclude: exclude?.trim() || undefined };
      })
    : JSON.parse(text);
  if (!Array.isArray(defs)) throw new Error("사안 정의는 배열이어야 한다");
  for (const d of defs) {
    if (!["korea", "world", "ai"].includes(d.field)) throw new Error(`"${d.topic}" 의 field 가 korea|world|ai 가 아니다`);
    if (!d.topic || !d.pattern) throw new Error(`topic 과 pattern 이 필요하다: ${JSON.stringify(d)}`);
  }
  return defs;
}

const KINDS = { korea: ["front", "yna", "click"], world: ["paper", "independent", "cnn"], ai: ["aimedia"] };
const size = (field, t) =>
  field === "korea" ? [t.outlets, t.days, t.click[1], t.click[0]] : field === "world" ? [t.score, t.papers] : [t.articles, t.outlets, t.days];
const unit = (i) => `${i.day}\t${i.outlet}`;

// 사안마다 센다. 반환: { result: { korea, world, ai }, hits: [{ field, topic, items }] }
export function countTopics(items, defs, { exclude } = {}) {
  const global = exclude ? new RegExp(exclude, "i") : null;
  const result = { korea: [], world: [], ai: [] };
  const units = Object.fromEntries(KINDS.world.map((k) => [k, new Set(items.filter((i) => i.kind === k).map(unit)).size]));
  const hits = [];
  for (const d of defs) {
    const re = new RegExp(d.pattern, "i");
    const ex = d.exclude ? new RegExp(d.exclude, "i") : null;
    // The Verge 사이트맵은 같은 기사를 한 날에 두 번 싣기도 한다. 같은 날·매체·제목은 한 건이다.
    const seen = new Set();
    // 1면 제목에 호환 한자(李 U+F9E1)가 섞여 정의의 李 와 어긋난다(2026-10-11). NFKC 로 맞춰 견준다.
    const hit = items.filter((i) => {
      const t = i.title.normalize("NFKC");
      if (!KINDS[d.field].includes(i.kind) || !re.test(t) || ex?.test(t) || global?.test(t)) return false;
      const key = `${i.kind}\t${i.day}\t${i.outlet}\t${i.title}`;
      return !seen.has(key) && seen.add(key);
    });
    hits.push({ field: d.field, topic: d.topic, items: hit });
    const of = (kind) => hit.filter((i) => i.kind === kind);
    const distinct = (list, key) => new Set(list.map(key)).size;
    if (d.field === "korea") {
      const f = of("front"), c = of("click");
      result.korea.push({
        topic: d.topic,
        days: distinct(f, (i) => i.day),
        outlets: distinct(f, (i) => i.outlet),
        click: [distinct(c, (i) => i.day), distinct(c, (i) => i.outlet)],
        yna: of("yna").length,
        articles: f.length,
      });
    } else if (d.field === "world") {
      const share = (kind) => (units[kind] ? (100 * distinct(of(kind), unit)) / units[kind] : null);
      const parts = KINDS.world.map(share);
      const got = parts.filter((v) => v !== null);
      const [papers, ind, cnn] = parts.map((v) => (v === null ? null : Math.round(v)));
      result.world.push({ topic: d.topic, score: got.length ? Math.round(got.reduce((a, b) => a + b, 0) / got.length) : 0, papers, ind, cnn });
    } else {
      result.ai.push({ topic: d.topic, days: distinct(hit, (i) => i.day), outlets: distinct(hit, (i) => i.outlet), articles: hit.length });
    }
  }
  for (const [field, list] of Object.entries(result))
    list.sort((a, b) => {
      const x = size(field, a), y = size(field, b);
      const k = x.findIndex((v, j) => v !== y[j]);
      return k < 0 ? 0 : y[k] - x[k];
    });
  return { result, hits };
}

// 선정 기록에 담는 숫자. 나머지(yna, 국내 articles)는 참고로만 낸다.
const RECORDED = { korea: ["days", "outlets", "click"], world: ["score", "papers", "ind", "cnn"], ai: ["days", "outlets", "articles"] };

// 선정 기록의 사안마다 센 숫자를 채운다. missing 은 보도량이 분야 상위 다섯인데 기록에 없는 사안이다. 빌드는
// 기록에 적힌 것만 보므로 빠뜨린 큰 사안은 여기서만 드러난다. 반환: { filled, problems, missing }
export function fillSelection(selection, result) {
  const problems = [];
  const filled = {};
  for (const [field, list] of Object.entries(selection)) {
    if (!RECORDED[field] || !Array.isArray(list)) {
      problems.push(`분야 이름이나 모양이 다르다: ${field}`);
      continue;
    }
    filled[field] = list.map((e) => {
      const same = result[field].filter((t) => t.topic === e.topic);
      if (same.length !== 1) problems.push(`${field} "${e.topic}": 사안 정의에 ${same.length ? "같은 이름이 둘 이상이다" : "없다"}`);
      const { topic, ...rest } = e;
      for (const k of RECORDED[field]) delete rest[k];
      return { topic, ...Object.fromEntries(RECORDED[field].map((k) => [k, same[0]?.[k]])), ...rest };
    });
  }
  const missing = Object.keys(filled).flatMap((field) => result[field].slice(0, 5)
    .flatMap((t, i) => (filled[field].some((e) => e.topic === t.topic) ? [] : [`${field} ${i + 1}위 "${t.topic}"`])));
  return { filled, problems, missing };
}

const MARK = { front: "F", yna: "Y", click: "C", paper: "P", independent: "I", cnn: "N", aimedia: "A" };
export function formatDetail(hits) {
  const order = Object.keys(MARK);
  return hits
    .map(({ field, topic, items }) => {
      const lines = [...items]
        .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.day.localeCompare(b.day))
        .map((i) => `  ${MARK[i.kind]} ${i.day.slice(5).replace("-", "")} ${i.outlet} ${i.title}`);
      return [`## ${field} ${topic} (${items.length}건)`, ...lines].join("\n");
    })
    .join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const ei = args.indexOf("--exclude");
  const exclude = ei >= 0 ? args[ei + 1] : undefined;
  const fi = args.indexOf("--fill");
  const fill = fi >= 0 ? args[fi + 1] : undefined;
  const [dir, defsFile] = args.filter((a, i) => !a.startsWith("--") && !(ei >= 0 && i === ei + 1) && !(fi >= 0 && i === fi + 1));
  if (!dir || !defsFile || (fi >= 0 && !fill)) {
    console.error("usage: node scripts/count-topics.mjs /tmp/<WEEK> <사안정의.json|.tsv> [--detail] [--exclude <정규식>] [--fill <selection.json>]");
    process.exit(1);
  }
  const items = readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .flatMap((f) => parseHeadlines(readFileSync(join(dir, f), "utf8"), f.replace(/\.md$/, "")));
  const defs = parseDefs(readFileSync(defsFile, "utf8"), defsFile);
  // 셀 원천이 없으면 0 으로 나온다. 0 을 '보도 없음'으로 읽지 않게 알린다.
  const need = { front: "korea", click: "korea", paper: "world", independent: "world", cnn: "world", aimedia: "ai" };
  for (const [kind, field] of Object.entries(need))
    if (defs.some((d) => d.field === field) && !items.some((i) => i.kind === kind))
      console.error(`경고: ${dir} 에 ${kind} 항목이 없다. ${field === "world" ? "해외 보도량이 나머지로만 계산된다" : `${field} 의 그 값은 0 으로 나온다`}.`);
  const { result, hits } = countTopics(items, defs, { exclude });
  if (args.includes("--detail")) console.error(formatDetail(hits));
  // 사안 하나를 한 줄로 낸다.
  const block = (list) => (list.length ? `[\n${list.map((t) => `  ${JSON.stringify(t)}`).join(",\n")}\n ]` : "[]");
  const text = (sets) => `{\n${Object.entries(sets).map(([f, l]) => ` "${f}": ${block(l)}`).join(",\n")}\n}`;
  console.log(text(result));
  if (fill) {
    const { filled, problems, missing } = fillSelection(JSON.parse(readFileSync(fill, "utf8")), result);
    if (problems.length) {
      console.error(`${fill} 를 채우지 않았다:\n  ${problems.join("\n  ")}`);
      process.exit(1);
    }
    writeFileSync(fill, text(filled) + "\n");
    console.error(`${fill} 에 숫자를 채웠다.`);
    if (missing.length) console.error(`경고: 보도량 상위 다섯인데 기록에 없다. 뺀 이유(out)와 함께 적고 다시 채운다:\n  ${missing.join("\n  ")}`);
  }
}
