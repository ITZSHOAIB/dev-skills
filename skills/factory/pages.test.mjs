// The same file sits in factory/, guided-review/ and hands-free/, beside the same pages.mjs and icons.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { otherPages, header, SHARED_STYLES } from "./pages.mjs";
import { SPRITE } from "./icons.mjs";

const handsFree = { port: 18470, token: "tok", agentKey: "key", url: "https://box.tail1.ts.net:8470/?t=tok" };
// A stub fetch: each listed local URL answers with its headers, or its own answer; anything else is refused.
const probe = (up) => async (url, opts) => {
  if (!(url in up)) throw new Error("ECONNREFUSED");
  return typeof up[url] === "function" ? up[url](opts) : { ok: true, headers: new Headers(up[url]) };
};
const all = {
  "http://127.0.0.1:18470/voice": (opts) => ({ ok: opts.method === "GET" && opts.headers?.["x-agent-key"] === "key", headers: new Headers() }),
  "http://127.0.0.1:18475/": { "x-guided-review": "1" },
  "http://127.0.0.1:18477/": { "x-factory": "1" },
};

test("links each other page that answers on its local port, at this machine's address", async () => {
  const links = await otherPages("Guided review", "127.0.0.1:18475", { probe: probe(all), handsFree: () => handsFree });
  assert.deepEqual(links, [
    { name: "Hands-free", href: "http://127.0.0.1:18470/" },
    { name: "Factory", href: "http://127.0.0.1:18477/" },
  ]);
});

test("a page opened on the tailnet links the others' tailnet addresses", async () => {
  const links = await otherPages("Hands-free", "box.tail1.ts.net:8470", { probe: probe(all), handsFree: () => handsFree });
  assert.deepEqual(links, [
    { name: "Guided review", href: "https://box.tail1.ts.net:8475/" },
    { name: "Factory", href: "https://box.tail1.ts.net:8477/" },
  ]);
});

test("the Hands-free link never carries its page token", async () => {
  for (const host of ["127.0.0.1:18475", "box.tail1.ts.net:8475"]) {
    const [hf] = await otherPages("Guided review", host, { probe: probe(all), handsFree: () => handsFree });
    assert.equal(hf.name, "Hands-free");
    assert.ok(!hf.href.includes("t=") && !hf.href.includes("tok"), hf.href);
  }
});

test("a page that is not running, or something else on its port, is not linked", async () => {
  const someoneElse = { ...all, "http://127.0.0.1:18477/": {} };
  delete someoneElse["http://127.0.0.1:18475/"];
  assert.deepEqual(await otherPages("Factory", "localhost:18477", { probe: probe(someoneElse), handsFree: () => null }), []);
  assert.deepEqual(await otherPages("Factory", "localhost:18477", { probe: probe({}), handsFree: () => handsFree }), []);
});

test("the header has the logo, then a tab only for each page that runs, with its count and this page's marked", () => {
  const html = header("Factory", { links: [{ name: "Guided review", href: "https://box.t.ts.net:8475/" }], waits: { board: 2, reviews: 0, handsFree: 1 } });
  assert.match(html, /^<header class="fy-top">[\s\S]*?<use href="#i-factory"\/>/);
  assert.match(html, /<a class="fy-tab" href="\/" aria-current="page" data-tab="board"><svg[^>]*><use href="#i-layout-dashboard"\/><\/svg>Board<span class="fy-count" data-count>2<span class="fy-sr"> waiting on you<\/span><\/span><\/a>/);
  assert.match(html, /<a class="fy-tab" href="https:\/\/box\.t\.ts\.net:8475\/" data-tab="reviews"><svg[^>]*><use href="#i-git-pull-request"\/><\/svg>Reviews<span class="fy-count" data-count hidden>0/);
  assert.doesNotMatch(html, /Hands-free/, "hands-free is not running");
  assert.equal((html.match(/aria-current/g) ?? []).length, 1);
});

test("each page marks its own tab, and links the others it was given, escaped", () => {
  const links = [{ name: "Factory", href: "http://127.0.0.1:18477/?a=1&b=2" }, { name: "Hands-free", href: "http://127.0.0.1:18470/" }];
  const html = header("Guided review", { links });
  assert.match(html, /href="\/" aria-current="page" data-tab="reviews"/);
  assert.match(html, /href="http:\/\/127\.0\.0\.1:18477\/\?a=1&#38;b=2" data-tab="board"/);
  assert.match(html, /data-tab="handsfree"><svg[^>]*><use href="#i-audio-lines"\/><\/svg>Hands-free/);
  assert.match(header("Hands-free"), /^<header[\s\S]*href="\/" aria-current="page" data-tab="handsfree"[\s\S]*<\/header>$/);
});

test("every icon the header uses is a Lucide symbol in the sprite, under the ISC notice", () => {
  const html = header("Factory", { links: [{ name: "Guided review", href: "/" }, { name: "Hands-free", href: "/" }] });
  for (const [, name] of html.matchAll(/#i-([\w-]+)/g)) assert.match(SPRITE, new RegExp(`<symbol id="i-${name}" viewBox="0 0 24 24">`), name);
  assert.match(SPRITE, /Lucide 1\.41\.0\. ISC License\. Copyright \(c\) for portions of Lucide are held by Cole Bemis/);
});

test("the shared styles hold the header and the base rules, and leave the tokens to each page", () => {
  for (const rule of [".fy-top {", ".fy-tab[aria-current]::after", ".fy-count[hidden]", ".fy-sr {", ".ic {", ".fy :focus-visible"]) assert.ok(SHARED_STYLES.includes(rule), rule);
  assert.doesNotMatch(SHARED_STYLES, /--accent:/);
});
