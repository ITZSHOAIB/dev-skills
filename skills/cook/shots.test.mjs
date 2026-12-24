import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseShots, plan, slugOf, table } from "./shots.mjs";

/** A temporary repo: `base` holds `before`, HEAD adds `after` on top. */
function repo(after, before = { "README.md": "hello\n" }) {
  const dir = mkdtempSync(join(tmpdir(), "shots-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
  const write = (files) => {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), content);
    }
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  write(before);
  git("add", ".");
  git("commit", "-qm", "base");
  git("tag", "base");
  write(after);
  git("add", ".");
  git("commit", "-qm", "change");
  return dir;
}

const BLOCK = [
  "```cook-screenshots",
  "when: src/**/*.astro, src/**/*.css",
  "start: pnpm dev --port 4321",
  "url: http://localhost:4321",
  "pages: /, /show/breaking-bad",
  "a11y: pnpm a11y",
  "```",
].join("\n");
const agents = (block) => `# Agents\n\n${block}\n`;

test("reads the cook-screenshots block", () => {
  assert.deepEqual(parseShots(agents(BLOCK)), {
    when: ["src/**/*.astro", "src/**/*.css"],
    start: "pnpm dev --port 4321",
    url: "http://localhost:4321",
    pages: ["/", "/show/breaking-bad"],
    a11y: "pnpm a11y",
  });
});

test("an optional setup step runs after install, for data a fresh worktree lacks", () => {
  const withSetup = BLOCK.replace("a11y: pnpm a11y", "a11y: pnpm a11y\nsetup: pnpm catalogue:pull");
  assert.equal(parseShots(agents(withSetup)).setup, "pnpm catalogue:pull");
  assert.equal(parseShots(agents(BLOCK)).setup, undefined);
});

test("a block without start, url or pages is an error, not a silent skip", () => {
  assert.throws(() => parseShots(agents("```cook-screenshots\nwhen: src/**\nurl: http://x\npages: /\n```")), /start/);
  assert.throws(() => parseShots(agents("```cook-screenshots\nwhen: src/**\nstart: x\npages: /\n```")), /url/);
  assert.throws(() => parseShots(agents("```cook-screenshots\nwhen: src/**\nstart: x\nurl: http://x\n```")), /pages/);
});

test("no block on the base: screenshots are skipped", () => {
  const verdict = plan({ cwd: repo({ "src/a.astro": "<p/>\n" }), base: "base" });
  assert.equal(verdict.applies, false);
  assert.match(verdict.reason, /no cook-screenshots block/);
});

test("a diff that touches no UI file is skipped", () => {
  const dir = repo({ "scripts/build.ts": "x\n" }, { "AGENTS.md": agents(BLOCK) });
  const verdict = plan({ cwd: dir, base: "base" });
  assert.equal(verdict.applies, false);
  assert.match(verdict.reason, /no file matches/);
});

test("a UI change applies, with the pages, commands and the files that matched", () => {
  const dir = repo({ "src/pages/index.astro": "<h1/>\n", "src/lib/x.ts": "x\n" }, { "AGENTS.md": agents(BLOCK) });
  const verdict = plan({ cwd: dir, base: "base" });
  assert.equal(verdict.applies, true);
  assert.deepEqual(verdict.matched, ["src/pages/index.astro"]);
  assert.deepEqual(verdict.pages, ["/", "/show/breaking-bad"]);
  assert.equal(verdict.start, "pnpm dev --port 4321");
  assert.equal(verdict.a11y, "pnpm a11y");
});

test("**/ matches zero folders too, so a file straight under src/ is a UI change", () => {
  const dir = repo({ "src/global.css": "body{}" }, { "AGENTS.md": agents(BLOCK) });
  const verdict = plan({ cwd: dir, base: "base" });
  assert.equal(verdict.applies, true, verdict.reason);
  assert.deepEqual(verdict.matched, ["src/global.css"]);
});

test("the block comes from the base, so a slice cannot add or change its own", () => {
  const dir = repo({ "AGENTS.md": agents(BLOCK), "src/a.astro": "<p/>\n" });
  assert.equal(plan({ cwd: dir, base: "base" }).applies, false);
});

test("page slugs are file-safe", () => {
  assert.equal(slugOf("/"), "home");
  assert.equal(slugOf("/show/breaking-bad"), "show-breaking-bad");
  assert.equal(slugOf("/search?q=a b"), "search-q-a-b");
});

test("the table pairs before and after per page, linked to the cook-shots branch", () => {
  const md = table({ repo: "acme/app", pr: 12, pages: ["/", "/show/x"] });
  assert.match(md, /^## Screenshots/);
  assert.match(md, /\| Page \| Before \| After \|/);
  const raw = "https://github.com/acme/app/blob/cook-shots/pr-12/";
  for (const name of ["home-before-desktop", "home-after-desktop", "home-before-phone", "home-after-phone", "show-x-after-desktop"]) {
    assert.ok(md.includes(`${raw}${name}.png?raw=true`), name);
  }
  assert.match(md, /`\/show\/x`/);
});

test("still reads the older ship-screenshots block", () => {
  assert.deepEqual(parseShots(agents("```ship-screenshots\nstart: x\nurl: http://x\npages: /\n```")).pages, ["/"]);
});
