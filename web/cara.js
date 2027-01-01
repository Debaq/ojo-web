// Video de cara completa: la red de puntos e iris (cara.wasm, en Blood) ubica comisuras e iris en cada cuadro.
import { nuevoLienzo, pedir } from './red.js';
import { crearMedidor } from './fino.js';

const LADO = 256, PUNTOS = 478;
// Puntos por ojo. `der` = comisura del lado derecho del paciente.
const OJOS = {
  OD: { der: 33, izq: 133, sup: 159, inf: 145, iris: 468 },
  OI: { der: 362, izq: 263, sup: 386, inf: 374, iris: 473 },
};
const CERRADO = 0.15; // apertura / ancho del ojo; bajo esto es parpadeo
const ASIENTA = 4; // pasadas para acomodar el recorte al empezar un tramo
const REINTENTO_S = 0.5; // sin cara a la vista, cada cuánto se vuelve a buscar

export async function cargarCara() {
  const [wasm, modelo] = await Promise.all([pedir('cara.wasm'), pedir('cara.bin')]);
  const e = (await WebAssembly.instantiate(wasm, {})).instance.exports;
  e.__wasm_call_ctors?.();
  const p = e.blood_alloc(modelo.byteLength, 16) >>> 0;
  new Uint8Array(e.memory.buffer).set(new Uint8Array(modelo), p);
  const caja = e.cara_abrir(p, modelo.byteLength);
  e.blood_free(p, modelo.byteLength);
  if (!caja) throw new Error('El modelo de la cara no es válido');
  const nImg = 4 * LADO * LADO, nSal = 1 + 3 * PUNTOS;
  const img = e.blood_alloc(nImg, 16) >>> 0, sal = e.blood_alloc(4 * nSal, 16) >>> 0;
  const g = nuevoLienzo(LADO, LADO).getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';

  const largo = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  // Corre la red en un recorte cuadrado {x, y, lado, giro} y devuelve los puntos en px del video.
  function correr(fuente, z) {
    const k = LADO / z.lado, c = Math.cos(z.giro), s = Math.sin(z.giro);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, LADO, LADO);
    g.setTransform(k * c, -k * s, k * s, k * c, LADO / 2 - k * (c * z.x + s * z.y), LADO / 2 - k * (c * z.y - s * z.x));
    g.drawImage(fuente, 0, 0);
    new Uint8Array(e.memory.buffer).set(g.getImageData(0, 0, LADO, LADO).data, img);
    if (!e.cara_buscar(caja, img, nImg, sal, nSal)) throw new Error('La red de la cara falló');
    const r = new Float32Array(e.memory.buffer, sal, nSal), pts = [];
    for (let i = 0; i < PUNTOS; i++) {
      const u = (r[1 + 3 * i] - LADO / 2) / k, v = (r[2 + 3 * i] - LADO / 2) / k;
      pts.push([z.x + c * u - s * v, z.y + s * u + c * v]);
    }
    return { presencia: r[0], pts };
  }

  // Recorte para el cuadro siguiente: la cara con holgura y los ojos horizontales.
  function encuadrar(pts) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of pts) { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); }
    const [x0, y0] = pts[OJOS.OD.der], [x1, y1] = pts[OJOS.OI.izq];
    return { x: (a + c) / 2, y: (b + d) / 2, lado: 1.5 * Math.max(c - a, d - b), giro: Math.atan2(y1 - y0, x1 - x0) };
  }

  // Una máscara puede parecer cara: aquí los iris deben caber en los ojos y estar entre las comisuras.
  function esCara({ presencia, pts }) {
    return presencia > 0.9 && Object.values(OJOS).every((k) => {
      const a = pts[k.der], b = pts[k.izq], c = pts[k.iris], ancho = largo(a, b), r = largo(c, pts[k.iris + 1]);
      return r > 0.1 * ancho && r < 0.4 * ancho && largo(c, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) < 0.6 * ancho;
    });
  }

  // Cara nueva: prueba recortes de varios tamaños y afina cada uno con su propio resultado.
  function rastrear(fuente, W, H) {
    const menor = Math.min(W, H);
    for (const f of [1, 0.7, 0.5]) {
      const l = f * menor;
      for (let y = l / 2; y <= H - l / 2 + 1; y += l / 2) for (let x = l / 2; x <= W - l / 2 + 1; x += l / 2) {
        let z = { x, y, lado: l, giro: 0 }, r;
        for (let i = 0; i < 2; i++) {
          r = correr(fuente, z);
          z = encuadrar(r.pts);
          if (!(z.lado > 40 && z.lado < 3 * menor)) { r.presencia = 0; break; }
        }
        if (r.presencia > 0.9 && esCara(correr(fuente, z))) return z;
      }
    }
    return null;
  }

  // Los puntos dependen un poco del recorte: sin esto, los primeros cuadros de cada tramo salen corridos unos 2 grados.
  function asentar(fuente, z) {
    for (let i = 0; i < ASIENTA && z; i++) {
      const r = correr(fuente, z);
      z = r.presencia < 0.5 ? null : encuadrar(r.pts);
    }
    return z;
  }

  const medir = crearMedidor();
  let nueva = false, zona = null, intento = -Infinity;

  /**
   * Iris de ambos ojos en px de `fuente` (video o lienzo de W x H), o null si no hay cara.
   * `rel` es la posición respecto de las comisuras, en radios de iris: no cambia si la cabeza se mueve o se acerca.
   */
  function buscarCara(fuente, W, H, t, conFino = false) {
    if (nueva) medir.olvidar();
    if (nueva && zona) {
      // La semilla viene de otro momento del video: se afina antes de medir.
      zona = asentar(fuente, zona);
    }
    nueva = false;
    if (!zona) {
      if (Math.abs(t - intento) < REINTENTO_S && t > intento) return null;
      intento = t;
      zona = rastrear(fuente, W, H);
      zona &&= asentar(fuente, zona);
      if (!zona) return null;
    }
    let r = correr(fuente, zona);
    if (r.presencia < 0.5) {
      zona = rastrear(fuente, W, H);
      medir.olvidar();
      intento = t;
      if (!zona) return null;
      r = correr(fuente, zona);
    }
    const p = r.pts;
    zona = encuadrar(p);
    const res = {}, ojos = {};
    for (const [ojo, k] of Object.entries(OJOS)) {
      const a = p[k.der], b = p[k.izq], c = p[k.iris], ancho = largo(a, b);
      let radio = 0;
      for (let i = 1; i <= 4; i++) radio += largo(c, p[k.iris + i]) / 4;
      const abierto = largo(p[k.sup], p[k.inf]) >= CERRADO * ancho;
      ojos[ojo] = { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, ancho, giro: Math.atan2(b[1] - a[1], b[0] - a[0]), x: c[0], y: c[1], r: radio, abierto };
      if (!abierto) { res[ojo] = null; continue; }
      const u = [(b[0] - a[0]) / ancho, (b[1] - a[1]) / ancho];
      const d = [c[0] - (a[0] + b[0]) / 2, c[1] - (a[1] + b[1]) / 2];
      res[ojo] = { x: c[0], y: c[1], r: radio, rel: { x: (d[0] * u[0] + d[1] * u[1]) / radio, y: (d[1] * u[0] - d[0] * u[1]) / radio, r: 1 } };
    }
    if (conFino) res.fino = medir(fuente, W, H, ojos);
    return res;
  }
  /** Empieza otro tramo: `semilla` es una zona de `buscarCara.zona()` o null. */
  buscarCara.partir = (semilla) => { zona = semilla; nueva = true; intento = -Infinity; };
  buscarCara.zona = () => zona;
  return buscarCara;
}
