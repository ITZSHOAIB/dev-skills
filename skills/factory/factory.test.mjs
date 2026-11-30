import { test } from "node:test";
import assert from "node:assert/strict";
import { portHolder } from "./factory.mjs";

const status = {
  TCP: { 8471: { HTTPS: true }, 8477: { HTTPS: true } },
  Web: {
    "box.ts.net:8471": { Handlers: { "/": { Proxy: "http://127.0.0.1:8888" } } },
    "box.ts.net:8477": { Handlers: { "/": { Proxy: "http://127.0.0.1:18477" } } },
  },
};

test("names what already serves an HTTPS port", () => {
  assert.equal(portHolder(status, 8471), "http://127.0.0.1:8888");
  assert.equal(portHolder(status, 8477), "http://127.0.0.1:18477");
});

test("a free port has no holder", () => {
  assert.equal(portHolder(status, 8480), null);
  assert.equal(portHolder({}, 8477), null);
});
