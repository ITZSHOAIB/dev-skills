// Usage: node build.mjs <data.json>
// Stores the review as reviews/<slug>.{json,html} inside this skill folder,
// and copies the page to $ORCA_CHAT_SCRATCH_DIR so Orca can show it inline.
// Slug: <owner>-<repo>-pr-<n> for a PR on any forge, local-<repo>-<branch> for self mode.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { reviewPage } from "./render.mjs";
import { prParts } from "./serve.mjs";

const skillDir = dirname(fileURLToPath(import.meta.url));
const [dataPath] = process.argv.slice(2);
if (!dataPath) throw new Error("usage: node build.mjs <data.json>");

const review = JSON.parse(readFileSync(dataPath, "utf8"));
for (const key of ["repo", "commands"]) if (!review[key]) throw new Error(`${key} is required`);
const pr = review.mode === "self" ? null : prParts(review.pr?.url);
let slug;
if (pr) slug = `${pr.owner}-${basename(review.repo)}-pr-${pr.number}`;
else if (review.mode === "self" && review.pr?.head) slug = `local-${basename(review.repo)}-${review.pr.head}`;
else throw new Error("pr.url must be the PR's URL, ending in its number, or set mode to self with pr.head");
slug = slug.toLowerCase().replace(/[^a-z0-9.-]+/g, "-");

const reviews = join(skillDir, "reviews");
mkdirSync(reviews, { recursive: true });
review.slug = slug;
review.builtAt = new Date().toISOString();
writeFileSync(join(reviews, `${slug}.json`), JSON.stringify(review));
writeFileSync(join(reviews, `${slug}.html`), reviewPage(review));

const scratch = process.env.ORCA_CHAT_SCRATCH_DIR;
if (scratch) copyFileSync(join(reviews, `${slug}.html`), join(scratch, `${slug}.html`));
console.log(slug);
