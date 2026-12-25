import { test } from "node:test";
import assert from "node:assert/strict";
import { gluedWords, sentencesOf, wordCount } from "./en-text.mjs";

test("줄임말의 마침표는 문장 끝으로 보지 않는다", () => {
  for (const s of ["On April 12, U.S. President Donald Trump wrote a post.", "It opened at 9 a.m. Eastern time.", "Mr. Jo met Sen. Ron Wyden and George W. Bush.", "It fell in St. Petersburg."])
    assert.deepEqual(sentencesOf(s), [s]);
});

test("줄임말로 끝난 문장과 보통 문장은 나눈다", () => {
  assert.deepEqual(sentencesOf("They took him to the U.S. It came later."), ["They took him to the U.S.", "It came later."]);
  assert.deepEqual(sentencesOf("Shots were fired in Washington, D.C. President Trump was not hurt."), ["Shots were fired in Washington, D.C.", "President Trump was not hurt."]);
  assert.deepEqual(sentencesOf("Paris hit 42.5°C. Schools closed. “We will wait.” Talks go on."), ["Paris hit 42.5°C.", "Schools closed.", "“We will wait.”", "Talks go on."]);
});

test("인용문은 단어 수에 넣지 않는다", () => assert.equal(wordCount("He said “this is not counted” today."), 3));

test("빈칸이 빠져 붙은 낱말을 찾고 멀쩡한 낱말은 두지 않는다", () => {
  const base = Array(6).fill("The court covered the summit and Kim Min-jeon was there. A key board came over and we were told.");
  assert.deepEqual(gluedWords(base), []);
  assert.deepEqual(gluedWords([...base, "Kim Min-jeoncovered it."]), ["Min-jeoncovered"]);
  assert.deepEqual(gluedWords([...base, "Lee So-yeoncovered it."]), ["So-yeoncovered"]);
  assert.deepEqual(gluedWords([...base, "Then Thesummit began."]), ["Thesummit"]);
  assert.deepEqual(gluedWords([...base, "It ended.The rest, however,stayed."]), ["ended.The", "however,stayed"]);
  assert.deepEqual(gluedWords([...base, "They were overcame by a keyboard [CNN](https://a.com/thecourt,covered)."]), []);
});
