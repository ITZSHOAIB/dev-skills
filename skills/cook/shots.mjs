#!/usr/bin/env node
// Screenshots for UI PRs: decides from the base branch's AGENTS.md whether this diff is a UI change,
// and writes the before/after table. Capturing is the repo's own Playwright; this adds no dependency.
//
//   node shots.mjs plan --base <ref>                         prints { applies, reason | matched, pages, start, url, a11y }
//   node shots.mjs table --repo <owner/repo> --pr <n> --pages </,/x>   prints the PR body's Screenshots section
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { globToRegex } from "./limits.mjs";

const block = (text) => /```(?:cook|ship)-screenshots\n([\s\S]*?)```/.exec(text ?? "")?.[1];
const list = (value) => value.split(",").map((s) => s.trim()).filter(Boolean);

/** Reads the ```cook-screenshots block (or ```ship-screenshots, its older name): `when`, `start`, `url`, `pages`, optional `setup` and `a11y`. */
export function parseShots(text) {
  const body = block(text);
  if (!body) return undefined;
  const fields = {};
  for (const line of body.split("\n")) {
    const [key, value] = line.split(/:(.*)/).map((s) => s?.trim());
    if (key && value) fields[key] = value;
  }
  for (const key of ["start", "url", "pages"]) {
    if (!fields[key]) throw new Error(`cook-screenshots in AGENTS.md needs ${key}.`);
  }
  return {
    when: list(fields.when ?? "**"),
    start: fields.start,
    url: fields.url.replace(/\/$/, ""),
    pages: list(fields.pages),
    ...(fields.setup ? { setup: fields.setup } : {}),
    ...(fields.a11y ? { a11y: fields.a11y } : {}),
  };
}

export function plan({ cwd = process.cwd(), base }) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  let agents;
  try {
    agents = git("show", `${base}:AGENTS.md`);
  } catch {
    agents = undefined;
  }
  // From the base, so a slice cannot add or change its own block.
  const shots = parseShots(agents);
  if (!shots) return { applies: false, reason: "no cook-screenshots block in AGENTS.md on the base branch" };
  const patterns = shots.when.map(globToRegex);
  const changed = git("diff", "--name-only", "--no-renames", `${base}...HEAD`).split("\n").filter(Boolean);
  const matched = changed.filter((file) => patterns.some((re) => re.test(file)));
  if (!matched.length) return { applies: false, reason: `no file matches ${shots.when.join(", ")}` };
  return { applies: true, matched, ...shots };
}

export const slugOf = (page) => page.replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "home";

export function table({ repo, pr, pages }) {
  const img = (name, alt) => `<img src="https://github.com/${repo}/blob/cook-shots/pr-${pr}/${name}.png?raw=true" alt="${alt}" width="380">`;
  const rows = pages.flatMap((page) => {
    const slug = slugOf(page);
    return ["desktop", "phone"].map(
      (size) => `| \`${page}\` ${size} | ${img(`${slug}-before-${size}`, `${page} before, ${size}`)} | ${img(`${slug}-after-${size}`, `${page} after, ${size}`)} |`,
    );
  });
  return ["## Screenshots", "", "| Page | Before | After |", "|---|---|---|", ...rows].join("\n");
}

function main(args) {
  const flag = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (args[0] === "plan" && flag("base")) return console.log(JSON.stringify(plan({ base: flag("base") }), null, 2));
  if (args[0] === "table" && flag("repo") && flag("pr") && flag("pages")) {
    return console.log(table({ repo: flag("repo"), pr: flag("pr"), pages: list(flag("pages")) }));
  }
  throw new Error("Usage: node shots.mjs plan --base <ref> | table --repo <owner/repo> --pr <n> --pages </,/x>");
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
