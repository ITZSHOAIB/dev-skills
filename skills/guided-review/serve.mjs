// Usage: node serve.mjs [port=18475]   (guided-review.mjs start runs it and puts it on the tailnet)
// Serves reviews/: the inbox of every stored review at /, its list at /reviews.json, and each review at /<slug>.html,
// rendered from reviews/<slug>.json under the shared header (without it, for the inbox's frame, at ?embed=1).
// The one non-GET route, POST /<slug>/review, saves the page's approved findings as reviews/<slug>.fix-<round>.json
// for the implementor. It talks to no forge or tracker: the agent session delivers the file.
// Binds 127.0.0.1 only; `tailscale serve` exposes it on the tailnet over HTTPS.
// Restarts itself on the same port when one of this folder's .mjs files changes.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { header, otherPages } from "./pages.mjs";
import { servesLatest } from "./reload.mjs";
import { inboxPage, reviewPage } from "./render.mjs";

const skillReviews = join(dirname(fileURLToPath(import.meta.url)), "reviews");

// The PR's number is the last number in its URL on every forge; its owner, the URL's first path segment.
export function prParts(url) {
  try {
    const u = new URL(url);
    const n = /(\d+)\/?$/.exec(u.pathname)?.[1];
    return n ? { owner: u.pathname.split("/").filter(Boolean)[0], number: n } : null;
  } catch {
    return null;
  }
}

