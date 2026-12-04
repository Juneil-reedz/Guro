const SHELL_PREFIX = "guro-student-shell-";
const ACTIVE_BUILD = "/offline-assets.json";
const DEV = new URL(self.location.href).searchParams.has("dev");
self.addEventListener("install", (e) => e.waitUntil((async () => {
  if (DEV) return self.skipWaiting();
  const response = await fetch(ACTIVE_BUILD, { cache: "no-store" });
  const manifest = await response.json();
  const cache = await caches.open(SHELL_PREFIX + manifest.build);
  await cache.addAll(manifest.paths.map((path) => new Request(path, { cache: "reload" })));
  await cache.put(ACTIVE_BUILD, new Response(JSON.stringify(manifest)));
  await self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const complete = [];
  for (const key of await caches.keys()) {
    if (key.startsWith(SHELL_PREFIX) && await (await caches.open(key)).match(ACTIVE_BUILD)) complete.push(key);
  }
  // Keep the previous shell available to tabs still running its JavaScript.
  await Promise.all(complete.slice(0, -2).map((key) => caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  if (DEV) return;
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  const root = e.request.mode === "navigate" && url.pathname === "/" && !url.search;
  const asset = url.pathname.startsWith("/assets/") || ["/icon.png", "/manifest.webmanifest"].includes(url.pathname);
  if (!root && !asset) return;
  e.respondWith((async () => {
    // The same static file can be requested with different Origin headers during install and reload.
    if (asset) return await caches.match(e.request, { ignoreVary: true }) || fetch(e.request);
    try { return await fetch(e.request); }
    catch (error) {
      for (const key of (await caches.keys()).reverse()) {
        if (!key.startsWith(SHELL_PREFIX)) continue;
        const cache = await caches.open(key);
        if (await cache.match(ACTIVE_BUILD)) return await cache.match("/") || Response.error();
      }
      throw error;
    }
  })());
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "E-Pandu", { body: d.body || "", icon: "/icon.png", badge: "/icon.png", tag: d.tag, renotify: !!d.tag, data: { url: d.url || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if (w.url.startsWith(self.location.origin)) return w.focus().then(() => w.navigate(url));
    return self.clients.openWindow(url);
  }));
});
