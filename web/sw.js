// Guarda la app completa para usarla sin internet. Cada versión va entera en su propia copia: nunca se mezclan archivos.
// `scripts/publicar.sh` llena la versión y la lista de archivos con sus huellas.
const VERSION = 'local';
const ARCHIVOS = {};
const COPIA = `ojo-web-${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(COPIA);
  // Con la huella, un archivo que todavía llega de la versión anterior hace fallar la instalación y se reintenta después.
  await c.addAll(Object.entries(ARCHIVOS).map(([u, integrity]) => new Request(u, { cache: 'reload', integrity })));
  // Las primeras versiones (ojo-web-1 a 9) no saben avisar: se reemplazan de inmediato.
  if ((await caches.keys()).some((n) => /^ojo-web-\d$/.test(n))) await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n.startsWith('ojo-web') && n !== COPIA) await caches.delete(n);
  await self.clients.claim();
})()));
// La versión nueva espera hasta que la página avise que no está ocupada.
self.addEventListener('message', (e) => { if (e.data === 'activar') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(COPIA).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r ?? fetch(e.request)));
});
