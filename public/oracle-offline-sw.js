/* Cache only the public app shell and static assets; never API, auth or bridge responses. */
const META = "oracle-offline-meta-v1";
const META_KEY = "/__oracle_offline_active__";
const IMAGES = "oracle-offline-viewed-images-v1";
const PREFIX = "oracle-offline-shell-";
let preparing = false;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function activeCache() {
  const data = await (await caches.open(META)).match(META_KEY);
  return data ? data.text() : null;
}
async function prepare(port) {
  if (preparing) { port.postMessage({ error: "Já existe uma preparação em andamento." }); return; }
  preparing = true;
  let staging = "";
  try {
    const response = await fetch("/oracle-offline-assets.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Lista de arquivos offline indisponível.");
    const manifest = await response.json();
    if (!/^[a-f0-9]{20}$/.test(manifest.version) || !Array.isArray(manifest.assets)) throw new Error("Manifesto inválido.");
    const urls = ["/", ...manifest.assets.filter((url) => typeof url === "string" && (url.startsWith("/_next/static/") || url === "/oracle-mark.svg"))];
    staging = PREFIX + manifest.version + "-" + Date.now();
    const cache = await caches.open(staging);
    let done = 0;
    for (let from = 0; from < urls.length; from += 5) {
      await Promise.all(urls.slice(from, from + 5).map(async (url) => {
        const asset = await fetch(url, { cache: "reload", credentials: "same-origin" });
        if (!asset.ok || asset.redirected) throw new Error("Falha ao preparar " + url);
        await cache.put(url, asset);
        port.postMessage({ done: ++done, total: urls.length });
      }));
    }
    await (await caches.open(META)).put(META_KEY, new Response(staging));
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== staging) await caches.delete(key);
    port.postMessage({ ready: true });
  } catch (error) {
    if (staging) await caches.delete(staging);
    port.postMessage({ error: error.message || "Não foi possível preparar a interface." });
  } finally { preparing = false; }
}
self.addEventListener("message", (event) => {
  const port = event.ports[0];
  if (!port) return;
  if (event.data?.type === "oracle-prepare-offline") event.waitUntil(prepare(port));
  if (event.data?.type === "oracle-offline-status") event.waitUntil(activeCache().then((key) => port.postMessage({ ready: Boolean(key) })));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(fetch(request).catch(async () => {
      const key = await activeCache();
      const cached = key && await (await caches.open(key)).match("/");
      return cached || new Response("Abra o OracleRPG conectado e prepare a interface offline nas configurações.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
    }));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname === "/oracle-mark.svg") {
    event.respondWith((async () => {
      const key = await activeCache();
      const cached = key && await (await caches.open(key)).match(url.pathname);
      return cached || fetch(request);
    })());
  } else if (["/compendium/", "/textures/", "/cyberpunk/", "/crafting-item-icons/"].some((prefix) => url.pathname.startsWith(prefix)) && request.destination === "image") {
    event.respondWith((async () => {
      const cache = await caches.open(IMAGES);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        return await cache.match(request) || new Response("", { status: 503 });
      }
    })());
  }
});
