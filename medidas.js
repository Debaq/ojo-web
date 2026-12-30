// Lo que se calcula a partir de los latidos: conteo, fase lenta en el tiempo, latido promedio y calórica.
const JUNTOS_S = 0.12; // el mismo latido visto en los dos ojos
export const VENTANA_S = 10; // conteo reciente y culminación
const MIN_LATIDOS = 3; // para dar por medida una ventana
const MISMO_LADO = 0.7; // parte de los latidos que debe ir al mismo lado
const SUAVE_S = 4; // desviación del suavizado de la fase lenta
const VISIBLE_MIN = 0.5; // sin esto, una fase lenta de 0 es falta de registro y no arreflexia

const mitad = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;

/** Une los latidos de los ojos en una sola lista: [{ t, dir, lenta }], con `lenta` en °/s sin signo. */
export function unir(listas) {
  const sal = [];
  for (const { l, k } of listas.flatMap((v, k) => v.map((l) => ({ l, k }))).sort((a, b) => a.l.t2 - b.l.t2)) {
    const u = sal.at(-1), v = Math.abs(l.lenta);
    if (u && u.k !== k && l.dir === u.dir && l.t2 - u.t < JUNTOS_S) { u.lenta = (u.lenta + v) / 2; u.k = k; } else sal.push({ t: l.t2, dir: l.dir, lenta: v, k });
  }
  return sal;
}

/** Estado del contador al tiempo `t`: total desde `desde` y lo de los últimos 10 s. */
export function contar(lista, t, desde) {
  const van = lista.filter((l) => l.t >= desde && l.t <= t), cerca = van.filter((l) => l.t > t - VENTANA_S);
  const entre = cerca.slice(1).map((l, i) => l.t - cerca[i].t);
  return { total: van.length, ultimo: van.at(-1) ?? null, hz: entre.length >= 2 ? 1 / mitad(entre) : null, lenta: cerca.length >= MIN_LATIDOS ? mitad(cerca.map((l) => l.lenta)) : null };
}

/** Puntos [t, °/s] de unos latidos, con el signo de la fase rápida (+ = derecha o arriba). */
export const puntos = (lat) => lat.map((l) => [l.t1, l.dir * Math.abs(l.lenta)]);

/** Media móvil de los puntos cada 0,5 s; null donde no hay latidos cerca. */
export function suavizar(pts, desde, hasta) {
  const sal = [];
  for (let t = desde; t <= hasta; t += 0.5) {
    let p = 0, s = 0;
    for (const [x, v] of pts) { const d = (x - t) / SUAVE_S; if (Math.abs(d) < 3) { const w = Math.exp(-d * d / 2); p += w; s += w * v; } }
    sal.push([t, p >= 1 ? s / p : null]);
  }
  return sal;
}

/** Culminación: los 10 s con mayor fase lenta en la dirección que domina. { valor con signo, desde, hasta } o null. */
export function culminar(pts, desde, hasta) {
  const dir = pts.filter((p) => p[1] > 0).length * 2 >= pts.length ? 1 : -1;
  let r = null;
  for (let a = desde; a === desde || a + VENTANA_S <= hasta; a += 0.5) {
    const todos = pts.filter(([t]) => t >= a && t < a + VENTANA_S), en = todos.filter((p) => p[1] * dir > 0).map((p) => Math.abs(p[1]));
    if (en.length < MIN_LATIDOS || en.length < MISMO_LADO * todos.length) continue;
    const m = mitad(en); // la media la arrastra un latido mal medido
    if (!r || m > Math.abs(r.valor)) r = { valor: dir * m, desde: a, hasta: Math.min(hasta, a + VENTANA_S) };
  }
  return r;
}

