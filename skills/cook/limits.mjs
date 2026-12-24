#!/usr/bin/env node
// The hard-limit gate: measures the actual diff, so its verdict does not depend on what the agent says.
// A slice too big to review, one touching a path only a human should change, or one changing a
// dependency nobody agreed to is stopped before it is pushed.
//
//   node limits.mjs check --base <ref> [--allow-deps <a,b>]
//   prints { ok, files, lines, reasons } as JSON; exits 1 when not ok
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULTS = { files: 25, lines: 600 };

// Not counted toward the size: tests, fixtures, lockfiles, build output, snapshots.
const NOT_COUNTED = [
  /(^|\/)(test|tests|__tests__|fixtures)\//,
  /\.(test|spec)\.[^/]+$/,
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|Gemfile\.lock|composer\.lock)$/,
  /(^|\/)dist\//,
  /(^|\/)__snapshots__\/|\.snap$/,
];

// Paths only a human changes. Matched on whole words, so "author.md" is not "auth".
const NO_GO = [
  ["migration", /(^|\/)migrations?\/|\.sql$|(^|\/)prisma\/schema\.prisma$|(^|\/)drizzle\//],
  ["auth", /(^|[/._-])o?auth(n|z|entication|orization)?([/._-]|$)/],
  ["permissions", /(^|[/._-])(permissions?|rbac|acl)([/._-]|$)/],
  ["payments", /(^|[/._-])(payments?|billing|stripe)([/._-]|$)/],
  ["secrets", /(^|\/)\.env(\.|$)|(^|\/)secrets?\/|\.(pem|key|p12|pfx)$|(^|\/)crypto\//],
  [
    "CI or infra",
    /^\.github\/workflows\/|(^|\/)\.gitlab-ci\.yml$|(^|\/)dockerfile[^/]*$|(^|\/)docker-compose[^/]*$|\.tf$|(^|\/)(k8s|helm)\//,
  ],
];

const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

const overridesBlock = (text) => /```(?:cook|ship)-limits\n([\s\S]*?)```/.exec(text ?? "")?.[1];

/**
 * Reads the ```cook-limits block of an AGENTS.md (or ```ship-limits, its older name): `files`, `lines`, `allow-paths`.
 * A value that is not a whole number is an error, so a typo can never switch a limit off.
 */
export function parseOverrides(text) {
  const block = overridesBlock(text);
  if (!block) return {};
  const overrides = {};
  for (const line of block.split("\n")) {
    const [key, value] = line.split(/:(.*)/).map((s) => s?.trim());
    if (key === "files" || key === "lines") {
      if (!/^\d+$/.test(value ?? "")) throw new Error(`cook-limits in AGENTS.md: ${key} must be a whole number, not "${value}".`);
      overrides[key] = Number(value);
    }
    if (key === "allow-paths") overrides.allowPaths = value.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return overrides;
}

export const globToRegex = (glob) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*\//g, "\u0001") // `**/` is zero or more folders
      .replace(/\*\*/g, "\0")
      .replace(/\*/g, "[^/]*")
      .replace(/\u0001/g, "(?:.*/)?")
      .replace(/\0/g, ".*")}$`,
  );

function dependencyChanges(before, after) {
  const changes = [];
  for (const field of DEP_FIELDS) {
    const a = before?.[field] ?? {};
    const b = after?.[field] ?? {};
    for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(name in a)) changes.push({ name, change: `added (${b[name]})` });
      else if (!(name in b)) changes.push({ name, change: "removed" });
      else if (a[name] !== b[name]) changes.push({ name, change: `${a[name]} → ${b[name]}` });
    }
  }
  return changes;
}

export function check({ cwd = process.cwd(), base, allowDeps = [] }) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const show = (ref, file) => {
    try {
      return git("show", `${ref}:${file}`);
    } catch {
      return undefined;
    }
  };

  // Overrides come from the base: a slice must not raise its own limits.
  const overrides = parseOverrides(show(base, "AGENTS.md"));
  const limits = { files: overrides.files ?? DEFAULTS.files, lines: overrides.lines ?? DEFAULTS.lines };
  const allowed = (overrides.allowPaths ?? []).map(globToRegex);

  const changed = git("diff", "--numstat", "--no-renames", `${base}...HEAD`)
    .split("\n")
    .filter(Boolean)
    .map((row) => {
      const [added, removed, file] = row.split("\t");
      return { file, lines: (Number(added) || 0) + (Number(removed) || 0) };
    });
  const generated = new Set(
    changed.length
      ? git("check-attr", "linguist-generated", "--", ...changed.map((c) => c.file))
          .split("\n")
          .filter((line) => /: linguist-generated: (true|set)$/.test(line))
          .map((line) => line.split(": linguist-generated")[0])
      : [],
  );

  const counted = changed.filter((c) => !generated.has(c.file) && !NOT_COUNTED.some((re) => re.test(c.file)));
  const totals = { files: counted.length, lines: counted.reduce((sum, c) => sum + c.lines, 0) };
  const reasons = [];
  if (totals.files > limits.files) reasons.push(`${totals.files} files changed; the limit is ${limits.files}.`);
  if (totals.lines > limits.lines) reasons.push(`${totals.lines} lines changed; the limit is ${limits.lines}.`);

  if (overridesBlock(show(base, "AGENTS.md")) !== overridesBlock(show("HEAD", "AGENTS.md"))) {
    reasons.push("the cook-limits block in AGENTS.md changes in this diff: a human merges limit changes first.");
  }

  for (const { file } of changed) {
    if (allowed.some((re) => re.test(file))) continue;
    const hit = NO_GO.find(([, re]) => re.test(file.toLowerCase()));
    if (hit) reasons.push(`${hit[0]} path ${file}: only a human changes this.`);
  }

  for (const { file } of changed.filter((c) => path.posix.basename(c.file) === "package.json")) {
    const parse = (text) => (text ? JSON.parse(text) : {});
    for (const { name, change } of dependencyChanges(parse(show(base, file)), parse(show("HEAD", file)))) {
      if (!allowDeps.includes(name)) reasons.push(`dependency ${name} ${change} in ${file}, not agreed in the grill.`);
    }
  }

  return { ok: reasons.length === 0, ...totals, reasons };
}

function main(args) {
  const flag = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (args[0] !== "check" || !flag("base")) {
    throw new Error("Usage: node limits.mjs check --base <ref> [--allow-deps <a,b>]");
  }
  const verdict = check({ base: flag("base"), allowDeps: (flag("allow-deps") ?? "").split(",").filter(Boolean) });
  console.log(JSON.stringify(verdict, null, 2));
  if (!verdict.ok) process.exitCode = 1;
}

// Skills are installed as links; Node resolves the link for import.meta.url but not for argv[1].
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
