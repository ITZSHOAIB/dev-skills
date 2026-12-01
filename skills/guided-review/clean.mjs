// Usage: node clean.mjs [--dry]          remove self-mode reviews whose branch or repo folder no longer exists,
//                                         and list each PR review as `PR <slug> <url>` for the agent to look up
//        node clean.mjs remove <slug>... remove those reviews (the agent found their PRs merged or closed)
// A review goes with its page, its fix files, and its inline copy in $ORCA_CHAT_SCRATCH_DIR.
// It asks no forge: the agent checks each PR's state with whatever tools it has.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [first, ...rest] = process.argv.slice(2);
const dry = first === "--dry";
const reviews = join(dirname(fileURLToPath(import.meta.url)), "reviews");
if (!existsSync(reviews)) process.exit(0);
const scratch = process.env.ORCA_CHAT_SCRATCH_DIR;
const isReview = (name) => name.endsWith(".json") && !/\.fix-\d+\.json$/.test(name);

function branchGone({ repo, pr }) {
  if (!existsSync(repo)) return true;
  try {
    execFileSync("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `${pr.head}^{commit}`], { stdio: "ignore" });
    return false;
  } catch {
    return true;
  }
}

function remove(slug, why) {
  const files = readdirSync(reviews).filter((name) => name === `${slug}.json` || name === `${slug}.html` || name.startsWith(`${slug}.fix-`));
  for (const path of [...files.map((name) => join(reviews, name)), scratch && join(scratch, `${slug}.html`)]) {
    if (!path || !existsSync(path)) continue;
    if (!dry) rmSync(path);
    console.log(`${dry ? "would remove" : "removed"} ${path} (${why})`);
  }
}

if (first === "remove") {
  for (const slug of rest) if (/^[\w.-]+$/.test(slug)) remove(slug, "PR done");
} else {
  for (const file of readdirSync(reviews).filter(isReview)) {
    const slug = file.slice(0, -".json".length);
    let review;
    try {
      review = JSON.parse(readFileSync(join(reviews, file), "utf8"));
    } catch {
      continue;
    }
    if (review.mode === "self") { if (branchGone(review)) remove(slug, "branch gone"); }
    else if (review.pr?.url) console.log(`PR ${slug} ${review.pr.url}`);
  }
}