/** Latidos superpuestos: posición [[t, grados]...] alineada al inicio de la fase rápida. */
export function promediar(pos, lat, hz) {
  if (lat.length < MIN_LATIDOS || pos.length < 2) return null;
  const antes = Math.min(1, Math.max(0.2, 0.85 / hz)), despues = Math.min(0.4, 0.35 / hz), paso = 1 / 100;
  const n = Math.round((antes + despues) / paso) + 1, eje = Array.from({ length: n }, (_, i) => -antes + i * paso);
  const en = (t) => {
    let a = 0, b = pos.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (pos[m][0] < t) a = m + 1; else b = m; }
    if (!a || pos[a][0] < t || pos[a][0] - pos[a - 1][0] > 0.1) return null;
    const [t0, x0] = pos[a - 1], [t1, x1] = pos[a];
    return x0 + ((x1 - x0) * (t - t0)) / (t1 - t0);
  };
  const curvas = [];
  for (const l of lat) {
    // Cada curva es un solo latido: su fase lenta, la rápida y el comienzo de la siguiente.
    const c = eje.map((t) => (l.t2 + t < l.t0 - 0.03 || l.t2 + t > l.t3 + 0.12 ? null : en(l.t2 + t))), cero = en(l.t2);
    if (cero !== null) curvas.push(c.map((v) => (v === null ? null : v - cero)));
  }
  if (curvas.length < MIN_LATIDOS) return null;
  const medio = eje.map((_, i) => { const v = curvas.map((c) => c[i]).filter((x) => x !== null); return v.length >= curvas.length / 3 ? mitad(v) : null; });
  return { eje, curvas, medio };
}

// ---- Calórica ----
export const CASILLAS = [
  { id: 'd44', nombre: 'Oído derecho, 44 °C', corto: 'Der. 44', oido: 'OD', dir: 1 },
  { id: 'd30', nombre: 'Oído derecho, 30 °C', corto: 'Der. 30', oido: 'OD', dir: -1 },
  { id: 'i30', nombre: 'Oído izquierdo, 30 °C', corto: 'Izq. 30', oido: 'OI', dir: 1 },
  { id: 'i44', nombre: 'Oído izquierdo, 44 °C', corto: 'Izq. 44', oido: 'OI', dir: -1 },
]; // `dir`: hacia dónde debe latir (+ = derecha); la caliente late hacia el oído irrigado
export const PARESIA_MAX = 25, PREPONDERANCIA_MAX = 30; // %, los mismos de SIEV

/** Respuesta de una irrigación, por ojo: { OD: { visto, pts, cima }, OI: ... }. `latidosDe(ojo)` da los horizontales. */
export function irrigacion(muestras, latidosDe) {
  const ini = muestras[0].t, fin = muestras.at(-1).t;
  return Object.fromEntries(['OD', 'OI'].map((o) => {
    const pts = puntos(latidosDe(o));
    return [o, { visto: muestras.filter((m) => m[o]).length / muestras.length, pts, cima: culminar(pts, ini, fin) }];
  }));
}

/** Las cuatro irrigaciones ({ d44: irrigacion(...), ... }). Un mismo ojo para todas: la escala de cada uno es distinta. */
export function jongkees(datos) {
  const hechas = CASILLAS.filter((c) => datos[c.id]);
  const nota = (o) => hechas.reduce((a, c) => a + (datos[c.id][o].visto >= VISIBLE_MIN ? 1000 : 0) + datos[c.id][o].visto, 0);
  const ojo = nota('OI') > nota('OD') ? 'OI' : 'OD';
  const valor = {}, alReves = {};
  for (const c of hechas) {
    const r = datos[c.id][ojo];
    if (r.visto < VISIBLE_MIN) continue;
    const v = (r.cima?.valor ?? 0) * c.dir;
    valor[c.id] = Math.max(0, v);
    alReves[c.id] = v < -1;
  }
  const { d44, d30, i44, i30 } = valor, total = d44 + d30 + i44 + i30;
  const listo = total > 0; // NaN si falta alguna
  return {
    ojo, valor, alReves,
    paresia: listo ? (100 * (i44 + i30 - d44 - d30)) / total : null, // + = responde menos el derecho
    preponderancia: listo ? (100 * (d44 + i30 - i44 - d30)) / total : null, // + = hacia la derecha
  };
}
