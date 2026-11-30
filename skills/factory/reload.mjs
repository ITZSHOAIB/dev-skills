// Keeps a running server on the code on disk, so a server started before a `git pull` doesn't serve the old code.
// Run as a script, the server's process only watches this folder's .mjs files and serves from a child it restarts
// on the same port when one changes. The child stops when the process that started it stops.
import { fork } from "node:child_process";
import { watch } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

// True in the process that should serve; false in the one that watches.
export function servesLatest(url) {
  if (process.send) {
    process.on("disconnect", () => process.exit());
    return true;
  }
  const script = fileURLToPath(url);
  let child, timer, restarted = false;
  const start = () => {
    const me = (child = fork(script, process.argv.slice(2)));
    // The first copy failing (a taken port, say) ends the server; a later one waits for the next change.
    me.once("exit", (code) => me === child && (restarted ? (child = null) : process.exit(code ?? 1)));
  };
  watch(dirname(script), (event, name) => {
    if (!/\.mjs$/.test(name ?? "") || name.endsWith(".test.mjs")) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      restarted = true;
      const old = child;
      child = null;
      if (!old) return start();
      old.once("exit", start);
      old.kill();
    }, 300);
  });
  start();
  return false;
}
