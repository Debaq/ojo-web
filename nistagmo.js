// Latidos de nistagmo y velocidad de fase lenta. Port de `nystagmus.rs` de SIEV (mismas constantes y resultados).
const VEL_MEDIA_VENTANA_S = 0.015, VEL_H_MAX = 15, UMBRAL_ABS = 20, K_SIGMA = 4.5;
const BASE_S = 0.15, BASE_N = 32, RUIDO_TAU_S = 0.5, RUIDO_MIN_N = 20;
const CAMBIO_BASE_S = 0.1, FAST_MAX_S = 0.4, CORTA_MAX_S = 0.06, HUECO_MAX_S = 0.1;
const SLOW_MIN_S = 0.1, SLOW_MIN_N = 4, MARGEN_S = 0.01, SLOW_DESPL_MIN = 0.2;
const PROMEDIO_SALTO_S = 0.03, PROMEDIO_SALTO_MIN = 3, RECTA_SALTO = 0.25, RECTA_SIGMAS = 2.5;
const SALTO_SIGMAS = 6, RAPIDA_VS_LENTA = 3, PREVIAS = 2 * VEL_H_MAX + 2;

const signo = (v) => (v < 0 ? -1 : 1);
const mitad = (v) => v.sort((a, b) => a - b)[v.length >> 1];

/** Recta x = ord + pend·(t − t0), con una pasada de rechazo de atípicos a 3 σ. */
function ajusteRobusto(tramo, t0) {
  const ajuste = (lim) => {
    const v = lim ? tramo.filter(([t, x]) => Math.abs(x - lim.ord - lim.pend * (t - t0)) <= 3 * lim.sd) : tramo;
    const n = v.length;
    if (n < SLOW_MIN_N) return null;
    let st = 0, sx = 0, stt = 0, stx = 0;
    for (const [ta, x] of v) { const t = ta - t0; st += t; sx += x; stt += t * t; stx += t * x; }
    const den = stt - (st * st) / n;
    if (den <= 0) return null;
    const pend = (stx - (st * sx) / n) / den, ord = (sx - pend * st) / n;
    let ss = 0;
    for (const [t, x] of v) ss += (x - ord - pend * (t - t0)) ** 2;
    const sd = Math.sqrt(ss / Math.max(n - 2, 1));
    return { pend, ord, sd, se: sd / Math.sqrt(den) };
  };
  const a = ajuste(null);
  return !a || a.sd <= 0 ? a : ajuste(a) ?? a;
}

