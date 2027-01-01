// Guarda la app completa para usarla sin internet. Cada versión va entera en su propia copia: nunca se mezclan archivos.
// `scripts/publicar.sh` llena la versión y la lista de archivos con sus huellas.
const VERSION = '998b775-d8e32cd2';
const ARCHIVOS = {"actualizar.js": "sha256-ZElNi5K4v7cOZNSYrgJTIKMRjmoWvWpvrqgWkiuL2i8=", "analista.js": "sha256-ByKvEm70GUDbjvjcRrCEuJocaXTCClm93xRi0IQLHFc=", "app.css": "sha256-9XeRMJeODCTYtqtK+c2QOehH8tvw/tvghujDYwx5sRU=", "app.js": "sha256-HPbNwO/P1bR5azZOXG5Vo9DlFaTdUjVfzkJr8otOTwk=", "calibrar.js": "sha256-xJ1CeR2B1iAqBXGMpuJjlrjjm6DN7JDSRJfH1rcMX2I=", "cara.bin": "sha256-PaZQbLY2XeXUuLwwCWgwXaOK/EWxQ8XiPTf1G79zdUY=", "cara.js": "sha256-EP8/UKHjuHzkdkeeqbtwvBZSJDrhWrmtjLhayd2eMFs=", "cara.wasm": "sha256-0vS/VsqQJKvhGxjC7sJRHzWNPsuG0OGDA5aTKYqrR20=", "dibujos.js": "sha256-iIXSVLrAvPwW83itLzN3iExSYi7ucBsRFXkhNbcDk1A=", "fino.js": "sha256-5MplfZ8P9prB2Bb6RtSYqFH0+pceFDly5AOLZQUlEdI=", "grabar.js": "sha256-p8E08NBF2J0mXiug6AA6dqTUsPguGccJpVHBaheNDDs=", "hoja-calibracion.pdf": "sha256-Q1PC0qaytVgsKOs1ChL25wxOhW0dshFiKVcXutJu3nQ=", "icono-180.png": "sha256-6ERazWhyLqFYfzwABjmnq44ZliNHGyJ2vSH6k2lzVjw=", "icono-192.png": "sha256-PTL4RYN0u246k2w9oURZxsscmQVvvxfKFArEmMJ74UY=", "icono-512.png": "sha256-Zvso0F9dtb2C4+PpeANqkENYIx38Zmt+Ijp4mEciA6Q=", "icono.svg": "sha256-QvpRRo9L787Tyw7Ilr0YT7q6cnsl3/4Qc4R57jUvj+A=", "iconos.js": "sha256-4vrPXI9+hWTDTdrAZiqeUMzQ3iREl8BcGWgnWWCInQY=", "index.html": "sha256-hX8sfZil04XX82dV/jQJkq7/GC5RHnpjFxBBOvTMJsE=", "informe.js": "sha256-2nmZ7Qx52hZYcq3SR8PpFrKvMAAj4n2JfoNJ89oEL5o=", "manifest.webmanifest": "sha256-X7KS3xYB4dBI6ZMZpU1BxRXVBJVmqiuTWfRH4HlZsvk=", "medidas.js": "sha256-vPiXcFIwv6PnVwNLPv25y5IqnmAFWKdMnb+TmroDUcU=", "modelo.bin": "sha256-i4UNlpNLAE9QRxQw8a7GGK07Tw46fgz36DuQHfP7BVo=", "mp4.js": "sha256-3LJ+AXxzdq8S3CtcDX+AHyMWvsnCw9lE7dRWf0tC05s=", "nistagmo.js": "sha256-G1K+10n6VeG2+taAf86gTsKPbB6Jni8TxmPASWZSPq4=", "ojo.wasm": "sha256-0AGYaA2Wh9EOEzDAN5VUSfZV0lzIDS8L9nKMIOCOufE=", "pruebas.js": "sha256-yP8SYNElYzCHHfUv0SXaopChy6J+z6lyOIBKf9Vabmw=", "pupila.bin": "sha256-M/yuZY4nXyDHk/H5Jc77bOiuIjZznpOQpxQhp9iTi7U=", "red.js": "sha256-bYANzMhA4INsCMEZPjfLlEcT9WbIEV82MngCePAAUz4=", "version.js": "sha256-Y/R6tm8dgqdGlfLz3GfaQWjtzphBe3U3yxK2OK2ZBZw=", "./": "sha256-hX8sfZil04XX82dV/jQJkq7/GC5RHnpjFxBBOvTMJsE="};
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
