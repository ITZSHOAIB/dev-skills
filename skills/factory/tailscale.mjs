// Runs the tailscale CLI. A session started from Orca on Windows often has no
// Tailscale on PATH, so fall back to its default install before giving up.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const WINDOWS_EXE = "C:\\Program Files\\Tailscale\\tailscale.exe";

export function tailscale(args, { run = execFileSync, exists = existsSync, platform = process.platform } = {}) {
  try {
    return run("tailscale", args, { encoding: "utf8", windowsHide: true });
  } catch (e) {
    if (e.code !== "ENOENT" || platform !== "win32" || !exists(WINDOWS_EXE)) throw e;
    return run(WINDOWS_EXE, args, { encoding: "utf8", windowsHide: true });
  }
}

// What `tailscale serve` already proxies an HTTPS port to, from `tailscale serve status --json`.
export function portHolder(status, port) {
  const key = Object.keys(status?.Web ?? {}).find((k) => k.endsWith(`:${port}`));
  return key ? status.Web[key].Handlers?.["/"]?.Proxy ?? null : null;
}