/** Latidos de una señal [[t en s, grados], ...]. `minimo`: salto mínimo de la fase rápida, en grados. */
export function latidos(datos, minimo = 0.5) {
  const s = [], sal = [];
  let i0 = 0, centro = 0, dt = 0; // i0: primera muestra del tramo continuo
  let base = [], ruido = 0, nRuido = 0, lenta = 0, cand = null, pend = null;

  const h = () => Math.min(VEL_H_MAX, Math.max(1, Math.round(VEL_MEDIA_VENTANA_S / dt)));
  const nProm = () => Math.max(PROMEDIO_SALTO_MIN, Math.round(PROMEDIO_SALTO_S / dt));
  const sigmaV = () => 1.2533 * ruido;
  const sigmaX = () => { const k = h(); return sigmaV() * dt * Math.sqrt((k * (k + 1) * (2 * k + 1)) / 3); };
  const umbral = () => Math.max(UMBRAL_ABS, K_SIGMA * sigmaV()) * (nRuido < RUIDO_MIN_N ? 1.5 : 1);
  const velBase = () => {
    const k = Math.min(Math.max(3, Math.min(BASE_N, Math.round(BASE_S / dt))), base.length);
    return k ? mitad(base.slice(-k)) : 0;
  };
  const velocidad = (c, k) => {
    const n = 2 * k + 1;
    let st = 0, sx = 0, stt = 0, stx = 0;
    for (let i = c - k; i <= c + k; i++) { const t = s[i][0] - s[c][0], x = s[i][1]; st += t; sx += x; stt += t * t; stx += t * x; }
    const den = stt - (st * st) / n;
    return den <= 0 ? 0 : (stx - (st * sx) / n) / den;
  };
  const promedio = (a, b) => {
    let t = 0, x = 0;
    for (let i = a; i <= b; i++) { t += s[i][0]; x += s[i][1]; }
    return [t / (b - a + 1), x / (b - a + 1)];
  };
  const fijarBase = (v) => { base = Array(BASE_N).fill(v); };
  const reiniciarLenta = (i) => { lenta = i; i0 = Math.max(i0, i - PREVIAS); };
  const muestraLenta = (v, dv) => {
    base.push(v);
    if (base.length > BASE_N) base.shift();
    nRuido++;
    const a = Math.max(Math.min(0.2, Math.max(0.002, dt / RUIDO_TAU_S)), 1 / nRuido);
    const m = nRuido > 10 ? Math.min(Math.abs(dv), 2.5 * sigmaV()) : Math.abs(dv);
    ruido += a * (m - ruido);
  };

  function armar(a, b, fs, fe, salto, exigente) {
    const ta = s[a][0], tb = s[b][0];
    if (b - a + 1 < SLOW_MIN_N || tb - ta < SLOW_MIN_S) return null;
    const r = ajusteRobusto(s.slice(a, b + 1), ta);
    if (!r || r.pend * salto >= 0 || Math.abs(r.pend) <= 2 * r.se) return null;
    if (r.sd > Math.max(RECTA_SALTO * Math.abs(salto), RECTA_SIGMAS * sigmaX())) return null;
    const despl = Math.abs(r.pend * (tb - ta));
    if (despl < SLOW_DESPL_MIN * Math.abs(salto)) return null;
    const dur = Math.max(s[fe][0] - s[fs][0], dt);
    if (exigente && Math.abs(salto / dur) < RAPIDA_VS_LENTA * Math.abs(r.pend)) return null;
    // Fase lenta [t0, t1] desde x0 con velocidad `lenta`; la rápida va de t2 a t3 en sentido `dir`.
    return { t0: ta, t1: tb, x0: r.ord, lenta: r.pend, t2: s[fs][0], t3: s[fe][0], dir: signo(salto), amplitud: Math.max(Math.abs(salto), despl) };
  }

  function resolver(forzar) {
    if (!pend) return;
    const ultimo = s.length - 1, n = nProm(), { exigente } = pend;
    if (!forzar && ultimo < pend.fe + n) return;
    const fs = Math.max(pend.fs, i0 + 1), fe = Math.max(pend.fe, fs);
    pend = null;
    const [tA, antes] = promedio(Math.max(fs - n, i0), fs - 1);
    const fin = Math.min(fe + n, ultimo);
    const [tD, despues] = promedio(fe + 1, fin);
    const salto = despues - antes - velBase() * (s[fs][0] - tA + (tD - s[fe][0]));
    const ruidoSalto = sigmaX() * Math.sqrt(1 / n + 1 / (fin - fe));
    if (Math.abs(salto) < (exigente ? Math.max(minimo, SALTO_SIGMAS * ruidoSalto) : minimo)) return;
    const margen = Math.max(1, Math.round(MARGEN_S / dt));
    const a = lenta + margen, b = fs - 1 - margen;
    const l = b > a ? armar(a, b, fs, fe, salto, exigente) : null;
    if (l) sal.push(l);
    reiniciarLenta(fe + 1);
  }

  function clasificar(c, k) {
    const v = velocidad(c, k), dv = v - velBase(), alto = umbral(), bajo = alto / 2, sg = signo(dv), abs = Math.abs(dv);
    const abrir = () => { cand = { inicio: c, sg, confirmada: abs > alto }; };
    if (!cand) {
      if (abs > bajo && base.length) { resolver(true); abrir(); } else muestraLenta(v, dv);
      return;
    }
    if (sg === cand.sg && abs > bajo) {
      cand.confirmada ||= abs > alto;
      const dur = s[c][0] - s[cand.inicio][0];
      if (!cand.confirmada && dur > CAMBIO_BASE_S) { cand = null; fijarBase(v); }
      else if (dur > FAST_MAX_S) { cand = null; fijarBase(v); reiniciarLenta(c); }
      return;
    }
    const cd = cand;
    cand = null;
    if (cd.confirmada || s[c - 1][0] - s[cd.inicio][0] <= CORTA_MAX_S) {
      resolver(true);
      pend = { fs: cd.inicio, fe: c - 1, exigente: !cd.confirmada };
    }
    if (abs > bajo) { resolver(true); abrir(); } else muestraLenta(v, dv);
  }

  for (const [t, x] of datos) {
    if (!Number.isFinite(t) || !Number.isFinite(x)) continue;
    let nuevo = !s.length;
    if (!nuevo) {
      const d = t - s.at(-1)[0];
      if (d <= 0) continue;
      if (d > HUECO_MAX_S) { nuevo = true; cand = pend = null; } // un latido no cruza un hueco
      else dt = dt <= 0 ? d : dt + 0.05 * (d - dt);
    }
    if (nuevo) i0 = centro = lenta = s.length;
    s.push([t, x]);
    if (dt <= 0) continue;
    const k = h();
    resolver(false);
    while (centro + k < s.length) {
      const c = centro++;
      if (c < i0 + k) continue;
      clasificar(c, k);
      resolver(false);
    }
  }
  return sal;
}

const SEGUIDOS_S = 2; // más separados que esto son movimientos sueltos, no una racha

/**
 * Resumen de los latidos de un eje, o null si no hay nistagmo que nombrar.
 * Pide 70 % de latidos en el mismo sentido (criterio de SIEV) y al menos 3 seguidos;
 * las sacadas voluntarias sueltas quedan fuera.
 */
export function resumir(lat) {
  const n = lat.length, mas = lat.filter((l) => l.dir > 0).length;
  if (n < 3 || Math.max(mas, n - mas) < 0.7 * n) return null;
  const dir = mas * 2 >= n ? 1 : -1, rachas = [];
  for (const l of lat.filter((x) => x.dir === dir)) {
    const r = rachas.at(-1);
    if (r && l.t2 - r.at(-1).t2 <= SEGUIDOS_S) r.push(l); else rachas.push([l]);
  }
  const buenas = rachas.filter((r) => r.length >= 3), dom = buenas.flat();
  if (!dom.length) return null;
  // Intervalo típico entre fases rápidas: no baja si el nistagmo ocupa solo parte del video.
  const entre = buenas.flatMap((r) => r.slice(1).map((l, i) => l.t2 - r[i].t2));
  return { dir, lista: dom, latidos: dom.length, hz: 1 / mitad(entre), lenta: mitad(dom.map((l) => Math.abs(l.lenta))) };
}
