import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check, parseOverrides } from "./limits.mjs";

/** A temporary repo: `base` holds `before`, HEAD adds `after` on top. */
function repo(after, before = { "README.md": "hello\n" }) {
  const dir = mkdtempSync(join(tmpdir(), "limits-"));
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

const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n") + "\n";
const files = (n, prefix = "src/f") => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${i}.js`, "x\n"]));

test("a small change passes, with its counts", () => {
  const verdict = check({ cwd: repo({ "src/a.js": lines(10) }), base: "base" });
  assert.deepEqual(verdict, { ok: true, files: 1, lines: 10, reasons: [] });
});

test("more than 600 lines fails", () => {
  const verdict = check({ cwd: repo({ "src/a.js": lines(601) }), base: "base" });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reasons.join("\n"), /601 lines.*600/);
});

test("more than 25 files fails", () => {
  const verdict = check({ cwd: repo(files(26)), base: "base" });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reasons.join("\n"), /26 files.*25/);
});

test("tests, fixtures, lockfiles, dist, snapshots and generated files do not count", () => {
  const dir = repo({
    "src/a.js": lines(5),
    "src/a.test.js": lines(700),
    "src/b.spec.ts": lines(700),
    "test/helper.js": lines(700),
    "tests/x.py": lines(700),
    "src/__tests__/y.js": lines(700),
    "fixtures/big.json": lines(700),
    "pnpm-lock.yaml": lines(700),
    "package-lock.json": lines(700),
    "dist/out.js": lines(700),
    "src/__snapshots__/a.snap": lines(700),
    "src/gen.js": lines(700),
    ".gitattributes": "src/gen.js linguist-generated=true\n",
    ...files(30, "test/many"),
  });
  const verdict = check({ cwd: dir, base: "base" });
  assert.equal(verdict.ok, true, verdict.reasons.join("; "));
  assert.equal(verdict.files, 2); // src/a.js and .gitattributes
});

test("Markdown counts toward the size", () => {
  const verdict = check({ cwd: repo({ "docs/guide.md": lines(601) }), base: "base" });
  assert.equal(verdict.ok, false);
});

for (const [kind, path] of [
  ["migration", "db/migrations/001_init.js"],
  ["migration", "schema/add_users.sql"],
  ["migration", "prisma/schema.prisma"],
  ["migration", "drizzle/0001_snapshot.ts"],
  ["auth", "src/auth/session.ts"],
  ["auth", "src/oauth-client.ts"],
  ["payments", "src/payments/charge.ts"],
  ["payments", "src/billing/plan.ts"],
  ["payments", "src/stripe.ts"],
  ["secrets", ".env.production"],
  ["secrets", "config/secrets/keys.json"],
  ["secrets", "certs/server.pem"],
  ["secrets", "keys/deploy.key"],
  ["secrets", "src/crypto/sign.ts"],
  ["CI or infra", ".github/workflows/release.yml"],
  [
    "CI or infra",
    ".gitlab-ci.yml",
  ],
  ["CI or infra", "Dockerfile"],
  ["CI or infra", "docker-compose.dev.yml"],
  ["CI or infra", "infra/main.tf"],
  ["CI or infra", "k8s/deploy.yaml"],
  ["CI or infra", "helm/values.yaml"],
]) {
  test(`a ${kind} path is refused: ${path}`, () => {
    const verdict = check({ cwd: repo({ [path]: "x\n" }), base: "base" });
    assert.equal(verdict.ok, false);
    assert.match(verdict.reasons.join("\n"), new RegExp(`${kind}.*${path.replace(/[.*]/g, "\\$&")}`));
  });
}

test("words that merely contain a no-go word pass", () => {
  const verdict = check({ cwd: repo({ "docs/author.md": "x\n", "src/authority.js": "x\n" }), base: "base" });
  assert.equal(verdict.ok, true, verdict.reasons.join("; "));
});

const pkg = (deps) => `${JSON.stringify({ name: "app", ...deps }, null, 2)}\n`;

test("a dependency change is refused unless it was agreed", () => {
  const before = { "package.json": pkg({ dependencies: { react: "^19.0.0" } }) };
  const after = { "package.json": pkg({ dependencies: { react: "^19.1.0", zod: "^4.0.0" } }) };
  const refused = check({ cwd: repo(after, before), base: "base" });
  assert.equal(refused.ok, false);
  assert.match(refused.reasons.join("\n"), /react.*\^19\.0\.0.*\^19\.1\.0/);
  assert.match(refused.reasons.join("\n"), /zod.*added/);

  const allowed = check({ cwd: repo(after, before), base: "base", allowDeps: ["react", "zod"] });
  assert.equal(allowed.ok, true, allowed.reasons.join("; "));
});

test("a removed dev dependency counts as a dependency change", () => {
  const before = { "package.json": pkg({ devDependencies: { vitest: "^5.0.0" } }) };
  const verdict = check({ cwd: repo({ "package.json": pkg({}) }, before), base: "base" });
  assert.match(verdict.reasons.join("\n"), /vitest.*removed/);
});

const agents = (block) => ["# Agents", "", "```cook-limits", ...block, "```", ""].join("\n");

test("AGENTS.md overrides already on the base raise the limits and allow paths", () => {
  const before = { "AGENTS.md": agents(["lines: 1000", "files: 40", "allow-paths: src/auth/**, docs/**"]) };
  const verdict = check({ cwd: repo({ "src/a.js": lines(800), "src/auth/session.ts": "x\n" }, before), base: "base" });
  assert.equal(verdict.ok, true, verdict.reasons.join("; "));
});

test("a slice cannot raise its own limits by changing the overrides in its diff", () => {
  const dir = repo({
    "AGENTS.md": agents(["lines: 5000", "allow-paths: .github/**"]),
    ".github/workflows/ci.yml": "on: push\n",
    "src/a.js": lines(800),
  });
  const verdict = check({ cwd: dir, base: "base" });
  assert.equal(verdict.ok, false);
  const reasons = verdict.reasons.join("\n");
  assert.match(reasons, /CI or infra path \.github\/workflows\/ci\.yml/);
  assert.match(reasons, /lines changed; the limit is 600/);
  assert.match(reasons, /cook-limits.*AGENTS\.md.*human/);
});

test("a malformed limit is an error, not a switched-off limit", () => {
  assert.throws(() => parseOverrides("```cook-limits\nlines: 1,000\n```\n"), /lines.*1,000/);
  assert.throws(() => parseOverrides("```cook-limits\nfiles: 800 files\n```\n"), /files/);
  const before = { "AGENTS.md": agents(["lines: 1,000"]) };
  assert.throws(() => check({ cwd: repo({ "src/a.js": lines(5000) }, before), base: "base" }), /lines/);
});

test("a permissions path is refused", () => {
  for (const path of ["src/permissions/grant.ts", "src/rbac.ts", "src/acl/rules.ts"]) {
    const verdict = check({ cwd: repo({ [path]: "x\n" }), base: "base" });
    assert.match(verdict.reasons.join("\n"), new RegExp(`permissions path ${path.replace(/\./g, "\\.")}`), path);
  }
});

test("parseOverrides reads only the cook-limits block", () => {
  assert.deepEqual(parseOverrides("lines: 9\n```cook-limits\nfiles: 3\nallow-paths: a/**\n```\n"), {
    files: 3,
    allowPaths: ["a/**"],
  });
  assert.deepEqual(parseOverrides("no block here"), {});
});

test("parseOverrides still reads the older ship-limits block", () => {
  assert.deepEqual(parseOverrides("```ship-limits\nlines: 800\n```\n"), { lines: 800 });
});
