// Records player.html into assets/ship-demo.gif: a screenshot at each frame's time, then ffmpeg.
// Needs ffmpeg on the PATH and Playwright installed in the folder you run it from:
//   cd <a project with playwright> && node <dev-skills>/assets/demo/record.mjs
// DEMO_BROWSER_CHANNEL (for example "msedge") uses an installed browser instead of Playwright's.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const playwright = await import(pathToFileURL(createRequire(join(process.cwd(), "/")).resolve("playwright")));
const { chromium } = playwright.default ?? playwright;
const FPS = 12;
const frames = mkdtempSync(join(tmpdir(), "ship-demo-"));

const browser = await chromium.launch({ channel: process.env.DEMO_BROWSER_CHANNEL || undefined });
const page = await browser.newPage({ viewport: { width: 1200, height: 720 } });
await page.goto(`${pathToFileURL(join(here, "player.html"))}?record`);
const end = await page.evaluate(() => window.END);
const count = Math.round(end * FPS);
for (let i = 0; i < count; i++) {
  await page.evaluate((t) => window.render(t), i / FPS);
  await page.screenshot({ path: join(frames, `${String(i).padStart(4, "0")}.png`) });
}
await browser.close();

execFileSync("ffmpeg", [
  "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(frames, "%04d.png"),
  "-vf", "scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
  join(here, "..", "ship-demo.gif"),
]);
rmSync(frames, { recursive: true });
console.log(`${count} frames → assets/ship-demo.gif`);
