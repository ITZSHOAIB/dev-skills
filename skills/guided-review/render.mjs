// Fills the two page templates. template.html is one review: build.mjs writes it beside the review's JSON for an
// inline copy, and serve.mjs renders it fresh on each request under the shared header, so an old review gets
// today's page. inbox.html is the list of every review, served at /.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SPRITE } from "./icons.mjs";
import { SHARED_STYLES } from "./pages.mjs";

const dir = dirname(fileURLToPath(import.meta.url));

// JSON inside a <script> block: a "<" could close the block, so it goes in escaped.
export const scriptJson = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");

const fill = (file, header, data) =>
  readFileSync(join(dir, file), "utf8")
    .replace("/* shared-styles */", () => SHARED_STYLES)
    .replace("<!-- sprite -->", () => SPRITE)
    .replace("<!-- header -->", () => header)
    .replace("__DATA__", () => scriptJson(data));

// header is the shared header's markup, or "" for a page shown alone (an inline copy, or inside the inbox).
export const reviewPage = (review, { header = "" } = {}) => fill("template.html", header, review);
export const inboxPage = (reviews, { header = "" } = {}) => fill("inbox.html", header, reviews);
