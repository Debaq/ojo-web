// Afina el movimiento horizontal en modo cara. Los puntos de la red tiemblan casi 1 px; aquí se usan de guía y
// se mide en la imagen completa: el borde del iris, y cuánto se corrió la piel que rodea al ojo desde el cuadro anterior.
import { nuevoLienzo } from './red.js';

const PASO = 0.05, LADOS = 0.85, SOBRE = 0.75, BAJO = 0.65; // piel alrededor del ojo, en anchos de ojo
const PIEL = [];
for (let y = -SOBRE; y < BAJO; y += PASO) for (let x = -LADOS; x < LADOS; x += PASO) if (!(Math.abs(x) < 0.58 && y > -0.42 && y < 0.3)) PIEL.push([x, y]);
const RAYOS = []; // hacia los costados del iris; los párpados tapan arriba y abajo
for (let a = -40; a < 56; a += 4) RAYOS.push((a * Math.PI) / 180);
for (let a = 125; a < 221; a += 4) RAYOS.push((a * Math.PI) / 180);
const BORDE = Array.from({ length: 9 }, (_, i) => Math.exp(-0.5 * (((i - 4) * 0.5) / 1.2) ** 2));
const SUMA_BORDE = BORDE.reduce((a, b) => a + b, 0);
const LENTO_S = 0.13; // más lento que esto, la cabeza se sigue con las comisuras

const mitad = (v) => { const o = Float64Array.from(v).sort(); return o[o.length >> 1]; };

/** Resuelve A·x = b (simétrica, n chico) por eliminación; null si es singular. */
function resolver(A, n) {
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    if (Math.abs(A[p][i]) < 1e-9) return null;
    [A[i], A[p]] = [A[p], A[i]];
    for (let k = 0; k < n; k++) if (k !== i) { const q = A[k][i] / A[i][i]; if (q) for (let j = i; j <= n; j++) A[k][j] -= q * A[i][j]; }
  }
  return A.slice(0, n).map((f, i) => f[n] / f[i]);
}
function minimos(X, y, w, n) {
  const A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let i = 0; i < y.length; i++) for (let a = 0; a < n; a++) {
    const q = w[i] * X[i * n + a];
    if (!q) continue;
    for (let b = a; b < n; b++) A[a][b] += q * X[i * n + b];
    A[a][n] += q * y[i];
  }
  for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) A[a][b] = A[b][a];
  return A;
}

const crudo = { cv: null, g: null };
/** Luminancia de un rectángulo de la fuente, con su versión suavizada. */
function recorte(fuente, W, H, x0, y0, x1, y1) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  const w = Math.min(W, Math.ceil(x1)) - x0, h = Math.min(H, Math.ceil(y1)) - y0;
  if (w < 24 || h < 24) return null;
  let g = fuente.getContext?.('2d'), ox = x0, oy = y0;
  if (!g) {
    crudo.cv ??= nuevoLienzo(w, h);
    crudo.g ??= crudo.cv.getContext('2d', { willReadFrequently: true });
    if (crudo.cv.width < w || crudo.cv.height < h) { crudo.cv.width = w; crudo.cv.height = h; }
    crudo.g.drawImage(fuente, x0, y0, w, h, 0, 0, w, h);
    g = crudo.g;
    ox = oy = 0;
  }
  const d = g.getImageData(ox, oy, w, h).data, luz = new Float32Array(w * h), aux = new Float32Array(w * h), sua = new Float32Array(w * h);
  for (let i = 0, j = 0; i < luz.length; i++, j += 4) luz[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  const pasa = (de, a, n, m, dn, dm) => {
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      const b = j * dm, k = (q) => de[b + Math.min(n - 1, Math.max(0, i + q)) * dn];
      a[b + i * dn] = (k(-2) + 4 * k(-1) + 6 * k(0) + 4 * k(1) + k(2)) / 16;
    }
  };
  pasa(luz, aux, w, h, 1, w);
  pasa(aux, sua, h, w, w, 1);
  return { luz, sua, x0, y0, w, h };
}
function valor(r, v, x, y) {
  x = Math.min(Math.max(x - 0.5 - r.x0, 0), r.w - 1.001);
  y = Math.min(Math.max(y - 0.5 - r.y0, 0), r.h - 1.001);
  const a = x | 0, b = y | 0, u = x - a, t = y - b, i = b * r.w + a;
  return (v[i] * (1 - u) + v[i + 1] * u) * (1 - t) + (v[i + r.w] * (1 - u) + v[i + r.w + 1] * u) * t;
}

