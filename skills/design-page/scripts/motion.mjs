#!/usr/bin/env node
// One change on a page, seen moving: a strip held at set times, and the slow frames when it plays.
// node motion.mjs --url URL --click SELECTOR --out DIR [--at 0,100,200,350,500,800] [--width 1440] [--height 900] [--scheme light]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: o } = parseArgs({
  options: {
    url: { type: "string" },
    click: { type: "string" },
    out: { type: "string" },
    at: { type: "string", default: "0,100,200,350,500,800" },
    width: { type: "string", default: "1440" },
    height: { type: "string", default: "900" },
    scheme: { type: "string", default: "light" },
  },
});
if (!o.url || !o.click || !o.out) {
  console.error("Usage: motion.mjs --url URL --click SELECTOR --out DIR [--at 0,100,200] [--width 1440] [--height 900] [--scheme light]");
  process.exit(2);
}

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
mkdirSync(out, { recursive: true });
const width = Number(o.width);
const height = Number(o.height);

try {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: o.scheme });
  const open = async () => {
    await page.goto(o.url, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const target = page.locator(o.click).first();
    await target.evaluate((el) => {
      const { top } = el.getBoundingClientRect();
      window.scrollTo({ top: top + scrollY - 100, behavior: "instant" });
    });
    await page.waitForTimeout(1000);
    return target;
  };

  // for real, three times: the first one includes work the browser does only once
  const live = await open();
  for (let run = 1; run <= 3; run++) {
    const slow = await live.evaluate(async (el) => {
      el.click();
      const start = performance.now();
      const found = [];
      let last = start;
      await new Promise((done) => {
        const frame = () => {
          const now = performance.now();
          if (now - last > 32) found.push(`${Math.round(now - last)}ms at ${Math.round(now - start)}ms`);
          last = now;
          if (now - start < 1200) requestAnimationFrame(frame);
          else done();
        };
        requestAnimationFrame(frame);
      });
      return found;
    });
    console.log(`Click ${run}: ${slow.length ? `slow frames ${slow.join(", ")}` : "no slow frames"}`);
  }

  // held: only what this click started, so loops elsewhere on the page keep going
  const held = await open();
  const count = await held.evaluate(async (el) => {
    const before = new Set(document.getAnimations());
    el.click();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    window.__held = document.getAnimations().filter((a) => !before.has(a));
    for (const a of window.__held) a.pause();
    return window.__held.length;
  });
  if (!count) {
    console.log("No CSS or Web Animations started. Motion drawn by script has to be watched live.");
    process.exitCode = 1;
  } else {
    const shots = [];
    for (const time of o.at.split(",").map(Number)) {
      await page.evaluate((t) => {
        for (const a of window.__held) a.currentTime = t;
      }, time);
      shots.push({ time, png: (await page.screenshot({ caret: "initial" })).toString("base64") });
    }
    const w = width < 600 ? width : Math.round(width / 2);
    const h = Math.round((height * w) / width);
    const cols = width < 600 ? shots.length : 3;
    const strip = await browser.newPage({
      viewport: { width: cols * (w + 12), height: Math.ceil(shots.length / cols) * (h + 42) },
    });
    await strip.setContent(
      `<body style="margin:0;display:flex;flex-wrap:wrap;gap:12px;background:#77a;font:20px/30px sans-serif;color:#fff">${shots
        .map((s) => `<div>${s.time} ms<br><img width="${w}" height="${h}" src="data:image/png;base64,${s.png}"></div>`)
        .join("")}`,
    );
    const file = join(out, `motion-${width}-${o.scheme}.png`);
    await strip.screenshot({ path: file });
    console.log(`${count} animation(s) held: ${file}`);
  }
} finally {
  await browser.close();
}
