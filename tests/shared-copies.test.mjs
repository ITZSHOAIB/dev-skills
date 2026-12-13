// factory/, guided-review/ and hands-free/ each carry the same pages.mjs, icons.mjs and tailscale.mjs (and their tests), since no
// skill reads another's files. This test fails when a copy drifts; change one, then copy it to the others.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS = ["factory", "guided-review", "hands-free"];
const read = (skill, file) => fs.readFileSync(path.join(root, "skills", skill, file), "utf8").replace(/\r\n/g, "\n");

for (const file of ["pages.mjs", "pages.test.mjs", "icons.mjs", "tailscale.mjs", "tailscale.test.mjs"]) {
  test(`every skill's ${file} is the same`, () => {
    const want = read(SKILLS[0], file);
    for (const skill of SKILLS.slice(1)) assert.equal(read(skill, file), want, `skills/${skill}/${file} differs from skills/${SKILLS[0]}/${file}; copy it over`);
  });
}
