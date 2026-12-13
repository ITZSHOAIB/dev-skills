#!/usr/bin/env node
// The bot identity ship works as: a GitHub App with no admin and no bypass, so it can open
// PRs but never merge them or change rules. Nothing here touches git config or a credential store.
//
//   node bot.mjs setup --name <app name> [--org <org>] [--port <n> --url <public url>]
//                                                        create the App through GitHub's manifest flow
//   node bot.mjs token --repo <owner/repo>               print an installation token for that repo
//   node bot.mjs identity                                 print the bot's git author line
import { createSign, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const CONFIG_DIR = path.join(os.homedir(), ".config", "dev-skills");
const API = "https://api.github.com";

// The App's whole power. No administration (it cannot bypass rulesets or merge with --admin)
// and no workflows (it cannot change CI).
const PERMISSIONS = {
  contents: "write",
  pull_requests: "write",
  issues: "write",
  checks: "read",
  statuses: "read",
  metadata: "read",
};

export function mintJwt({ appId, key, now = Math.floor(Date.now() / 1000) }) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: now - 60, exp: now + 540, iss: String(appId) })}`;
  return `${body}.${createSign("RSA-SHA256").update(body).sign(key, "base64url")}`;
}

/** True when `file` sits inside a git work tree: a private key must never be committable. */
function insideWorkTree(file) {
  for (let dir = path.dirname(path.resolve(file)); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) return true;
    if (path.dirname(dir) === dir) return false;
  }
}

export function loadConfig({ dir = CONFIG_DIR, insideRepo = insideWorkTree } = {}) {
  const file = path.join(dir, "bot.json");
  if (!fs.existsSync(file)) {
    throw new Error(`The bot is not configured: no ${file}. Run \`node bot.mjs setup --name <app name>\` first.`);
  }
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!fs.existsSync(config.keyPath)) throw new Error(`The bot's private key is missing: ${config.keyPath}.`);
  if (insideRepo(config.keyPath)) {
    throw new Error(`The bot's private key ${config.keyPath} is inside a git work tree; move it out of every repo.`);
  }
  return config;
}

async function api(fetchImpl, method, url, { auth, body } = {}) {
  const res = await fetchImpl(`${API}${url}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "dev-skills-ship",
      ...(auth ? { authorization: auth } : {}),
    },
    body,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

export async function installationToken({ repo, dir, fetch: fetchImpl = fetch, insideRepo } = {}) {
  const config = loadConfig({ dir, insideRepo });
  const auth = `Bearer ${mintJwt({ appId: config.appId, key: fs.readFileSync(config.keyPath, "utf8") })}`;
  const installation = await api(fetchImpl, "GET", `/repos/${repo}/installation`, { auth });
  if (installation.status === 404) {
    throw new Error(
      `${config.slug} is not installed on ${repo}. Add it at https://github.com/apps/${config.slug}/installations/new`,
    );
  }
  if (installation.status !== 200) throw new Error(`GitHub answered ${installation.status} for ${repo}'s installation.`);
  // Scoped to this one repo, so a leaked token reaches nothing else the App is installed on.
  const token = await api(fetchImpl, "POST", `/app/installations/${installation.data.id}/access_tokens`, {
    auth,
    body: JSON.stringify({ repositories: [repo.split("/")[1]] }),
  });
  if (token.status !== 201) throw new Error(`GitHub answered ${token.status} when minting a token for ${repo}.`);
  return token.data.token;
}

export function identity({ slug, botUserId }) {
  return `${slug}[bot] <${botUserId}+${slug}[bot]@users.noreply.github.com>`;
}

export function manifest({ name, redirectUrl }) {
  return {
    name,
    url: "https://github.com/ITZSHOAIB/dev-skills",
    hook_attributes: { url: "https://example.invalid/unused", active: false },
    redirect_url: redirectUrl,
    public: false,
    default_permissions: PERMISSIONS,
    default_events: [],
  };
}

/** Refuses a config folder inside a git work tree, before anything is created there. */
export function assertOutsideRepo(dir = CONFIG_DIR, insideRepo = insideWorkTree) {
  if (insideRepo(path.join(dir, "key.pem"))) {
    throw new Error(`${dir} is inside a git work tree; the bot's private key must be kept out of every repo.`);
  }
}

const saveConfig = (dir, config) => fs.writeFileSync(path.join(dir, "bot.json"), `${JSON.stringify(config, null, 2)}\n`);

/** The id of the `<slug>[bot]` user, which the bot's commit email needs. A brand-new bot can take a moment to appear. */
async function lookupBotUser(fetchImpl, slug, retryMs) {
  let status;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, retryMs));
    const user = await api(fetchImpl, "GET", `/users/${slug}[bot]`);
    if (user.status === 200) return user.data.id;
    status = user.status;
  }
  throw new Error(`GitHub answered ${status} for ${slug}[bot].`);
}

