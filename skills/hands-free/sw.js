// Hands-free service worker: alerts for new questions, and a calm page when no session runs.
// Registered as /sw.js?t=<token>, so it knows the page link.
const token = new URL(location.href).searchParams.get("t");
const home = `/?t=${token}`;

const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Hands-free</title>
<style>
  :root { --bg: #f5f3ef; --ink: #1d1b18; --muted: #625d55; --accent: #4b45d6; color-scheme: light; }
  @media (prefers-color-scheme: dark) { :root { --bg: #0e0f12; --ink: #eeece8; --muted: #a8a49c; --accent: #938dff; color-scheme: dark; } }
  body { margin: 0; min-height: 100vh; display: grid; place-content: center; gap: 10px; padding: 24px 16px; text-align: center;
    background: var(--bg); color: var(--ink); font: 17px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .orb { width: 96px; height: 96px; margin: 0 auto 14px; border-radius: 50%;
    background: radial-gradient(circle at 32% 28%, rgb(255 255 255 / .6), transparent 40%),
      radial-gradient(circle at 72% 72%, rgb(255 138 91 / .8), transparent 55%), radial-gradient(circle at 28% 72%, #b46cf2, transparent 60%), #6d5efc;
    box-shadow: 0 18px 50px -16px rgb(109 94 252 / .7); }
  h1 { font-size: 1.4rem; margin: 0; letter-spacing: -.02em; }
  p { color: var(--muted); margin: 0; max-width: 32ch; }
  a { color: var(--accent); font-weight: 600; margin-top: 8px; }
</style></head><body><main>
<div class="orb" aria-hidden="true"></div>
<h1>No session running</h1>
<p>Your agent starts one when it needs you. With alerts on, your phone tells you.</p>
<p><a href="${home}">Try again</a></p>
</main></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// Page loads only; the live stream and the voice go straight to the network.
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "content-type": "text/html; charset=utf-8" } })));
});

self.addEventListener("push", (e) => e.waitUntil((async () => {
  const data = e.data ? e.data.json() : {};
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (pages.some((p) => p.visibilityState === "visible")) return; // the page is already speaking it
  await self.registration.showNotification(data.title || "Your agent asks", {
    body: data.body || "A new question is waiting.",
    tag: "ask", renotify: true, // a newer question replaces the older alert, and still buzzes
    icon: `/icon-192.png?t=${token}`,
    vibrate: [20, 50, 20],
  });
})()));

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const page = pages.find((p) => new URL(p.url).pathname === "/");
    if (page) return page.focus();
    return self.clients.openWindow(home);
  })());
});
