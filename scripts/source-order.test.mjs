import { test } from "node:test";
import assert from "node:assert/strict";
import { articleKey, sortSources, tier, unbalanced } from "./source-order.mjs";

const names = (list, lang) => sortSources(list.map((n) => [n, ["https://example.com/"]]), lang).map(([n]) => n);

test("종류는 런북 7절 표에서 읽고, 영문 이름도 같은 종류로 본다", () => {
  assert.deepEqual(["OpenAI", "동아일보", "CNN", "Al Jazeera", "The Guardian"].map(tier), [0, 1, 1, 2, 2]);
  assert.equal(tier("Dong-A Ilbo"), 1);
  assert.equal(tier("BBC (Wikipedia)"), 1);
});

test("1차, 주요, 보조 순이고 같은 종류는 가나다·알파벳순이다", () => {
  assert.deepEqual(names(["한겨레", "KBS", "조선일보", "한국일보", "동아일보"]), ["동아일보", "조선일보", "한겨레", "한국일보", "KBS"]);
  assert.deepEqual(names(["The Verge", "The Register", "TechCrunch", "OpenAI", "Anthropic"]), ["Anthropic", "OpenAI", "TechCrunch", "The Verge", "The Register"]);
  assert.deepEqual(names(["Hankyoreh", "KBS", "Chosun Ilbo", "Dong-A Ilbo"], "en"), ["Chosun Ilbo", "Dong-A Ilbo", "Hankyoreh", "KBS"]);
});

test("같은 매체의 기사는 먼저 나온 것이 앞이고, 알 수 없으면 쓴 순서를 둔다", () => {
  const sorted = (urls) => sortSources([["x", urls]])[0][1];
  const late = "https://n.news.naver.com/article/newspaper/020/0003770947", early = "https://n.news.naver.com/article/020/0003770916";
  assert.deepEqual(sorted([late, early]), [early, late]);
  assert.deepEqual(sorted(["https://techcrunch.com/2026/12/18/a", "https://techcrunch.com/2026/12/17/b"]), ["https://techcrunch.com/2026/12/17/b", "https://techcrunch.com/2026/12/18/a"]);
  const unknown = ["https://www.bbc.com/news/articles/c2", late];
  assert.equal(articleKey(unknown[0]), null);
  assert.deepEqual(sorted(unknown), unknown);
});

test("국내 항목의 보수·진보 신문 수가 다르면 찾아낸다", () => {
  const item = (n, ...names) => `### ${n}. 사안\n\n- **출처**: ${names.map((x) => `[${x}](https://example.com)`).join(" / ")}\n`;
  const body = (...items) => `\n## 국내\n\n${items.join("\n")}\n## 해외\n\n${item(1, "조선일보", "CNN")}`;
  assert.deepEqual(unbalanced(body(item(1, "조선일보", "한겨레", "연합뉴스"), item(2, "한국일보", "KBS"), item(3, "동아일보", "동아일보", "경향신문"))), []);
  assert.deepEqual(unbalanced(body(item(1, "한겨레", "한국일보"), item(2, "조선일보", "중앙일보", "경향신문"))), ['"1. 사안" 보수 0곳, 진보 1곳', '"2. 사안" 보수 2곳, 진보 1곳']);
});
