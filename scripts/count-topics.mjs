// 사안별 보도량을 센다. 사안 묶기는 사람이 정규식으로 하고, 세기는 이 도구가 한다.
// 정기 발행과 백필이 같은 셈을 쓰게 한다. RUNBOOK_WEEKLY 2절·4절 참고.
//
//   node scripts/count-topics.mjs /tmp/<WEEK> <사안정의.json> [--detail] [--fill <selection.json>]
//   node scripts/count-topics.mjs data/headlines/<WEEK>.md.gz data/topics/<WEEK>.json --detail   # 지난 호를 다시 셀 때
//
// 입력은 collect-headlines 출력(front.md, papers.md, domestic.md, world.md, cnn.md, aimedia.md)이 든 폴더이거나,
// 발행한 호의 목록을 보관한 파일(data/headlines, record-run 이 만든다)이다.
// 사안 정의는 JSON 배열이다. pattern·exclude 는 제목에 거는 정규식(대소문자 무시)이다.
//   [{ "field": "korea|world|ai", "topic": "사안 이름", "pattern": "정규식", "exclude": "선택" }]
// .tsv 도 받는다(사안<TAB>정규식[<TAB>제외], 분야는 korea). 실험 data 의 topics.tsv 형식이다.
//
// 출력(stdout)은 분야별 목록이다. 큰 순서로 정렬한다. --fill 은 정의한 사안마다 이 숫자와 대표 제목(titles)을
// selection.json 에 채운다. 파일이나 사안이 없으면 만든다. 정의에 없는 이름이 있으면 고치지 않고 멈춘다.
// 나머지 칸(out, judge, rank 등)은 건드리지 않는다.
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
// 오탐은 정의의 exclude 로 뺀다.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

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

// 목록이 든 폴더나 보관 파일(.md.gz)을 항목 목록으로 읽는다. 폴더의 다른 문서(심사표, 원고)에는 항목이 없다.
export function readLists(path) {
  if (path.endsWith(".gz")) return parseHeadlines(gunzipSync(readFileSync(path)).toString("utf8"), "");
  return readdirSync(path)
    .filter((f) => f.endsWith(".md"))
    .flatMap((f) => parseHeadlines(readFileSync(join(path, f), "utf8"), f.replace(/\.md$/, "")));
}

const KINDS = { korea: ["front", "yna", "click"], world: ["paper", "independent", "cnn"], ai: ["aimedia"] };
const size = (field, t) =>
  field === "korea" ? [t.outlets, t.days, t.click[1], t.click[0]] : field === "world" ? [t.score, t.papers] : [t.articles, t.outlets, t.days];
const unit = (i) => `${i.day}\t${i.outlet}`;

