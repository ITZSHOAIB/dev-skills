// The same file sits in factory/, guided-review/ and hands-free/, beside the same pages.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { otherPages, pageLinks } from "./pages.mjs";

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

test("links render as escaped anchors, and nothing when no other page runs", () => {
  assert.equal(pageLinks([]), "");
  assert.equal(pageLinks([{ name: "Factory", href: "http://127.0.0.1:18477/?a=1&b=2" }]), '<a href="http://127.0.0.1:18477/?a=1&#38;b=2">Factory</a>');
});
