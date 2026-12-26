// 영문 원고의 글 검사. 문장을 나누고, 빈칸이 빠져 붙은 낱말을 찾는다. build-checks.mjs 가 쓴다.

// 문장으로 나눈다. "U.S. President", "9 a.m. Eastern", "Mr. Jo" 의 마침표는 문장 끝이 아니다. 이것을 끝으로
// 세어 40단어가 넘는 문장을 놓쳤다(2026-12-25). 줄임말로 문장이 끝나기도 하므로("in the U.S. It came"),
// 뒤에 문장을 여는 흔한 낱말이 오면 끝으로 본다. "Washington, D.C." 는 늘 끝으로 본다.
const ABBR = /(?:\b(?:U\.S|U\.K|U\.N|E\.U|a\.m|p\.m|Mrs?|Ms|Dr|St|Jr|Sr|Gen|Lt|Sen|Rep|Gov|No|vs)|(?<![\w°.])[A-Z](?:\.[A-Z])*(?<!^D\.C))\.$/;
const OPENER = /^“?(?:The|An?|It|Its|They|Their|He|She|This|That|These|Those|But|And|On|In|At|As|Of|By|For|From|With|After|Before|When|While|If|Both|Some)\b/;
export function sentencesOf(text) {
  const out = [];
  for (const part of text.trim().split(/(?<=[.!?”])\s+(?=[A-Z“])/)) {
    const last = out.at(-1), word = last?.split(/\s/).at(-1).replace(/^[“(]+/, "");
    if (last && word !== "D.C." && ABBR.test(word) && !OPENER.test(part)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
}

// 따옴표 안의 인용은 원문 문장을 지키므로 세지 않는다.
export const wordCount = (s) => s.replace(/“[^”]*”/g, "").split(/\s+/).filter(Boolean).length;

// 빈칸이 빠져 붙은 낱말("Kim Min-jeoncovered", "Thesummit"). 원고 전체에서 한 번만 나온 낱말이, 다른 곳에 나온 이름과
// 흔한 낱말을 이어 붙인 모양이면 낸다. overcome, keyboard 같은 멀쩡한 낱말이 걸리지 않게 앞뒤 가운데 하나는
// 이름이거나 the, was 같은 말이어야 한다. 그래서 다 잡지는 못한다. 일부러 붙인 120개 가운데 50개를 잡았다.
// 마침표나 쉼표 뒤에 빈칸이 없는 것("ended.The")도 낸다.
const FRONT = new Set("the and that this with from was were has had have said its his her are but which will would".split(" "));
const BACK = new Set([...FRONT, ..."of to in on by at is after before not".split(" ")]);
const NAME_END = new Set(["son", "land", "had", "sol"]); // Johnson, Finland, Rashad, Asansol
const FINE = new Set(["Fallon", "onto", "Promotion"]);
export function gluedWords(texts) {
  const count = new Map(), plain = texts.map((t) => t.replace(/\]\([^)]*\)/g, "]"));
  for (const t of plain) for (const w of t.match(/[A-Za-z]+(?:[-’][A-Za-z]+)*/g) ?? []) { const k = w.replace(/’s?$/, ""); count.set(k, (count.get(k) ?? 0) + 1); }
  const total = (w) => (count.get(w) ?? 0) + (count.get(w[0].toUpperCase() + w.slice(1)) ?? 0);
  const often = (w) => total(w) > 4;
  const isGlued = (w) => {
    for (let i = 2; i <= w.length - 2; i++) {
      const head = w.slice(0, i), tail = w.slice(i), low = head.toLowerCase();
      if (/[^a-z]/.test(tail) || !often(tail)) continue;
      if (/^[A-Z][a-z]{2}/.test(head) && count.has(head) && !count.has(low) && tail.length > 2 && !NAME_END.has(tail)) return true;
      // 한국 이름은 원고에 한 번만 나와도 붙임표로 알아본다.
      if (/^[A-Z][a-z]+-[a-z]{2,}$/.test(head) && !count.has(low) && tail.length > 3) return true;
      if (/^[a-z]+$/.test(low) && often(low) && (FRONT.has(low) || (BACK.has(low) && BACK.has(tail)) || (BACK.has(tail) && head.length > 3))) return true;
    }
    return false;
  };
  return [...count].filter(([w, n]) => n === 1 && !FINE.has(w) && total(w.toLowerCase()) <= 1 && isGlued(w)).map(([w]) => w)
    .concat(plain.flatMap((t) => t.match(/[a-z]{2,}[.,;:?!][A-Z][a-z]+|[a-z]{3,}[,;][a-z]{2,}/g) ?? []));
}