/** Centro del iris por su borde, partiendo de lo que dice la red. */
function borde(r, x, y, R, giro) {
  const n = Math.floor((0.85 * R) / 0.5), m = n - 8;
  if (m < 5) return null; // iris de menos de 8 px de radio
  const crudoR = new Float64Array(n), s = new Float64Array(m), d = new Float64Array(m), N = RAYOS.length;
  const radio = new Float64Array(N), fuerza = new Float64Array(N), X = new Float64Array(3 * N);
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    for (let k = 0; k < N; k++) {
      const c = Math.cos(RAYOS[k] + giro), q = Math.sin(RAYOS[k] + giro);
      for (let i = 0; i < n; i++) { const e = 0.6 * R + 0.5 * i; crudoR[i] = valor(r, r.luz, x + c * e, y + q * e); }
      for (let i = 0; i < m; i++) { let a = 0; for (let j = 0; j < 9; j++) a += BORDE[j] * crudoR[i + j]; s[i] = a / SUMA_BORDE; }
      const er = (i) => 0.6 * R + 0.5 * (i + 4);
      for (let i = 0; i < m; i++) d[i] = ((s[Math.min(m - 1, i + 1)] - s[Math.max(0, i - 1)]) / 2) * Math.exp(-0.5 * ((er(i) - R) / (0.18 * R)) ** 2);
      let j = 1;
      for (let i = 1; i < m - 1; i++) if (d[i] > d[j]) j = i;
      const z = d[j - 1] - 2 * d[j] + d[j + 1];
      radio[k] = er(j) + (Math.abs(z) > 1e-6 ? Math.max(-0.5, Math.min(0.5, (0.5 * (d[j - 1] - d[j + 1])) / z)) * 0.5 : 0) - R;
      fuerza[k] = d[j];
      X[3 * k] = c; X[3 * k + 1] = q; X[3 * k + 2] = 1;
    }
    const tope = [...fuerza].sort((a, b) => b - a)[6], ok = fuerza.map((f) => (f > 0.15 * tope && f > 0 ? 1 : 0));
    if (ok.reduce((a, b) => a + b, 0) < 12) return null;
    let w = fuerza.map((f, k) => f * ok[k]), sol = null;
    for (let i = 0; i < 5; i++) {
      const A = minimos(X, radio, w, 3);
      A[2][2] += 0.9 * w.reduce((a, b) => a + b, 0);
      sol = resolver(A, 3);
      if (!sol) return null;
      const res = radio.map((v, k) => v - sol[0] * X[3 * k] - sol[1] * X[3 * k + 1] - sol[2]);
      const e = 1.4826 * mitad([...res].filter((_, k) => ok[k]).map(Math.abs)) + 0.15;
      w = fuerza.map((f, k) => (ok[k] * f) / (1 + (res[k] / (2 * e)) ** 2) ** 2);
    }
    x += sol[0]; y += sol[1];
  }
  return [x, y];
}

/** Corrimiento de la piel alrededor del ojo entre dos cuadros, en px. `a` y `b`: { cx, cy, ancho, giro }. */
function corrimiento(r0, r1, a, b) {
  const n = PIEL.length, X = new Float64Array(6 * n), e = new Float64Array(n), I0 = new Float64Array(n), rx = new Float64Array(n), ry = new Float64Array(n);
  const c = a.ancho * Math.cos(a.giro), s = a.ancho * Math.sin(a.giro);
  for (let i = 0; i < n; i++) {
    const [u, v] = PIEL[i];
    rx[i] = c * u - s * v; ry[i] = s * u + c * v;
    I0[i] = valor(r0, r0.sua, a.cx + rx[i], a.cy + ry[i]);
  }
  let w = new Float64Array(n).fill(1);
  const d = [b.cx - a.cx, b.cy - a.cy, 0, 0];
  for (let it = 0; it < 8; it++) {
    for (let i = 0; i < n; i++) {
      const x = a.cx + rx[i] + d[0] + d[2] * rx[i] - d[3] * ry[i], y = a.cy + ry[i] + d[1] + d[2] * ry[i] + d[3] * rx[i];
      const ix = (valor(r1, r1.sua, x + 1, y) - valor(r1, r1.sua, x - 1, y)) / 2, iy = (valor(r1, r1.sua, x, y + 1) - valor(r1, r1.sua, x, y - 1)) / 2;
      X.set([ix, iy, ix * rx[i] + iy * ry[i], -ix * ry[i] + iy * rx[i], 1, I0[i] - 128], 6 * i);
      e[i] = I0[i] - valor(r1, r1.sua, x, y);
    }
    const sol = resolver(minimos(X, e, w, 6), 6);
    if (!sol) return null;
    const res = e.map((v, i) => { let q = v; for (let j = 0; j < 6; j++) q -= sol[j] * X[6 * i + j]; return Math.abs(q); });
    const sd = 1.4826 * mitad(res) + 0.3;
    w = res.map((v) => 1 / (1 + (v / (2 * sd)) ** 2) ** 2);
    for (let j = 0; j < 4; j++) d[j] += sol[j];
    if (Math.abs(sol[0]) < 0.003 && Math.abs(sol[1]) < 0.003) break;
  }
  // Muy lejos de lo que dice la red: el registro se perdió.
  return Math.hypot(d[0] - (b.cx - a.cx), d[1] - (b.cy - a.cy)) < 0.12 * a.ancho ? [d[0], d[1]] : null;
}

