// Sensor de movimiento del celular: si se mueve, cuándo se sacude y si el ojo lleva su mismo ritmo.
// Cada lectura es [t en s, giro x, y, z en °/s, aceleración x, y, z en m/s² sin la gravedad].
const GUARDA_S = 120;
const DISTANCIA_MM = 300; // de la cara al celular
const GOLPE_GIRO = 20, GOLPE_ACEL = 2; // desde aquí es una sacudida
const MARGEN_S = 0.1; // se agrega a cada lado: el reloj del sensor y el del video no calzan justo
const PASO_S = 0.02, VENTANA_S = 2; // para comparar ritmos
const PARECIDO_MIN = 0.5, AZAR = 0.01; // coherencia mínima, y probabilidad aceptada de que salga por azar
const TROZOS_MIN = 5;
const GIRO_MIN = 1, DESVIO_MIN = 0.1; // °/s y grados de mirada: un celular más quieto que esto no mueve el ojo

const RAD = Math.PI / 180;
const largo = (l, i) => Math.hypot(l[i], l[i + 1], l[i + 2]);

/** Lee el sensor. `pedir()` va directo en el toque: el iPhone solo pregunta ahí. Sin permiso o sin sensor no hay lecturas. */
export function crearSensor() {
  let lecturas = [], andando = false;
  const llega = (e) => {
    const r = e.rotationRate, a = e.acceleration;
    if (r?.alpha == null) return;
    const t = e.timeStamp / 1000;
    lecturas.push([t, r.alpha, r.beta, r.gamma, a?.x ?? 0, a?.y ?? 0, a?.z ?? 0]);
    if (t - lecturas[0][0] > GUARDA_S) lecturas.shift();
  };
  return {
    async pedir() {
      try { return !window.DeviceMotionEvent?.requestPermission || (await DeviceMotionEvent.requestPermission()) === 'granted'; } catch { return false; }
    },
    partir() { if (!andando) { lecturas = []; andando = true; addEventListener('devicemotion', llega); } },
    parar() { andando = false; removeEventListener('devicemotion', llega); },
    /** Lecturas desde `t0` (s, reloj de la página), con el tiempo contado desde ahí. */
    desde: (t0) => lecturas.filter((l) => l[0] >= t0).map(([t, ...v]) => [t - t0, ...v]),
  };
}

/** Cuánto movió el celular la imagen de la cara, en mm, y su aceleración máxima; null sin lecturas. */
export function movimiento(lecturas) {
  if (lecturas.length < 10) return null;
  const suma = [0, 0, 0], min = [0, 0, 0], max = [0, 0, 0];
  for (let i = 1; i < lecturas.length; i++) for (let k = 0; k < 3; k++) {
    suma[k] += lecturas[i][k + 1] * (lecturas[i][0] - lecturas[i - 1][0]);
    min[k] = Math.min(min[k], suma[k]);
    max[k] = Math.max(max[k], suma[k]);
  }
  return { mm: Math.hypot(...max.map((v, k) => v - min[k])) * RAD * DISTANCIA_MM, acel: Math.max(...lecturas.map((l) => largo(l, 4))) };
}

/** Tramos [[desde, hasta], ...] en que el celular se sacudió. */
export function sacudidas(lecturas) {
  const sal = [];
  for (const l of lecturas) {
    if (largo(l, 1) < GOLPE_GIRO && largo(l, 4) < GOLPE_ACEL) continue;
    const u = sal.at(-1), a = Math.max(0, l[0] - MARGEN_S), b = l[0] + MARGEN_S;
    if (u && a <= u[1]) u[1] = b; else sal.push([a, b]);
  }
  return sal;
}
export const toca = (tramos, a, b = a) => tramos.some(([x, y]) => a <= y && b >= x);

// Valor de la columna `k` cada PASO_S, o null donde falta.
function parejo(datos, k, t0, n) {
  const sal = [];
  let i = 0;
  for (let j = 0; j < n; j++) {
    const t = t0 + j * PASO_S;
    while (i < datos.length - 1 && datos[i + 1][0] < t) i++;
    const a = datos[i], b = datos[i + 1];
    sal.push(a && b && a[0] <= t && b[0] - a[0] < 0.15 ? a[k] + ((b[k] - a[k]) * (t - a[0])) / (b[0] - a[0]) : null);
  }
  return sal;
}

// Componente de frecuencia `hz` de un trozo sin su tendencia, como [real, imaginario]; su largo es la amplitud.
function componente(v, hz) {
  const n = v.length, m = (n - 1) / 2, media = v.reduce((s, x) => s + x, 0) / n;
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) { a += (i - m) * (v[i] - media); b += (i - m) ** 2; }
  let re = 0, im = 0, peso = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)), x = w * (v[i] - media - (a / b) * (i - m)), f = 2 * Math.PI * hz * i * PASO_S;
    re += x * Math.cos(f);
    im -= x * Math.sin(f);
    peso += w;
  }
  return [(2 * re) / peso, (2 * im) / peso];
}

/**
 * ¿El ojo se mueve al ritmo del celular? `pos`: [[t, grados], ...]; `hz`: la frecuencia del nistagmo hallado.
 * Compara ambos en esa frecuencia, por trozos: con el mismo origen, el desfase entre los dos no cambia de un trozo a otro.
 */
export function mismoRitmo(pos, lecturas, hz) {
  if (pos.length < 2 || lecturas.length < 2) return false;
  const t0 = pos[0][0], n = Math.floor((pos.at(-1)[0] - t0) / PASO_S) + 1, ancho = Math.round(VENTANA_S / PASO_S);
  const ojo = parejo(pos, 1, t0, n), cel = [1, 2, 3, 4, 5, 6].map((k) => parejo(lecturas, k, t0, n)), trozos = [];
  for (let i = 0; i + ancho <= n; i += ancho >> 1) {
    const v = [ojo, ...cel].map((s) => s.slice(i, i + ancho));
    if (v.every((s) => !s.includes(null))) trozos.push(v.map((s) => componente(s, hz)));
  }
  if (trozos.length < TROZOS_MIN) return false;
  // Lo que dos señales sin relación pasan solo una de cada cien veces, mirando los seis ejes.
  const limite = Math.max(PARECIDO_MIN, 1 - (AZAR / cel.length) ** (1 / (trozos.length - 1)));
  return cel.some((_, k) => {
    let re = 0, im = 0, a = 0, b = 0;
    for (const z of trozos) {
      const [p, q] = z[0], [r, s] = z[k + 1];
      re += p * r + q * s;
      im += q * r - p * s;
      a += p * p + q * q;
      b += r * r + s * s;
    }
    const fuerza = Math.sqrt(b / trozos.length), mueve = k < 3 ? fuerza >= GIRO_MIN : (1000 * fuerza) / (2 * Math.PI * hz) ** 2 / DISTANCIA_MM / RAD >= DESVIO_MIN;
    return mueve && (re * re + im * im) / (a * b) >= limite;
  });
}
