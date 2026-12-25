import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dirname, "check-links.mjs");

test("--since 는 그 커밋에 없던 링크만 연다", async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(req.url.startsWith("/dead") ? 404 : 200).end("<title>기사</title>");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const at = (path) => `- [출처](http://127.0.0.1:${server.address().port}${path})\n`;
  const dir = mkdtempSync(join(tmpdir(), "links-"));
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir });
  const run = (...a) => {
    seen.length = 0;
    const env = { ...process.env, NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1" };
    return new Promise((r) => execFile("node", [SCRIPT, ...a], { cwd: dir, env }, (err) => r(err?.code ?? 0)));
  };
  try {
    git("init", "-q");
    writeFileSync(join(dir, "a.md"), at("/dead-old"));
    git("add", ".");
    git("commit", "-qm", "1");
    writeFileSync(join(dir, "a.md"), at("/dead-old") + at("/new"));
    assert.equal(await run("--since", "HEAD", "a.md"), 0);
    assert.deepEqual(seen, ["/new"]);
    assert.equal(await run("a.md"), 1);
    // 새 파일은 모두 새 링크다.
    writeFileSync(join(dir, "b.md"), at("/dead-new"));
    assert.equal(await run("--since", "HEAD", "a.md", "b.md"), 1);
    assert.deepEqual(seen.sort(), ["/dead-new", "/new"]);
  } finally {
    server.close();
    rmSync(dir, { recursive: true });
  }
});
