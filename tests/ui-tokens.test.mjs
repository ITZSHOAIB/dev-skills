// UI.md holds the one set of design tokens. Each page keeps its own copy between the markers, since no skill reads
// another's files; this test fails when a copy drifts from UI.md. Run `node --test` from the repo root.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const START = "/* ui-tokens:start */", END = "/* ui-tokens:end */";

// Every block between the markers in a file, with line endings made the same.
export function tokenBlocks(text) {
  const s = text.replace(/\r\n/g, "\n"), blocks = [];
  for (let at = s.indexOf(START); at >= 0; at = s.indexOf(START, at + 1)) {
    const end = s.indexOf(END, at);
    if (end < 0) throw new Error(`${START} with no ${END}`);
    blocks.push(s.slice(at, end + END.length));
  }
  return blocks;
}

function pageFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === "reviews" ? [] : pageFiles(p);
    return /\.(html|mjs|css)$/.test(e.name) && !e.name.endsWith(".test.mjs") ? [p] : [];
  });
}

test("UI.md holds exactly one token block", () => {
  assert.equal(tokenBlocks(fs.readFileSync(path.join(root, "UI.md"), "utf8")).length, 1);
});

test("every page's copy of the tokens matches UI.md", () => {
  const [want] = tokenBlocks(fs.readFileSync(path.join(root, "UI.md"), "utf8"));
  const copies = pageFiles(path.join(root, "skills")).flatMap((f) => tokenBlocks(fs.readFileSync(f, "utf8")).map((b) => [f, b]));
  assert.ok(copies.length > 0, "no page carries the tokens");
  for (const [f, b] of copies) assert.equal(b, want, `${path.relative(root, f)} differs from UI.md; copy the block from UI.md`);
});

test("blocks read the same with either line ending, and an unclosed block is an error", () => {
  assert.deepEqual(tokenBlocks(`a\r\n${START}\r\n--bg: #fff;\r\n${END}`), [`${START}\n--bg: #fff;\n${END}`]);
  assert.throws(() => tokenBlocks(`${START} --bg: #fff;`), /no \/\* ui-tokens:end/);
});
