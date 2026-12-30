// Primer plano o máscara: siev_ojo ubica el ojo y siev_pupila afina el centro de la pupila (ojo.wasm, en Blood).
const LADO = 64; // recorte alrededor del ojo ya hallado
const ANCHO = 160; // ancho de red para la zona completa de un ojo (escala del entrenamiento)
const MAX = 320;
const UMBRAL = 0.5;
const CADA = 4; // cada cuántos cuadros se vuelve a ubicar el ojo si la pupila se sigue bien
const PUPILA = 96; // recorte de siev_pupila
const PUPILA_ZONA = 0.4; // lo que cubre ese recorte, en anchos de zona (192 de 480 px)

// En la página se usa un <canvas> común: Safari no siempre dibuja un <video> en uno fuera de pantalla.
export const nuevoLienzo = (w, h) => (typeof document === 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

export async function pedir(u) {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`No se pudo cargar ${u}`);
  return r.arrayBuffer();
}

export async function cargarRed() {
  const [wasm, mOjo, mPupila] = await Promise.all(['ojo.wasm', 'modelo.bin', 'pupila.bin'].map(pedir));
  const e = (await WebAssembly.instantiate(wasm, {})).instance.exports;
  e.__wasm_call_ctors?.();
  const abrir = (f, modelo) => {
    const p = e.blood_alloc(modelo.byteLength, 16) >>> 0;
    new Uint8Array(e.memory.buffer).set(new Uint8Array(modelo), p);
    const caja = f(p, modelo.byteLength);
    e.blood_free(p, modelo.byteLength);
    if (!caja) throw new Error('El modelo no es válido');
    return caja;
  };
  const caja = abrir(e.ojo_abrir, mOjo), cajaPupila = abrir(e.pupila_abrir, mPupila);
  const gris = e.blood_alloc(4 * ANCHO * MAX, 16) >>> 0;
  const sal = e.blood_alloc(16, 16) >>> 0;
  const g = nuevoLienzo(ANCHO, MAX).getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';

  function aGris(w, h) {
    const d = g.getImageData(0, 0, w, h).data;
    const f = new Float32Array(e.memory.buffer, gris, w * h);
    for (let i = 0, j = 0; i < f.length; i++, j += 4) f[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  }

  // Corre la red sobre un recorte (px de red dentro de la zona) y devuelve el ojo en px del video.
  function correr(fuente, z, esc, x0, y0, w, h) {
    // La red aprendió con el lado nasal a la derecha: el ojo izquierdo va en espejo.
    const espejo = z.ojo === 'OI';
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.setTransform(espejo ? -1 : 1, 0, 0, 1, espejo ? z.w / esc - x0 : -x0, -y0);
    g.drawImage(fuente, z.x, z.y, z.w, z.h, 0, 0, z.w / esc, z.h / esc);
    aGris(w, h);
    if (!e.ojo_buscar(caja, gris, w * h, h, w, sal, 4)) return null;
    const [conf, cx, cy, r] = new Float32Array(e.memory.buffer, sal, 4);
    if (!(conf >= UMBRAL)) return null;
    const u = (cx + x0) * esc;
    return { x: z.x + (espejo ? z.w - u : u), y: z.y + (cy + y0) * esc, r: r * esc };
  }

  // Recorte de siev_pupila como en SIEV: promedio de píxeles y borde repetido.
  const crudo = nuevoLienzo(16, 16), gCrudo = crudo.getContext('2d', { willReadFrequently: true });
  function recortar(fuente, x0, y0, f, espejo) {
    const W = fuente.videoWidth || fuente.width, H = fuente.videoHeight || fuente.height;
    const lim = (v, m) => Math.min(Math.max(v, 0), m);
    const xi = lim(Math.floor(x0) - 1, W - 1), yi = lim(Math.floor(y0) - 1, H - 1);
    const w = lim(Math.ceil(x0 + PUPILA * f) + 1, W) - xi || 1, h = lim(Math.ceil(y0 + PUPILA * f) + 1, H) - yi || 1;
    let g2 = fuente.getContext?.('2d'), ox = xi, oy = yi;
    if (!g2) {
      if (crudo.width < w || crudo.height < h) { crudo.width = w; crudo.height = h; }
      gCrudo.drawImage(fuente, xi, yi, w, h, 0, 0, w, h);
      g2 = gCrudo;
      ox = oy = 0;
    }
    const d = g2.getImageData(ox, oy, w, h).data;
    const luz = new Float32Array(w * h);
    for (let i = 0, j = 0; i < luz.length; i++, j += 4) luz[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    // Muestras por lado de cada píxel del recorte, con interpolación si no caen justo en un píxel.
    const n = Math.max(1, Math.round(f)), m = PUPILA * n;
    const eje = (o, base, tope) => {
      const i0 = new Int32Array(m), i1 = new Int32Array(m), k = new Float32Array(m);
      for (let i = 0; i < m; i++) {
        const v = o + ((i + 0.5) / n) * f - 0.5 - base, b = Math.floor(v + 1e-6);
        i0[i] = lim(b, tope - 1);
        i1[i] = lim(b + 1, tope - 1);
        k[i] = Math.max(0, v - b);
      }
      return [i0, i1, k];
    };
    const [a0, a1, ka] = eje(x0, xi, w), [b0, b1, kb] = eje(y0, yi, h);
    const sal = new Float32Array(e.memory.buffer, gris, PUPILA * PUPILA).fill(0), esc = 1 / (255 * n * n);
    for (let y = 0; y < m; y++) {
      const p = b0[y] * w, q = b1[y] * w, kv = kb[y], fila = Math.floor(y / n) * PUPILA;
      for (let x = 0; x < m; x++) {
        const u = a0[x], v = a1[x], ku = ka[x];
        const arriba = luz[p + u] + ku * (luz[p + v] - luz[p + u]), abajo = luz[q + u] + ku * (luz[q + v] - luz[q + u]);
        const c = Math.floor(x / n);
        sal[fila + (espejo ? PUPILA - 1 - c : c)] += (arriba + kv * (abajo - arriba)) * esc;
      }
    }
  }

  // Centro de la pupila alrededor de (x, y), o null si no se ve.
  function pupila(fuente, z, x, y) {
    const f = (PUPILA_ZONA * z.w) / PUPILA, espejo = z.ojo === 'OI';
    const u0 = Math.round(x / f) - PUPILA / 2, v0 = Math.round(y / f) - PUPILA / 2;
    recortar(fuente, u0 * f, v0 * f, f, espejo);
    if (!e.pupila_buscar(cajaPupila, gris, PUPILA * PUPILA, sal, 4)) return null;
    const [visible, cx, cy, area] = new Float32Array(e.memory.buffer, sal, 4);
    if (!(visible > 0.5 && area >= 20)) return null;
    return { x: (u0 + (espejo ? PUPILA - 1 - cx : cx) + 0.5) * f, y: (v0 + cy + 0.5) * f };
  }

  /** Ojo de una zona {x, y, w, h, ojo}: centro de la pupila y radio del iris. `previo` es el último hallado o null. */
  return function buscar(fuente, z, previo) {
    const lejos = z.w / 60; // más que esto desde el cuadro anterior pide mirar de nuevo
    if (previo?.edad < CADA - 1) {
      const p = pupila(fuente, z, previo.x, previo.y);
      if (p && Math.hypot(p.x - previo.x, p.y - previo.y) <= lejos) return { ...p, r: previo.r, edad: previo.edad + 1 };
    }
    const esc = Math.max(z.w / ANCHO, z.h / MAX);
    const w = z.w / esc, h = z.h / esc;
    let i = null;
    if (previo && w >= LADO && h >= LADO) {
      const u = (z.ojo === 'OI' ? z.x + z.w - previo.x : previo.x - z.x) / esc;
      const v = (previo.y - z.y) / esc;
      const lim = (a, m) => Math.round(Math.min(Math.max(a - LADO / 2, 0), m - LADO));
      i = correr(fuente, z, esc, lim(u, w), lim(v, h), LADO, LADO);
    }
    const a16 = (n) => Math.max(16, Math.ceil(n / 16 - 0.001) * 16);
    i ??= correr(fuente, z, esc, 0, 0, a16(w), a16(h));
    if (!i) return null;
    // El recorte va donde estaba la pupila; la marca de siev_ojo tiembla y solo sirve si no hay otra cerca.
    const cerca = previo && Math.hypot(previo.x - i.x, previo.y - i.y) < i.r;
    const c = cerca ? previo : i;
    let p = pupila(fuente, z, c.x, c.y);
    // Si quedó lejos del centro del recorte, una segunda pasada centrada en ella.
    if (p && Math.hypot(p.x - c.x, p.y - c.y) > lejos) p = pupila(fuente, z, p.x, p.y) ?? p;
    return p && { ...p, r: i.r, edad: 0 };
  };
}
