// Calibración por paciente: mira los puntos de una hoja impresa y se ajustan los grados de cada ojo.
const RAD = Math.PI / 180;
const DISTANCIA_MM = 500; // a esta distancia la hoja da los ángulos de la tabla
const DURA_S = 3.5, MIDE_S = 1.5; // cada punto; se mide el final, cuando la mirada ya llegó
const MEDIO_ENTRE_OJOS_MM = 31;
const CUELLO_MM = 100; // de los ojos al eje en que gira la cabeza
const GIRO_MAX = 3; // grados que puede girar la cabeza entre los puntos opuestos
export const ERROR_MAX = 2; // error medio tolerado, en grados
export const SIN_CALIBRAR = 11.7 / 2 / 10.5; // radio del iris sobre su distancia al centro de giro del ojo

/** h + = derecha del paciente (y de la hoja), v + = arriba. Con 1 a 5 se ajusta; con 6 a 9 se mide el error. */
export const PUNTOS = [[0, 0], [15, 0], [-15, 0], [0, 10], [0, -10], [10, 5], [-10, -5], [-10, 5], [10, -5]]
  .map(([h, v], i) => ({ n: i + 1, h, v, ajusta: i < 5, x: DISTANCIA_MM * Math.tan(h * RAD), y: DISTANCIA_MM * Math.tan(v * RAD) }));

/** `distancia` de los ojos a la hoja, en mm; `escala`: 1 si la hoja se imprimió a tamaño real. */
export const partesCalibracion = ({ distancia = DISTANCIA_MM, escala = 1 } = {}) => PUNTOS.map((p) => {
  const x = p.x * escala, y = p.y * escala;
  return { nombre: String(p.n), dura: DURA_S, voz: `Mire el ${p.n}`, dibujo: 'cuenta', texto: p.n, punto: { ...p, x, y, distancia }, blanco: { h: Math.atan(x / distancia) / RAD, v: Math.atan(y / distancia) / RAD } };
});

const mediana = (v) => { const u = [...v].sort((a, b) => a - b), m = u.length >> 1; return u.length % 2 ? u[m] : (u[m - 1] + u[m]) / 2; };
const grados = (s) => Math.asin(Math.max(-1, Math.min(1, s))) / RAD;

// Componentes de la dirección en que mira el ojo `o` al ver el punto: lo que se ve moverse el iris desde el frente.
function direccion({ x, y, distancia }, o) {
  const d = x - (o === 'OD' ? MEDIO_ENTRE_OJOS_MM : -MEDIO_ENTRE_OJOS_MM), n = Math.hypot(d, y, distancia);
  return { h: d / n, v: y / n };
}

/** Mínimos cuadrados de y = a + b·h + c·v. Devuelve [b, c] o null. */
function plano(datos) {
  const M = [0, 1, 2].map(() => [0, 0, 0, 0]);
  for (const [h, v, y] of datos) { const f = [1, h, v]; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += f[i] * f[j]; M[i][3] += f[i] * y; } }
  for (let i = 0; i < 3; i++) {
    let m = i;
    for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[m][i])) m = k;
    [M[i], M[m]] = [M[m], M[i]];
    if (Math.abs(M[i][i]) < 1e-9) return null;
    for (let k = 0; k < 3; k++) if (k !== i) { const q = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= q * M[i][j]; }
  }
  return [M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

/** Grados desde el centro para un corrimiento del iris, en radios de iris. `M`: ajuste del ojo, o nada si no está calibrado. */
export function aGrados(h, v, M) {
  return M ? { h: grados(M[0][0] * h + M[0][1] * v), v: grados(M[1][0] * h + M[1][1] * v) } : { h: grados(SIN_CALIBRAR * h), v: grados(SIN_CALIBRAR * v) };
}

/**
 * `ojos`: { OD: [[t, h, v]...], OI } con el corrimiento en radios de iris; `cabeza`: [[t, x, y]...] en mm, o vacío.
 * Devuelve { ok, motivo, ojos: { OD: M, OI: M }, error, maximo, antes, filas, centro }.
 */
export function calibrar(ojos, cabeza, partes) {
  const en = (v, p) => v.filter(([t]) => t >= p.t1 - MIDE_S && t <= p.t1);
  const centroDe = (v, minimo) => (v.length >= minimo ? [mediana(v.map((x) => x[1])), mediana(v.map((x) => x[2]))] : null);
  const no = (motivo, mas = {}) => ({ ok: false, motivo, ...mas });
  const sal = { ok: true, ojos: {}, centro: {}, filas: partes.filter((p) => !p.punto.ajusta).map((p) => ({ n: p.punto.n, blanco: p.blanco })) };
  const errores = [], antes = [];
  // La cabeza que acompaña a los ojos les quita giro: el ajuste saldría corto y el error no lo delataría.
  const c = partes.map((p) => centroDe(en(cabeza, p), 5));
  for (const [a, b, i] of [[1, 2, 0], [3, 4, 1]]) {
    if (c[a] && c[b] && Math.atan(Math.abs(c[a][i] - c[b][i]) / CUELLO_MM) / RAD > GIRO_MAX) return no('La cabeza se movió junto con los ojos. Apoya la cabeza o el mentón, deja fijo el celular y repite.');
  }
  for (const o of ['OD', 'OI']) {
    const fps = ojos[o].length / (partes.at(-1).t1 || 1);
    const visto = partes.map((p) => centroDe(en(ojos[o], p), Math.max(5, 0.15 * MIDE_S * fps)));
    const falta = partes.find((_, i) => !visto[i]);
    if (falta) return no(`No se vio bien el ojo ${o === 'OD' ? 'derecho' : 'izquierdo'} al mirar el ${falta.nombre}. Busca más luz o baja un poco el celular, y repite.`);
    const ajuste = partes.map((p, i) => [p, visto[i], direccion(p.punto, o)]).filter(([p]) => p.punto.ajusta);
    const M = ['h', 'v'].map((e) => plano(ajuste.map(([, n, d]) => [...n, d[e]])));
    const k = M.map((f, i) => f && f[i] / SIN_CALIBRAR);
    if (k.some((x) => !(x > 0.5 && x < 2))) return no('Los ojos no siguieron los puntos de la hoja. Revisa que la hoja esté derecha y a la distancia indicada, y repite.');
    sal.ojos[o] = M;
    sal.centro[o] = visto[0];
    const frente = direccion(partes[0].punto, o);
    partes.filter((p) => !p.punto.ajusta).forEach((p, j) => {
      const n = visto[partes.indexOf(p)], d = direccion(p.punto, o), real = { h: grados(d.h) - grados(frente.h), v: grados(d.v) - grados(frente.v) };
      const dh = n[0] - visto[0][0], dv = n[1] - visto[0][1], con = aGrados(dh, dv, M), sin = aGrados(dh, dv);
      errores.push(Math.abs(con.h - real.h), Math.abs(con.v - real.v));
      antes.push(Math.abs(sin.h - real.h), Math.abs(sin.v - real.v));
      sal.filas[j][o] = con;
    });
  }
  const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  Object.assign(sal, { error: media(errores), maximo: Math.max(...errores), antes: media(antes) });
  if (sal.error > ERROR_MAX) return no(`El error fue de ${sal.error.toFixed(1).replace('.', ',')}° y el máximo aceptado es ${ERROR_MAX}°. Repite, mirando cada punto hasta que se nombre el siguiente.`, { filas: sal.filas });
  return sal;
}
