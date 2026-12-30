// Busca versiones nuevas y las pone solas cuando nadie está usando la app.
import { VERSION } from './version.js';

const CADA_MS = 30 * 60_000;

/** `ocupado()` dice si recargar ahora haría perder algo. */
export async function vigilarVersion(ocupado) {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  if (VERSION.commit === 'local') {
    // En desarrollo no se guarda nada: siempre se ve lo último.
    for (const r of await sw.getRegistrations()) await r.unregister();
    for (const n of await caches.keys()) if (n.startsWith('ojo-web')) await caches.delete(n);
    return;
  }
  // En la primera visita también cambia el control, pero no hay nada que recargar.
  let habia = Boolean(sw.controller), recargar = false;
  sw.addEventListener('controllerchange', () => { recargar = habia; habia = true; intentar(); });
  const r = await sw.register('sw.js', { updateViaCache: 'none' });
  function intentar() {
    if (ocupado()) return;
    if (recargar) { recargar = false; location.reload(); } else if (r.waiting && sw.controller) r.waiting.postMessage('activar');
  }
  setInterval(intentar, 2000);
  const buscar = () => { if (document.visibilityState === 'visible') r.update().catch(() => {}); }; // sin internet, a la próxima
  document.addEventListener('visibilitychange', buscar);
  addEventListener('online', buscar);
  setInterval(buscar, CADA_MS);
}

/** Muestra cómo dejar la app en la pantalla de inicio, si todavía no lo está. */
export function ofrecerInstalar(caja, boton, texto) {
  const instalada = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
  if (instalada) return;
  let pedido = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedido = e; caja.hidden = boton.hidden = false; });
  addEventListener('appinstalled', () => { caja.hidden = true; });
  boton.onclick = async () => { await pedido?.prompt(); pedido = null; boton.hidden = true; };
  if (esIOS) { texto.textContent = 'Para tenerla como app: en Safari, toca Compartir y luego «Agregar a inicio».'; caja.hidden = false; }
}
export const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
