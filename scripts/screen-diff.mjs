// 두 화면에서 달라진 곳을 정한다. screens.mjs 가 쓴다. 가로줄마다 값 하나로 바꿔 글을 견주듯 맞춰 보므로,
// 위에서 한 줄이 늘어 아래가 모두 밀려도 늘어난 곳만 나온다.

const NEAR = 100;   // 이보다 가까운 곳은 한 곳으로 묶는다
const AROUND = 60;  // 앞뒤로 더 보이는 길이
const TALL = 1800;  // 그림 한 장의 높이

// diff 의 출력("12,15c13,18")에서 달라진 줄의 범위를 읽는다. a, b 는 줄마다의 값이고, 빈 줄은 = 로 시작한다.
export function hunksOf(diff, a, b) {
  const out = [];
  for (const [, a1, a2, op, b1, b2] of diff.matchAll(/^(\d+)(?:,(\d+))?([acd])(\d+)(?:,(\d+))?$/gm)) {
    const A = op === "a" ? [+a1, +a1] : [a1 - 1, +(a2 ?? a1)], B = op === "d" ? [+b1, +b1] : [b1 - 1, +(b2 ?? b1)];
    // 글자 높이의 소수점 때문에 빈 줄이 한두 줄 늘거나 준 것은 눈에 보이지 않는다.
    const blank = [...a.slice(...A), ...b.slice(...B)].every((r) => r.startsWith("="));
    if (blank && Math.abs(A[1] - A[0] - (B[1] - B[0])) <= 2) continue;
    const last = out.at(-1);
    if (last && A[0] - last.a[1] < NEAR && B[0] - last.b[1] < NEAR) { last.a[1] = A[1]; last.b[1] = B[1]; }
    else out.push({ a: A, b: B });
  }
  return out;
}

// 달라진 곳을 그림에 나눠 담는다. 한 곳이 그림보다 길면 잘라 다음 그림에 잇는다. 버리는 곳은 없다.
export function stripsOf(hunks, heightA, heightB) {
  const images = [];
  let used = Infinity;
  for (const { a, b } of hunks) {
    const A = [Math.max(0, a[0] - AROUND), Math.min(heightA, a[1] + AROUND)], B = [Math.max(0, b[0] - AROUND), Math.min(heightB, b[1] + AROUND)];
    const h = Math.max(A[1] - A[0], B[1] - B[0]);
    for (let y = 0; y < h; y += TALL) {
      const cut = ([p, q]) => [Math.min(p + y, q), Math.min(p + y + TALL, q)], strip = { a: cut(A), b: cut(B), h: Math.min(TALL, h - y) };
      if (used + strip.h > TALL) { images.push([]); used = 0; }
      images.at(-1).push(strip);
      used += strip.h;
    }
  }
  return images;
}

// 긴 화면 하나를 여러 장에 나눠 담는다. 폰 폭은 네 열까지 나란히 붙인다. 잘린 줄도 한쪽에서는 온전히 보이게
// 조금씩 겹친다. 2026-W52 폰 화면이 390x17123px 이라 한 번에 열면 글을 읽을 수 없었다(2026-12-26 리허설).
export function columnsOf(width, height, { gap = 16, wide = 1700, overlap = 40 } = {}) {
  if (height <= TALL * 1.25) return [[[0, height]]];
  const cols = [];
  for (let y = 0; y + overlap < height; y += TALL - overlap) cols.push([y, Math.min(y + TALL, height)]);
  const per = Math.max(1, Math.floor((wide + gap) / (width + gap))), images = [];
  for (let i = 0; i < cols.length; i += per) images.push(cols.slice(i, i + per));
  return images;
}
