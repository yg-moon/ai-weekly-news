// ISO 주차와 분기 계산. start-week.mjs, start-quarter.mjs, check-issue.mjs, check-live.mjs 가 함께 쓴다.
// 날짜는 모두 "YYYY-MM-DD" 글자이고, 하루의 경계는 KST 다. 실행 환경의 시간대와 무관하다.

const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const ms = (day) => Date.parse(`${day}T00:00:00Z`);
const id = (y, w) => `${y}-W${String(w).padStart(2, "0")}`;

// 주차의 월요일과 일요일. ISO 1주는 1월 4일이 든 주다.
export function weekRange(week) {
  const [y, w] = week.split("-W").map(Number);
  const jan4 = Date.UTC(y, 0, 4);
  const monday = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY + (w - 1) * 7 * DAY;
  return { from: iso(monday), to: iso(monday + 6 * DAY) };
}

// 날짜가 속한 ISO 주차. 그 주 목요일의 해가 주차의 해다.
export function weekOf(day) {
  const t = ms(day);
  const thursday = t + (3 - ((new Date(t).getUTCDay() + 6) % 7)) * DAY;
  const y = new Date(thursday).getUTCFullYear();
  return id(y, Math.floor((thursday - Date.UTC(y, 0, 1)) / (7 * DAY)) + 1);
}

// 직전에 끝난 주. 일요일에 돌리면 아직 안 끝난 이번 주가 아니라 지난주다.
export function lastWeek(now = Date.now()) {
  const today = ms(iso(now + 9 * 3600e3));
  return weekOf(iso(today - (new Date(today).getUTCDay() || 7) * DAY));
}

// 그 해의 마지막 ISO 주차. 12월 28일은 늘 마지막 주에 든다.
export const weeksIn = (year) => Number(weekOf(`${year}-12-28`).split("-W")[1]);

export const isWeek = (s) => /^\d{4}-W\d{2}$/.test(s) && +s.slice(6) >= 1 && +s.slice(6) <= weeksIn(+s.slice(0, 4));
export const isQuarter = (s) => /^\d{4}-Q[1-4]$/.test(s);

// 분기는 13주씩 끊는다. 4분기만 그 해의 마지막 주까지라 14주일 때가 있다(분기 런북 1절).
export function quarterOf(week) {
  const [y, w] = week.split("-W").map(Number);
  return `${y}-Q${w <= 13 ? 1 : w <= 26 ? 2 : w <= 39 ? 3 : 4}`;
}

export function quarterWeeks(quarter) {
  const [y, q] = quarter.split("-Q").map(Number);
  const end = q === 4 ? weeksIn(y) : q * 13;
  return Array.from({ length: end - (q - 1) * 13 }, (_, i) => id(y, (q - 1) * 13 + 1 + i));
}

// 그 주가 끝난 시점에 가장 최근에 끝난 분기.
export function lastQuarter(week) {
  const cur = quarterOf(week);
  if (quarterWeeks(cur).at(-1) === week) return cur;
  const [y, q] = cur.split("-Q").map(Number);
  return q === 1 ? `${y - 1}-Q4` : `${y}-Q${q - 1}`;
}

// 처음 발행한 주부터 until 앞까지 가운데 weeks 에 없는 주.
export function skippedWeeks(weeks, until) {
  const out = [];
  const [first] = [...weeks].sort();
  if (!first) return out;
  for (let w = first; w < until; w = weekOf(iso(ms(weekRange(w).to) + DAY))) if (!weeks.includes(w)) out.push(w);
  return out;
}
