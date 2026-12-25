// 품질 페이지의 값. 언론이 크게 다룬 다섯 사안 가운데 몇 건을 실었는지 주마다 센다.
// 값은 실행 기록의 selection 에서 나온다. 해외와 AI 를 지금 방식으로 세지 않던 W42~W51 은
// 다시 센 값(data/quality-backfill.json)을 쓴다. 실행 기록은 발행 때의 값이라 고치지 않는다.
// names 는 그때 기록에 없던 영어 이름이다. 만든 방법은 experiments/exp8-quality-metrics 에 있다.

export const QUALITY_FROM = "2026-W42";
const EN_FROM = "2026-W52";
export const WEEKS_SHOWN = 13;
export const FIELDS = ["korea", "world", "ai"];

// 보도량이 큰 순서. 국내는 1면 신문 수, 해외는 세 곳의 보도 비율, AI 는 기사 수다.
const SIZE = {
  korea: (t) => [t.outlets, t.days, t.click?.[1] ?? 0, t.click?.[0] ?? 0],
  world: (t) => [t.score, t.papers ?? 0],
  ai: (t) => [t.articles, t.outlets, t.days],
};

// 한 분야의 상위 다섯. 다른 분야나 다른 항목으로 실린 사안(중복)은 자리를 차지하지 않는다.
// 값이 같으면 실린 사안이 먼저다. 지금 방식으로 센 값이 없으면 null.
export function topFive(field, list) {
  const size = SIZE[field];
  const rest = (list ?? []).filter((t) => t.out !== "중복");
  if (rest.length < 5 || rest.some((t) => typeof size(t)[0] !== "number")) return null;
  return [...rest]
    .sort((a, b) => {
      const x = size(a), y = size(b);
      const i = x.findIndex((v, k) => v !== y[k]);
      return i < 0 ? Boolean(b.rank) - Boolean(a.rank) : y[i] - x[i];
    })
    .slice(0, 5);
}

// 주마다 { week, top: { korea, world, ai }, facts }. 최근 것이 뒤에 온다.
export function qualityWeeks(runs, backfill = {}) {
  return runs
    .filter((r) => /^\d{4}-W\d{2}$/.test(r.week) && r.week >= QUALITY_FROM && r.selection)
    .sort((a, b) => a.week.localeCompare(b.week))
    .map((r) => {
      const old = backfill[r.week] ?? {};
      const named = (list) => list?.map((t) => (old.names?.[t.topic] ? { ...t, en: old.names[t.topic] } : t));
      const top = Object.fromEntries(FIELDS.map((f) => [f, topFive(f, named(old[f] ?? r.selection[f]))]));
      return { week: r.week, top, facts: r.facts ?? old.facts };
    });
}

// 사실 정확도에 보일 검사. 가장 최근 주의 것과, 여러 호를 한꺼번에 대조한 것(label 이 있다)이다. 새것이 앞에 온다.
export function factChecks(weeks) {
  const got = weeks.filter((w) => w.facts);
  return got.filter((w, i) => i === got.length - 1 || w.facts.label).reverse();
}

// 전체 사실 가운데 맞음·어긋남·확인 못 함의 비율(%, 소수 첫째 자리). 맞음은 나머지로 내서 셋을 더하면 100 이 된다.
export function factRates({ claims, wrong, unconfirmed }) {
  const tenth = (n) => Math.round((1000 * n) / claims);
  const w = tenth(wrong), u = tenth(unconfirmed);
  return [1000 - w - u, w, u].map((n) => (n / 10).toFixed(1));
}

// 해외 비율이 가장 낮고 그 까닭에 계속되는 전쟁이 있을 때 { missed, same } 를 준다. W51 까지는 새 전개가 없으면
// 보도량이 커도 뺐고, 그렇게 뺀 해외 사안(국면 없음)은 모두 전쟁이었다. W52 부터는 1·2위를 뺄 수 없다.
export function worldGap(weeks) {
  const [korea, world, ai] = FIELDS.map((f) => coverRate(weeks, f));
  const missed = weeks.filter((w) => w.week < EN_FROM).flatMap((w) => missedOf(w).filter((t) => t.field === "world"));
  const same = missed.filter((t) => t.out === "국면 없음").length;
  return same && world < Math.min(korea, ai) ? { missed: missed.length, same } : null;
}

export const published = (top) => (top ? top.filter((t) => t.rank).length : null);

// 여러 주를 합친 비율(%). 값이 있는 주만 센다.
export function coverRate(weeks, field) {
  const got = weeks.map((w) => published(w.top[field])).filter((n) => n !== null);
  return got.length ? Math.round((100 * got.reduce((a, b) => a + b, 0)) / (5 * got.length)) : null;
}

export const missedOf = (week) =>
  FIELDS.flatMap((field) => (week.top[field] ?? []).filter((t) => !t.rank).map((t) => ({ field, ...t })));

// 싣지 않은 상위 사안은 영문판에도 이름이 나온다. en 이 없는 것을 찾는다.
export const namesMissing = (weeks) =>
  weeks.filter((w) => w.week >= EN_FROM).flatMap((w) => missedOf(w).filter((t) => !t.en).map((t) => `${w.week}: ${t.field} "${t.topic}"`));
