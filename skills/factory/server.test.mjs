import { test } from "node:test";
import assert from "node:assert/strict";
import { factoryServer } from "./server.mjs";

async function listen(sources) {
  const server = factoryServer(sources);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

const working = { repo: "app", displayName: "app-12", branch: "feat/12-x", agents: [{ state: "working", prompt: "/ship #12", lastAssistantMessage: "Building." }] };

test("GET / serves the page with the three sections and the project link", async (t) => {
  const s = await listen({ worktrees: async () => [working] });
  t.after(s.close);
  const res = await fetch(`${s.base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  const html = await res.text();
  for (const h of ["Needs me", "Running", "Tidy"]) assert.match(html, new RegExp(`<h2[^>]*>${h}`));
  assert.match(html, /href="https:\/\/github.com\/users\/ITZSHOAIB\/projects\/1"/);
  assert.match(html, /\/ship #12/);
});

test("data is read fresh on every request", async (t) => {
  let calls = 0;
  const s = await listen({ worktrees: async () => (calls++, []) });
  t.after(s.close);
  await fetch(`${s.base}/`);
  await fetch(`${s.base}/board`);
  assert.equal(calls, 2);
});

test("GET /board serves just the sections, for the page to refresh", async (t) => {
  const s = await listen({ worktrees: async () => [working] });
  t.after(s.close);
  const html = await (await fetch(`${s.base}/board`)).text();
  assert.doesNotMatch(html, /<html/);
  assert.match(html, /<h2[^>]*>Running/);
});

test("the page refreshes itself about every 10 seconds", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  assert.match(await (await fetch(`${s.base}/`)).text(), /setInterval\([\s\S]*10000\)/);
});

test("it is read-only: anything but GET is 405", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    const res = await fetch(`${s.base}/`, { method });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get("allow"), "GET, HEAD");
  }
});

test("a source that fails shows as a note, and the rest still renders", async (t) => {
  const s = await listen({ worktrees: async () => [working], inbox: async () => { throw new Error("orca down"); } });
  t.after(s.close);
  const html = await (await fetch(`${s.base}/board`)).text();
  assert.match(html, /\/ship #12/);
  assert.match(html, /Couldn't read the orchestration inbox/);
});

test("unknown paths are 404", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  assert.equal((await fetch(`${s.base}/nope`)).status, 404);
});