// What the inbox needs of each stored review, newest first. A finding's key and the review's storage key are the
// ones template.html saves the human's choices under, so the inbox can group a review by them.
export function listReviews(reviews) {
  if (!existsSync(reviews)) return [];
  return readdirSync(reviews)
    .filter((name) => name.endsWith(".json") && !/\.fix-\d+\.json$/.test(name))
    .flatMap((name) => {
      try {
        const review = JSON.parse(readFileSync(join(reviews, name), "utf8"));
        if (!review.pr || !Array.isArray(review.findings)) return [];
        const pr = review.mode === "self" ? null : prParts(review.pr.url);
        const repo = basename(String(review.repo ?? "")) || "local";
        return [{
          slug: name.slice(0, -".json".length),
          title: String(review.pr.title ?? ""),
          repo,
          ref: pr ? `${repo}#${pr.number}` : `${repo} · ${review.pr.head ?? "local"}`,
          mode: review.mode === "self" ? "self" : "pr",
          round: Number(review.round) || 1,
          sha: review.pr.sha ?? null,
          store: `guided-review:${review.pr.url || `${review.repo}#${review.pr.head}`}`,
          mtime: statSync(join(reviews, name)).mtimeMs,
          findings: review.findings.map((f) => ({ key: `${f.where}\n${f.defect}`, sev: f.sev })),
        }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.mtime - a.mtime);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Saves the human's approved findings as the fix file the implementor works from, and returns its path.
// Sending again in the same round replaces it, until the implementor has replied to it.
export function saveFix(review, choices, reviews) {
  if (!review.pr?.sha) throw new HttpError(400, "This review has no head commit");
  if (choices?.sha !== review.pr.sha) throw new HttpError(409, "This page was built for another head commit. Reload it.");
  const items = (Array.isArray(choices.findings) ? choices.findings : []).map((c) => {
    const f = review.findings.find((x) => x.id === c?.id);
    if (!f) throw new HttpError(400, `Unknown finding ${c?.id}`);
    const { id, sev, where, defect, scenario, fix, test, shape } = f;
    return { id, sev, where, defect, scenario, fix, test, shape, note: String(c.note ?? "").trim() };
  });
  if (!items.length) throw new HttpError(400, "Approve at least one finding to send");
  const answers = (Array.isArray(choices.answers) ? choices.answers : []).flatMap((a) => {
    const q = (review.questions ?? []).find((x) => x.id === a?.id);
    const answer = String(a?.answer ?? "").trim();
    return q && answer ? [{ id: q.id, question: q.text, answer }] : [];
  });
  const round = Number(review.round) || 1;
  const file = join(reviews, `${review.slug}.fix-${round}.json`);
  if (existsSync(file) && JSON.parse(readFileSync(file, "utf8")).replies) throw new HttpError(409, `Round ${round} was already answered. Rebuild the review for the next round.`);
  const fix = {
    fix: `Round ${round} of guided-review. Every item was approved by the reviewer. Check each against the code before fixing it; a reviewer note overrides the suggested change. Change nothing beyond these items.`,
    mode: review.mode === "self" ? "self" : "pr", round, url: review.pr.url ?? null, repo: review.repo, head: review.pr.head, base: review.pr.base,
    sha: review.pr.sha, commands: review.commands, sentAt: new Date().toISOString(), items, answers, overall: String(choices.overall ?? "").trim(),
  };
  writeFileSync(file, JSON.stringify(fix, null, 2));
  return { path: file };
}

function readBody(req) {
  return new Promise((done, fail) => {
    let text = "";
    req.on("data", (chunk) => {
      text += chunk;
      if (text.length > 1e6) req.destroy(new Error("body too large"));
    });
    req.on("end", () => done(text));
    req.on("error", fail);
  });
}

// Answer only names that mean this machine: a rebound DNS name pointing at 127.0.0.1 gets nothing.
// tailscale serve passes the tailnet name through as Host.
const tailnetName = /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(:\d+)?$/i;
const ownHost = (host = "") => /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host) || tailnetName.test(host);
// The tailnet serves the page over HTTPS; this machine over plain http.
const pageOrigin = (host = "") => `${tailnetName.test(host) ? "https" : "http"}://${host}`;

export function reviewServer({ reviews = skillReviews, pages = (host) => otherPages("Guided review", host) } = {}) {
  return createServer(async (req, res) => {
    const path = (() => {
      try {
        return decodeURIComponent((req.url ?? "/").split("?")[0]);
      } catch {
        return "";
      }
    })();
    res.setHeader("x-guided-review", "1"); // guided-review.mjs asks "are you up?"
    if (!ownHost(req.headers.host)) return void res.writeHead(403).end("guided-review answers only on this machine and its tailnet name.");
    const post = /^\/([\w.-]+)\/review$/.exec(path)?.[1];
    if (req.method === "POST" && post) {
      const send = (status, value) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
      try {
        // Only the served page's own fetch gets through: it sends an Origin naming the address it was loaded from.
        // That turns away curl with no Origin, cross-site form posts, and DNS-rebinding pages that send their own name as Host.
        if (req.headers.origin !== pageOrigin(req.headers.host)) throw new HttpError(403, "Cross-site request refused");
        if (!/^application\/json\b/.test(req.headers["content-type"] ?? "")) throw new HttpError(415, "Send JSON");
        const file = join(reviews, `${post}.json`);
        if (!existsSync(file)) throw new HttpError(404, "No such review");
        let choices;
        try {
          choices = JSON.parse(await readBody(req));
        } catch {
          throw new HttpError(400, "Send JSON");
        }
        return send(200, saveFix({ slug: post, ...JSON.parse(readFileSync(file, "utf8")) }, choices, reviews));
      } catch (err) {
        return send(err.status ?? 502, { error: err.message });
      }
    }
    let body, type = "text/html; charset=utf-8";
    if (req.method === "GET") {
      try {
        const slug = /^\/([\w.-]+)\.html$/.exec(path)?.[1];
        const top = async () => header("Guided review", { links: await pages(req.headers.host).catch(() => []) });
        if (path === "/") body = inboxPage(listReviews(reviews), { header: await top() });
        else if (path === "/reviews.json") {
          body = JSON.stringify(listReviews(reviews));
          type = "application/json";
        }
        else if (slug && existsSync(join(reviews, `${slug}.json`))) {
          const review = JSON.parse(readFileSync(join(reviews, `${slug}.json`), "utf8"));
          body = reviewPage({ slug, ...review }, { header: new URL(req.url, "http://x").searchParams.has("embed") ? "" : await top() });
        }
      } catch {}
    }
    if (body === undefined) return void res.writeHead(404).end("not found");
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(body);
  });
}

// Skills are installed as links; Node resolves the link for import.meta.url but not for argv[1].
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href && servesLatest(import.meta.url)) {
  const port = Number(process.argv[2] ?? 18475);
  reviewServer()
    .on("error", (err) => {
      console.error(err.code === "EADDRINUSE" ? `Port ${port} is taken, so guided-review can't start.` : err.message);
      process.exit(1);
    })
    .listen(port, "127.0.0.1", function () {
      console.log(`http://127.0.0.1:${this.address().port}/`);
    });
}
