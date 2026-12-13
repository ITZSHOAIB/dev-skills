import { test } from "node:test";
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { completeSetup, ensureBotUserId, identity, installationToken, loadConfig, manifest, mintJwt, setupServer } from "./bot.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" });
const decode = (part) => JSON.parse(Buffer.from(part, "base64url").toString());

/** A config folder outside any repo, holding a key and bot.json. */
function configDir(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "bot-"));
  writeFileSync(join(dir, "key.pem"), pem);
  const config = { appId: 123, slug: "acme-ship", botUserId: 456, keyPath: join(dir, "key.pem"), ...extra };
  writeFileSync(join(dir, "bot.json"), JSON.stringify(config));
  return dir;
}

const outsideRepo = () => false;

/** A fake GitHub API: answers by "METHOD /path" and records each request. */
function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${new URL(url).pathname}`;
    calls.push({ key, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined });
    const [status, body] = routes[key] ?? [404, { message: "Not Found" }];
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

test("mints an RS256 app JWT signed with the App's key", () => {
  const jwt = mintJwt({ appId: 123, key: pem, now: 1_000_000 });
  const [header, payload, signature] = jwt.split(".");
  assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT" });
  assert.deepEqual(decode(payload), { iat: 1_000_000 - 60, exp: 1_000_000 + 540, iss: "123" });
  const verify = createVerify("RSA-SHA256").update(`${header}.${payload}`);
  assert.ok(verify.verify(publicKey, Buffer.from(signature, "base64url")));
});

test("exchanges the JWT for the repo's installation token", async () => {
  const api = fakeApi({
    "GET /repos/acme/app/installation": [200, { id: 77 }],
    "POST /app/installations/77/access_tokens": [201, { token: "ghs_secret" }],
  });
  const token = await installationToken({ repo: "acme/app", dir: configDir(), fetch: api.fetch, insideRepo: outsideRepo });
  assert.equal(token, "ghs_secret");
  assert.deepEqual(
    api.calls.map((c) => c.key),
    ["GET /repos/acme/app/installation", "POST /app/installations/77/access_tokens"],
  );
  assert.match(api.calls[0].headers.authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
});

test("fails clearly when the bot is not configured", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bot-empty-"));
  await assert.rejects(
    installationToken({ repo: "acme/app", dir, fetch: fakeApi({}).fetch, insideRepo: outsideRepo }),
    /not configured.*bot\.mjs setup/,
  );
});

test("fails clearly when the key file is missing", async () => {
  const dir = configDir({ keyPath: join(tmpdir(), "no-such-key.pem") });
  await assert.rejects(
    installationToken({ repo: "acme/app", dir, fetch: fakeApi({}).fetch, insideRepo: outsideRepo }),
    /private key.*no-such-key\.pem/,
  );
});

test("fails clearly when the App is not installed on the repo", async () => {
  await assert.rejects(
    installationToken({ repo: "acme/app", dir: configDir(), fetch: fakeApi({}).fetch, insideRepo: outsideRepo }),
    /not installed on acme\/app.*apps\/acme-ship\/installations\/new/,
  );
});

test("refuses a private key kept inside a git work tree", () => {
  assert.throws(() => loadConfig({ dir: configDir(), insideRepo: () => true }), /inside a git work tree/);
});

test("prints the bot's git author line", () => {
  assert.equal(
    identity({ slug: "acme-ship", botUserId: 456 }),
    "acme-ship[bot] <456+acme-ship[bot]@users.noreply.github.com>",
  );
});

test("the manifest asks for exactly the agreed permissions, and no admin or workflows", () => {
  const m = manifest({ name: "acme-ship", redirectUrl: "http://127.0.0.1:9/callback" });
  assert.deepEqual(m.default_permissions, {
    contents: "write",
    pull_requests: "write",
    issues: "write",
    checks: "read",
    statuses: "read",
    metadata: "read",
  });
  assert.equal(m.public, false);
  assert.equal(m.hook_attributes.active, false);
  assert.equal(m.redirect_url, "http://127.0.0.1:9/callback");
});

test("setup turns GitHub's code into bot.json and a private key only the owner can read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bot-setup-"));
  const api = fakeApi({
    "POST /app-manifests/abc/conversions": [201, { id: 123, slug: "acme-ship", pem }],
    "GET /users/acme-ship[bot]": [200, { id: 456 }],
  });
  const config = await completeSetup({ code: "abc", dir, fetch: api.fetch, insideRepo: outsideRepo });
  assert.deepEqual(config, { appId: 123, slug: "acme-ship", botUserId: 456, keyPath: join(dir, "acme-ship.pem") });
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "bot.json"), "utf8")), config);
  assert.equal(readFileSync(config.keyPath, "utf8"), pem);
  if (process.platform !== "win32") assert.equal(statSync(config.keyPath).mode & 0o777, 0o600);
});

test("setup behind a public address sends GitHub's redirect there, so it works from a phone", async () => {
  const server = await setupServer({ name: "acme-ship", onCode: () => {}, publicUrl: "https://pc.tail.ts.net:8479/" });
  try {
    const page = await (await fetch(server.url)).text();
    assert.match(page, /redirect_url&#34;:&#34;https:\/\/pc\.tail\.ts\.net:8479\/callback&#34;/);
  } finally {
    server.close();
  }
});

test("the setup page posts the manifest to GitHub, and rejects a callback with the wrong state", async () => {
  const server = await setupServer({ name: "acme-ship", onCode: () => {} });
  try {
    const page = await (await fetch(server.url)).text();
    assert.match(page, /action="https:\/\/github\.com\/settings\/apps\/new\?state=[\w-]+"/);
    assert.match(page, /name="manifest"/);
    const wrong = await fetch(new URL("/callback?code=abc&state=nope", server.url));
    assert.equal(wrong.status, 400);
  } finally {
    server.close();
  }
});

test("setup keeps the private key when the bot user lookup fails, since GitHub returns it only once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bot-setup-"));
  const api = fakeApi({ "POST /app-manifests/abc/conversions": [201, { id: 123, slug: "acme-ship", pem }] });
  await assert.rejects(
    completeSetup({ code: "abc", dir, fetch: api.fetch, insideRepo: outsideRepo, retryMs: 0 }),
    /key is saved/,
  );
  assert.equal(readFileSync(join(dir, "acme-ship.pem"), "utf8"), pem);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "bot.json"), "utf8")), {
    appId: 123,
    slug: "acme-ship",
    keyPath: join(dir, "acme-ship.pem"),
  });
});

test("a config without the bot user id gets it on the next call, and keeps it", async () => {
  const dir = configDir({ botUserId: undefined });
  const api = fakeApi({ "GET /users/acme-ship[bot]": [200, { id: 456 }] });
  const config = await ensureBotUserId({ dir, fetch: api.fetch, insideRepo: outsideRepo });
  assert.equal(config.botUserId, 456);
  assert.equal(JSON.parse(readFileSync(join(dir, "bot.json"), "utf8")).botUserId, 456);
});

test("setup refuses a config folder inside a git work tree before it calls GitHub", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bot-setup-"));
  const api = fakeApi({});
  await assert.rejects(
    completeSetup({ code: "abc", dir, fetch: api.fetch, insideRepo: () => true }),
    /inside a git work tree/,
  );
  assert.equal(api.calls.length, 0);
});