// 사안마다 센다. 반환: { result: { korea, world, ai }, hits: [{ field, topic, items }] }
export function countTopics(items, defs) {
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
      if (!KINDS[d.field].includes(i.kind) || !re.test(t) || ex?.test(t)) return false;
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
export const RECORDED = { korea: ["days", "outlets", "click"], world: ["score", "papers", "ind", "cnn"], ai: ["days", "outlets", "articles"] };

// 사안을 대표하는 제목 셋. 보도량을 세는 종류를 KINDS 순서로 보고, 그 주에 고르게 흩어지게 뽑는다.
export function sampleTitles(field, items, n = 3) {
  const out = [];
  for (const kind of KINDS[field]) {
    const left = [...new Set(items.filter((i) => i.kind === kind).sort((a, b) => a.day.localeCompare(b.day)).map((i) => i.title))].filter((t) => !out.includes(t));
    const k = Math.min(n - out.length, left.length);
    for (let i = 0; i < k; i++) out.push(left[k === 1 ? 0 : Math.round((i * (left.length - 1)) / (k - 1))]);
  }
  return out;
}

// 선정 기록에 정의한 사안을 모두 넣고, 사안마다 센 숫자와 대표 제목을 채운다. 반환: { filled, problems }
export function fillSelection(selection, { result, hits }) {
  const problems = Object.keys(selection).filter((f) => !RECORDED[f] || !Array.isArray(selection[f])).map((f) => `분야 이름이나 모양이 다르다: ${f}`);
  const filled = {};
  for (const field of Object.keys(RECORDED)) {
    const list = Array.isArray(selection[field]) ? selection[field] : [];
    const fresh = result[field].filter((t) => !list.some((e) => e.topic === t.topic)).map(({ topic }) => ({ topic }));
    filled[field] = [...list, ...fresh].map((e) => {
      const same = result[field].filter((t) => t.topic === e.topic);
      if (same.length !== 1) problems.push(`${field} "${e.topic}": 사안 정의에 ${same.length ? "같은 이름이 둘 이상이다" : "없다"}`);
      const { topic, titles, ...rest } = e;
      for (const k of RECORDED[field]) delete rest[k];
      const found = hits.find((h) => h.field === field && h.topic === topic)?.items ?? [];
      return { topic, ...Object.fromEntries(RECORDED[field].map((k) => [k, same[0]?.[k]])), titles: sampleTitles(field, found), ...rest };
    });
  }
  return { filled, problems };
}

// 발행한 호의 목록을 한 파일로 묶는다. 읽은 목록은 그대로 담는다. 신문 모든 면(papers)은 통독하지 않고 세기만 하므로
// 사안에 걸린 제목과, 비율의 분모가 맞도록 (날짜, 신문)마다 첫 제목만 담는다. 다시 세면 같은 값이 나온다.
const LISTS = ["domestic", "front", "papers", "world", "cnn", "tech", "ai", "aimedia"];
export function packLists(dir, defs) {
  const re = defs.filter((d) => d.field === "world").map((d) => [new RegExp(d.pattern, "i"), d.exclude ? new RegExp(d.exclude, "i") : null]);
  const texts = LISTS.filter((name) => existsSync(join(dir, `${name}.md`))).map((name) => {
    const text = readFileSync(join(dir, `${name}.md`), "utf8");
    if (name !== "papers") return /^# \w+\s*$/m.test(text) ? text : `# ${name}\n${text}`;
    const units = new Map();
    for (const i of parseHeadlines(text, name)) {
      const t = i.title.normalize("NFKC"), list = units.get(unit(i));
      if (!list) units.set(unit(i), [i.title]);
      else if (re.some(([p, ex]) => p.test(t) && !ex?.test(t))) list.push(i.title);
    }
    return `# papers\n${[...units].map(([u, titles]) => `\n### ${u.replace("\t", " · ")}\n${titles.map((t) => `- ${t}\n`).join("")}`).join("")}`;
  });
  return gzipSync(texts.join("\n"), { level: 9 });
}

// 보관한 목록으로 다시 센 값이 기록과 다른 사안.
export function recountProblems(selection, items, defs) {
  const { result } = countTopics(items, defs);
  return Object.entries(RECORDED).flatMap(([field, keys]) => (selection[field] ?? []).flatMap((e) => {
    const got = result[field].find((t) => t.topic === e.topic);
    const show = (t) => JSON.stringify(keys.map((k) => t?.[k] ?? null));
    return show(got) === show(e) ? [] : [`${field} "${e.topic}" 기록 ${show(e)}, 다시 센 값 ${got ? show(got) : "없음(사안 정의에 없다)"}`];
  }));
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
  const fi = args.indexOf("--fill");
  const fill = fi >= 0 ? args[fi + 1] : undefined;
  const [from, defsFile] = args.filter((a, i) => !a.startsWith("--") && !(fi >= 0 && i === fi + 1));
  if (!from || !defsFile || (fi >= 0 && !fill)) {
    console.error("usage: node scripts/count-topics.mjs </tmp/<WEEK>|<보관 파일>.md.gz> <사안정의.json|.tsv> [--detail] [--fill <selection.json>]");
    process.exit(1);
  }
  const items = readLists(from);
  const defs = parseDefs(readFileSync(defsFile, "utf8"), defsFile);
  // 셀 원천이 없으면 0 으로 나온다. 0 을 '보도 없음'으로 읽지 않게 알린다.
  const need = { front: "korea", click: "korea", paper: "world", independent: "world", cnn: "world", aimedia: "ai" };
  for (const [kind, field] of Object.entries(need))
    if (defs.some((d) => d.field === field) && !items.some((i) => i.kind === kind))
      console.error(`경고: ${from} 에 ${kind} 항목이 없다. ${field === "world" ? "해외 보도량이 나머지로만 계산된다" : `${field} 의 그 값은 0 으로 나온다`}.`);
  const counted = countTopics(items, defs);
  if (args.includes("--detail")) console.error(formatDetail(counted.hits));
  // 사안 하나를 한 줄로 낸다.
  const block = (list) => (list.length ? `[\n${list.map((t) => `  ${JSON.stringify(t)}`).join(",\n")}\n ]` : "[]");
  const text = (sets) => `{\n${Object.entries(sets).map(([f, l]) => ` "${f}": ${block(l)}`).join(",\n")}\n}`;
  console.log(text(counted.result));
  if (fill) {
    const { filled, problems } = fillSelection(existsSync(fill) ? JSON.parse(readFileSync(fill, "utf8")) : {}, counted);
    if (problems.length) {
      console.error(`${fill} 를 채우지 않았다:\n  ${problems.join("\n  ")}`);
      process.exit(1);
    }
    writeFileSync(fill, text(filled) + "\n");
    console.error(`${fill} 에 ${Object.entries(filled).map(([f, l]) => `${f} ${l.length}`).join(", ")}개 사안의 숫자와 대표 제목을 채웠다.`);
  }
}
