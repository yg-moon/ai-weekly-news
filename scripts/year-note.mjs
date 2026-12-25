// 연간호에서 빠진 분기를 알리는 문구. 분기호가 네 개 다 있는 해에는 빈 문자열이다.
// 사이트는 2026년 2분기부터 시작해 2026 연간호에는 1분기가 없다.
const TEXT = {
  ko: (year, have, missing) => `${year}년 ${have}분기 분기호를 바탕으로 정리했습니다. ${missing}분기는 포함하지 않습니다.`,
  en: (year, have, missing) => `Covers ${have} of ${year}. ${missing} not included.`,
};

// 이어진 분기는 "2~4", 떨어진 분기는 "1·3" 으로 적는다.
const span = (qs, name, range, and) =>
  qs.length > 1 && qs.at(-1) - qs[0] === qs.length - 1 ? `${name(qs[0])}${range}${name(qs.at(-1))}` : qs.map(name).join(and);

export function yearNote(year, quarterIds, lang) {
  const all = [1, 2, 3, 4];
  const have = all.filter((q) => quarterIds.includes(`${year}-Q${q}`));
  const missing = all.filter((q) => !have.includes(q));
  if (!missing.length || !have.length) return "";
  if (lang === "en") {
    const text = (qs) => span(qs, (q) => `Q${q}`, "–", " and ");
    return TEXT.en(year, text(have), `${text(missing)} ${missing.length > 1 ? "are" : "is"}`);
  }
  const text = (qs) => span(qs, String, "~", "·");
  return TEXT.ko(year, text(have), text(missing));
}