/** Medidor que recuerda el cuadro anterior. `ojos`: { OD: { cx, cy, ancho, giro, x, y, r, abierto }, OI: ... }. */
export function crearMedidor() {
  let antes = null;
  const medir = (fuente, W, H, ojos) => {
    const v = Object.values(ojos), m = 1.2;
    const r = recorte(fuente, W, H, Math.min(...v.map((o) => o.cx - m * o.ancho)), Math.min(...v.map((o) => o.cy - m * o.ancho)), Math.max(...v.map((o) => o.cx + m * o.ancho)), Math.max(...v.map((o) => o.cy + m * o.ancho)));
    const sal = {};
    for (const [k, o] of Object.entries(ojos)) {
      let iris = r && o.abierto ? borde(r, o.x, o.y, o.r, o.giro) : null;
      if (iris && Math.hypot(iris[0] - o.x, iris[1] - o.y) > 0.35 * o.r) iris = null;
      sal[k] = { cx: o.cx, cy: o.cy, giro: o.giro, r: o.r, iris: iris ?? (o.abierto ? [o.x, o.y] : null), piel: r && antes?.r ? corrimiento(antes.r, r, antes.ojos[k], o) : null };
    }
    antes = { r, ojos };
    return sal;
  };
  medir.olvidar = () => { antes = null; };
  return medir;
}

function suavizar(v, h) {
  const k = Array.from({ length: 2 * h + 1 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 1)) / (2 * h + 2))), n = v.length;
  return v.map((_, i) => { let a = 0, s = 0; for (let j = -h; j <= h; j++) { a += k[j + h] * v[Math.min(n - 1, Math.max(0, i + j))]; s += k[j + h]; } return a / s; });
}

/** Con todo el video leído, cambia la posición horizontal (`rel.x`) por la afinada. */
export function afinar(muestras) {
  for (const o of ['OD', 'OI']) {
    const radios = muestras.filter((m) => m[o]).map((m) => m[o].r);
    if (!radios.length) continue;
    const R = mitad(radios), trozos = [];
    for (const m of muestras) {
      const f = m.fino?.[o];
      if (!f) { trozos.push([]); continue; }
      if (!f.piel || !trozos.length) trozos.push([]);
      trozos.at(-1).push(m);
    }
    for (const t of trozos) {
      if (t.length < 3) continue;
      const f = t.map((m) => m.fino[o]), dt = (t.at(-1).t - t[0].t) / (t.length - 1), h = Math.max(1, Math.round(LENTO_S / dt));
      const px = [0], py = [0];
      for (let i = 1; i < f.length; i++) { px.push(px[i - 1] + f[i].piel[0]); py.push(py[i - 1] + f[i].piel[1]); }
      const dx = suavizar(f.map((q, i) => q.cx - px[i]), h), dy = suavizar(f.map((q, i) => q.cy - py[i]), h), giro = suavizar(f.map((q) => q.giro), h);
      t.forEach((m, i) => {
        if (!m[o] || !f[i].iris) return;
        const x = f[i].iris[0] - px[i] - dx[i], y = f[i].iris[1] - py[i] - dy[i];
        m[o].rel.x = (x * Math.cos(giro[i]) + y * Math.sin(giro[i])) / R;
      });
    }
  }
  for (const m of muestras) delete m.fino;
}
