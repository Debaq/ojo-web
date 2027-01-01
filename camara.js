// "Mi cámara": con una grabación de alguien mirando un punto, qué nistagmos alcanza a medir este celular.
import { latidos, resumir } from './nistagmo.js';

export const LENTAS = [3, 5, 10, 20]; // °/s
export const FRECUENCIAS = [1, 2, 3, 4, 5]; // Hz
const RAPIDA_S = 0.05; // lo que dura la fase rápida
const FASES = [0, 0.33, 0.67]; // el mismo nistagmo, empezado en distintos momentos
const TOLERA = 0.3; // error aceptado en la frecuencia y en la fase lenta
const MIN_VISTO = 0.7; // parte del tiempo en que deben verse los ojos

const QUIETO = 4; // grados: más que esto entre los extremos es que no miraba fijo el punto

const mediana = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** Posición de un nistagmo hacia la derecha al tiempo t, en grados. */
function diente(t, lenta, hz, fase) {
  const T = 1 / hz, alto = lenta * (T - RAPIDA_S), u = (((t / T + fase) % 1) + 1) % 1 * T;
  return u < T - RAPIDA_S ? -lenta * u : -alto + (alto * (u - T + RAPIDA_S)) / RAPIDA_S;
}

/** Temblor entre un cuadro y el siguiente, en grados: lo que no es movimiento del ojo. */
function temblor(pos) {
  const d = [], paso = mediana(pos.slice(1).map((p, i) => p[0] - pos[i][0]));
  for (let i = 1; i < pos.length - 1; i++) if (pos[i + 1][0] - pos[i - 1][0] < 2.5 * paso) d.push(Math.abs(pos[i - 1][1] - 2 * pos[i][1] + pos[i + 1][1]));
  return d.length ? (1.4826 * mediana(d)) / Math.sqrt(6) : null;
}

const medir = (ojos, suma) => {
  const v = ojos.map((pos) => resumir(latidos(pos.map(([t, x]) => [t, x + suma(t)])))).filter(Boolean);
  return v.length && v.every((r) => r.dir === v[0].dir) ? { dir: v[0].dir, hz: v.reduce((s, r) => s + r.hz, 0) / v.length, lenta: v.reduce((s, r) => s + r.lenta, 0) / v.length } : null;
};

/**
 * `tiempos`: los de todos los cuadros; `ojos`: [[[t, grados]...], ...] horizontal de cada ojo; `iris`: su ancho en px.
 * Devuelve { ok, motivo } o { ok, fps, iris, ruido, visto, tabla: [[bool por frecuencia] por fase lenta], desde, hasta }.
 */
export function probarCamara(tiempos, ojos, iris) {
  const dura = tiempos.at(-1) - tiempos[0], fps = (tiempos.length - 1) / dura, visto = Math.min(...ojos.map((p) => p.length)) / tiempos.length;
  if (!(visto >= MIN_VISTO)) return { ok: false, motivo: 'Los ojos se vieron menos de lo necesario. Busca más luz, acerca el celular y repite.' };
  if (medir(ojos, () => 0)) return { ok: false, motivo: 'En la grabación aparece un nistagmo o un movimiento que se repite. Esta prueba se hace con alguien que no lo tenga, mirando fijo el punto.' };
  const vaiven = (p) => { const v = p.map((x) => x[1]).sort((a, b) => a - b); return v[Math.floor(0.95 * v.length)] - v[Math.floor(0.05 * v.length)]; };
  if (Math.min(...ojos.map(vaiven)) > QUIETO) return { ok: false, motivo: 'Los ojos no se quedaron quietos. Mira fijo el punto, con la cabeza apoyada, y repite.' };
  const tabla = LENTAS.map((lenta) => FRECUENCIAS.map((hz) => FASES.every((fase) => {
    const r = medir(ojos, (t) => diente(t, lenta, hz, fase));
    return Boolean(r && r.dir > 0 && Math.abs(r.hz / hz - 1) < TOLERA && Math.abs(r.lenta / lenta - 1) < TOLERA);
  })));
  // Lo que se anuncia: desde qué fase lenta se miden al menos dos de las tres primeras frecuencias, y la frecuencia mayor medida de ahí en adelante.
  const f = tabla.findIndex((x, i) => tabla.slice(i).every((y) => y.slice(0, 3).filter(Boolean).length >= 2));
  const llega = (x) => FRECUENCIAS[x.lastIndexOf(true)] ?? 0;
  return { ok: true, fps, iris, visto, ruido: mediana(ojos.map(temblor)), tabla, desde: f < 0 ? null : LENTAS[f], hasta: f < 0 ? null : Math.max(...tabla.slice(f).map(llega)) };
}