/**
 * Turns the code GitHub returns after the App is created into bot.json and its private key.
 * GitHub hands the key over only once, so it is written before anything else can fail.
 */
export async function completeSetup({
  code,
  dir = CONFIG_DIR,
  fetch: fetchImpl = fetch,
  insideRepo = insideWorkTree,
  retryMs = 2000,
}) {
  assertOutsideRepo(dir, insideRepo);
  const created = await api(fetchImpl, "POST", `/app-manifests/${encodeURIComponent(code)}/conversions`);
  if (created.status !== 201) throw new Error(`GitHub answered ${created.status} when creating the App.`);
  const { id, slug, pem } = created.data;

  fs.mkdirSync(dir, { recursive: true });
  const config = { appId: id, slug, keyPath: path.join(dir, `${slug}.pem`) };
  fs.writeFileSync(config.keyPath, pem, { mode: 0o600 });
  saveConfig(dir, config);

  try {
    config.botUserId = await lookupBotUser(fetchImpl, slug, retryMs);
  } catch (error) {
    throw new Error(
      `${slug} was created and its key is saved at ${config.keyPath}, but ${error.message} ` +
        "Run `node bot.mjs identity` later to finish.",
    );
  }
  saveConfig(dir, config);
  return config;
}

/** The config with the bot user id, looked up and kept when an interrupted setup left it out. */
export async function ensureBotUserId({ dir = CONFIG_DIR, fetch: fetchImpl = fetch, insideRepo, retryMs = 2000 } = {}) {
  const config = loadConfig({ dir, insideRepo });
  if (config.botUserId) return config;
  config.botUserId = await lookupBotUser(fetchImpl, config.slug, retryMs);
  saveConfig(dir, config);
  return config;
}

const escape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A one-use local page that posts the manifest to GitHub and catches the code it returns. */
/** `publicUrl` and `port` put it behind a tunnel (such as tailscale serve), for a browser on another device. */
export function setupServer({ name, org, onCode, publicUrl, port = 0 }) {
  const state = randomUUID();
  const target = org ? `https://github.com/organizations/${org}/settings/apps/new` : "https://github.com/settings/apps/new";
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/callback") {
      if (url.searchParams.get("state") !== state || !url.searchParams.get("code")) {
        return res.writeHead(400, { "content-type": "text/plain" }).end("This callback is not from this setup.");
      }
      res.writeHead(200, { "content-type": "text/plain" }).end("App created. You can close this tab.");
      return onCode(url.searchParams.get("code"));
    }
    const redirectUrl = publicUrl
      ? new URL("callback", publicUrl).href
      : `http://127.0.0.1:${server.address().port}/callback`;
    const json = escape(JSON.stringify(manifest({ name, redirectUrl })));
    res.writeHead(200, { "content-type": "text/html" }).end(
      `<!doctype html><title>Create ${escape(name)}</title>` +
        `<form method="post" action="${target}?state=${state}"><input type="hidden" name="manifest" value="${json}">` +
        `<p>Creating the GitHub App <b>${escape(name)}</b> with only the permissions ship needs.</p>` +
        "<button>Continue to GitHub</button></form><script>document.forms[0].submit()</script>",
    );
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () =>
      resolve({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }),
    ),
  );
}

async function main([cmd, ...args]) {
  const flag = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (cmd === "token") {
    const repo = flag("repo");
    if (!repo) throw new Error("Usage: node bot.mjs token --repo <owner/repo>");
    console.log(await installationToken({ repo }));
  } else if (cmd === "identity") {
    console.log(identity(await ensureBotUserId()));
  } else if (cmd === "setup") {
    const name = flag("name");
    if (!name) throw new Error("Usage: node bot.mjs setup --name <app name> [--org <org>] [--port <n> --url <public url>]");
    assertOutsideRepo();
    let server;
    const code = await new Promise((resolve) => {
      const publicUrl = flag("url");
      setupServer({ name, org: flag("org"), onCode: resolve, publicUrl, port: Number(flag("port") ?? 0) }).then((s) => {
        server = s;
        console.log(`Open ${publicUrl ?? s.url} and press Create on GitHub.`);
      });
    });
    server.close();
    const config = await completeSetup({ code });
    console.log(`Created ${config.slug}. Install it on your repos: https://github.com/apps/${config.slug}/installations/new`);
  } else {
    throw new Error("Usage: node bot.mjs setup | token --repo <owner/repo> | identity");
  }
}

// Skills are installed as links; Node resolves the link for import.meta.url but not for argv[1].
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
