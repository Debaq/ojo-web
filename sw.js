// Sin internet: primero la red y, si no hay, la copia guardada.
const CACHE = 'ojo-web-8';
const ARCHIVOS = ['./', 'index.html', 'app.css', 'app.js', 'red.js', 'cara.js', 'nistagmo.js', 'cara.wasm', 'cara.bin', 'mp4.js', 'analista.js', 'pruebas.js', 'grabar.js', 'fino.js', 'medidas.js', 'dibujos.js', 'informe.js', 'icono.svg', 'manifest.webmanifest'];
const OPCIONALES = ['ojo.wasm', 'modelo.bin', 'pupila.bin']; // modo máscara: puede no venir
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS).then(() => Promise.allSettled(OPCIONALES.map((x) => c.add(x))))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((n) => Promise.all(n.filter((x) => x.startsWith('ojo-web') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch (err) {
      const r = await c.match(e.request, { ignoreSearch: true });
      if (r) return r;
      throw err;
    }
  })());
});
