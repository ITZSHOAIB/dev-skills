import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const exe = "C:\\Program Files\\Tailscale\\tailscale.exe";
const serve = join(dirname(fileURLToPath(import.meta.url)), "serve.mjs");

// Orca sessions on Windows often start without Tailscale on PATH; review links must still be tailnet URLs.
test("binds the tailnet address when tailscale is not on PATH", { skip: process.platform !== "win32" || !existsSync(exe) }, async () => {
  const env = { ...process.env, PATH: dirname(process.execPath), Path: dirname(process.execPath) };
  const child = spawn(process.execPath, [serve, "0"], { env });
  const line = await new Promise((resolve) => child.stdout.once("data", (d) => resolve(String(d))));
  child.kill();
  assert.doesNotMatch(line, /127\.0\.0\.1/);
  assert.match(line, /^http:\/\/100\./);
});
