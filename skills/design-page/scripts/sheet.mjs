#!/usr/bin/env node
// Contact sheets of local pages: one PNG per width and color scheme.
// node sheet.mjs --base URL --out DIR [--width 390,1440] [--scheme dark,light] [--height N] /path ...
import { existsSync, mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: "string" },
    out: { type: "string" },
    width: { type: "string", default: "390,1440" },
    scheme: { type: "string", default: "light,dark" },
    height: { type: "string" },
  },
});
if (!o.base || !o.out) {
  console.error("Usage: sheet.mjs --base URL --out DIR [--width 390,1440] [--scheme dark,light] /path ...");
  process.exit(2);
}
// Git Bash rewrites "/docs/" into a Windows path; accept "docs/" and undo the rewrite of "/".
const root = (process.env.EXEPATH ?? "").replaceAll("\\", "/").replace(/\/(bin|usr\/bin)\/?$/, "");
const paths = (positionals.length ? positionals : ["/"]).map((p) => {
  const s = p.replaceAll("\\", "/");
  const m = s.match(/^[A-Za-z]:\/(?:.*?\/)?Git(\/.*)?$/i);
  const rest = root && s.startsWith(root) ? s.slice(root.length) : m ? (m[1] ?? "/") : s;
  return rest.startsWith("/") ? rest : `/${rest}`;
});

const require = createRequire(join(process.cwd(), "package.json"));
let chromium;
for (const name of ["playwright", "@playwright/test", "playwright-core"]) {
  try {
    chromium = require(name).chromium;
    break;
  } catch {}
}
if (!chromium) {
  console.error("Playwright not found. Run this from a project that has it installed.");
  process.exit(2);
}
// Prefer Playwright's browser, then one already on the computer. Downloads nothing.
let browser;
for (const opts of [{}, { channel: "chrome" }, { channel: "msedge" }]) {
  try {
    browser = await chromium.launch(opts);
    break;
  } catch {}
}
if (!browser) {
  console.error("No usable Chromium, Chrome or Edge found.");
  process.exit(2);
}

const out = resolve(o.out);
if (existsSync(out) && !statSync(out).isDirectory()) throw new Error(`${out} is not a folder`);
mkdirSync(out, { recursive: true });
let problems = 0;
const list = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);

for (const w of list(o.width).map(Number)) {
  const h = Number(o.height ?? (w < 600 ? 1500 : 900));
  for (const scheme of list(o.scheme)) {
    const shots = await Promise.all(
      paths.map(async (path) => {
        const page = await browser.newPage({
          viewport: { width: w, height: h },
          colorScheme: scheme,
          reducedMotion: "reduce",
        });
        const url = new URL(path, o.base).href;
        const res = await page.goto(url, { waitUntil: "load" });
        await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (!res?.ok() || over > 0) {
          problems++;
          console.log(`PROBLEM ${path} at ${w} ${scheme}: status ${res?.status()}, ${Math.max(over, 0)}px sideways`);
        }
        const png = (await page.screenshot()).toString("base64");
        await page.close();
        return png;
      }),
    );
    const cols = Math.min(shots.length, w < 600 ? 4 : 2);
    const rows = Math.ceil(shots.length / cols);
    const sheet = await browser.newPage({
      viewport: { width: cols * (w + 12), height: rows * (h + 12) },
    });
    await sheet.setContent(
      `<body style="margin:0;display:flex;flex-wrap:wrap;gap:12px;background:#77a">${shots
        .map((s) => `<img width="${w}" height="${h}" src="data:image/png;base64,${s}">`)
        .join("")}`,
    );
    const file = join(out, `sheet-${w}-${scheme}.png`);
    await sheet.screenshot({ path: file });
    await sheet.close();
    console.log(file);
  }
}
await browser.close();
console.log(problems ? `${problems} problem(s)` : "No sideways scrolling or failed pages");
process.exitCode = problems ? 1 : 0;
