// Semáforo antes de grabar: luz, tamaño, nitidez, quietud y cuadros por segundo, medidos en la imagen de la cámara.
import { nuevoLienzo } from './red.js';
import { movimiento } from './celular.js';

const IRIS_MM = 11.7; // ancho del iris
const MIRA_S = 2; // lo que se recuerda para saber si la cabeza está quieta
const VECES = 5; // la nota sale de la mediana de estas lecturas: un parpadeo no la cambia
const LADO = 3; // medio ancho del recorte de cada ojo, en radios de iris
const RAYOS = [-24, -16, -8, 0, 8, 16, 24].map((a) => (a * Math.PI) / 180);
const DESDE = 0.55, PASO = 0.05, N = 20; // perfil que cruza el borde del iris, en radios
const FINOS = Array.from({ length: 15 }, (_, i) => ((4 * i - 28) * Math.PI) / 180); // líneas para medir la nitidez
const CLARO_MIN = 12, LINEAS_MIN = 4; // una línea sirve si lo blanco es más claro que el iris; con menos líneas no se mide
const MEDIO = { OD: 'derecho', OI: 'izquierdo' };

/** Límites: [bajo esto es rojo, bajo esto es amarillo]; en `ancho` y `mueve`, al revés. */
export const LIMITES = { iris: [20, 30], claro: [45, 80], contraste: [12, 25], ancho: [0.55, 0.35], mueve: [15, 6], acel: [2, 0.7], fps: [20, 45] };

const crudo = { g: null };
/** Cómo se ve un ojo {x, y, r}: claridad (0 a 255), contraste entre el iris y lo blanco, y ancho del borde en radios (NaN si no se ve el borde). */
export function medirOjo(fuente, { x, y, r }) {
  const lado = Math.ceil(2 * LADO * r), x0 = Math.round(x - lado / 2), y0 = Math.round(y - lado / 2);
  if (!crudo.g || crudo.g.canvas.width < lado) crudo.g = nuevoLienzo(lado, lado).getContext('2d', { willReadFrequently: true });
  const { g } = crudo;
  g.fillStyle = '#000';
  g.fillRect(0, 0, lado, lado);
  g.drawImage(fuente, x0, y0, lado, lado, 0, 0, lado, lado);
  const d = g.getImageData(0, 0, lado, lado).data, luz = new Float32Array(lado * lado);
  for (let i = 0, j = 0; i < luz.length; i++, j += 4) luz[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  const en = (u, v) => {
    const a = Math.min(Math.max(u, 0), lado - 1.001), b = Math.min(Math.max(v, 0), lado - 1.001), i = Math.floor(a), j = Math.floor(b), p = j * lado + i, f = a - i, h = b - j;
    return (1 - h) * (luz[p] + f * (luz[p + 1] - luz[p])) + h * (luz[p + lado] + f * (luz[p + lado + 1] - luz[p + lado]));
  };
  const cruzar = (lado2, a) => Array.from({ length: N }, (_, k) => en(x - x0 - 0.5 + lado2 * Math.cos(a) * (DESDE + k * PASO) * r, y - y0 - 0.5 + Math.sin(a) * (DESDE + k * PASO) * r));
  const media = (p, a, b) => p.slice(a, b).reduce((s, v) => s + v, 0) / (b - a), subida = (p) => media(p, N - 4, N) - media(p, 0, 4);
  // Cada línea por separado: al promediarlas, un círculo apenas corrido parece una imagen borrosa.
  const anchos = [];
  let contraste = 0;
  for (const lado2 of [1, -1]) {
    const lineas = RAYOS.map((a) => cruzar(lado2, a));
    contraste = Math.max(contraste, subida(lineas[0].map((_, k) => lineas.reduce((s, p) => s + p[k], 0) / lineas.length)));
    for (const a of FINOS) {
      const p = cruzar(lado2, a), sube = subida(p);
      if (sube < CLARO_MIN) continue;
      let salto = 0;
      for (let k = 2; k < N; k++) salto = Math.max(salto, (p[k] - p[k - 2]) / (2 * PASO));
      anchos.push(Math.min(1, sube / salto));
    }
  }
  anchos.sort((a, b) => a - b);
  return { claro: Float32Array.from(luz).sort()[Math.floor(0.75 * luz.length)], contraste, ancho: anchos.length < LINEAS_MIN ? NaN : anchos[anchos.length >> 2] };
}

const nota = (v, [rojo, amarillo], menos = false) => ((menos ? v > rojo : v < rojo) ? 'mal' : (menos ? v > amarillo : v < amarillo) ? 'regular' : 'bien');
const peorDe = (a, b) => (['mal', 'regular', 'bien'].find((x) => x === a || x === b));

/** Devuelve `mirar(fuente, cara, t, fps, sensor)`: { ok, items: [{ id, nombre, estado, dato }], aviso, estado }. */
export function crearVigia() {
  let lugares = [], leidas = [];
  return function mirar(fuente, cara, t, fps = 0, sensor = null) {
    const items = [], poner = (id, nombre, estado, dato, arreglo) => items.push({ id, nombre, estado, dato, arreglo });
    const ok = Boolean(cara?.OD && cara.OI);
    poner('ojos', 'Ojos', ok ? 'bien' : 'mal', '', cara ? 'Un ojo no se ve. Mira a la cámara con los ojos bien abiertos.' : 'No se ve la cara. Ponla frente a la cámara, con luz.');
    if (!ok) lugares = leidas = [];
    else {
      leidas = [...leidas, { OD: medirOjo(fuente, cara.OD), OI: medirOjo(fuente, cara.OI) }].slice(-VECES);
      const tipica = (o, k) => { const v = leidas.map((l) => l[o][k]).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b); return v[v.length >> 1] ?? NaN; };
      const m = Object.fromEntries(['OD', 'OI'].map((o) => [o, { claro: tipica(o, 'claro'), contraste: tipica(o, 'contraste'), ancho: tipica(o, 'ancho') }])), peor = (k) => (m.OD[k] < m.OI[k] ? 'OD' : 'OI');
      const oscuro = peor('claro'), palido = peor('contraste');
      const a = nota(m[oscuro].claro, LIMITES.claro), b = nota(m[palido].contraste, LIMITES.contraste), luz = peorDe(a, b), cual = a === luz ? oscuro : palido, ve = (k) => (['OD', 'OI'].every((o) => o === cual || nota(m[o][k], LIMITES[k]) === 'bien') ? `El ojo ${MEDIO[cual]} se ve` : 'Los ojos se ven');
      poner('luz', 'Luz', luz, '', a === luz ? `${ve('claro')} con poca luz. Ponla frente a la cara, no atrás ni de un lado.` : `No se distingue bien el iris del ojo ${MEDIO[cual]}. Abre bien los ojos y mira a la cámara; si sigue igual, pon más luz de frente.`);
      const px = 2 * Math.min(cara.OD.r, cara.OI.r);
      poner('cerca', 'Tamaño', nota(px, LIMITES.iris), `${Math.round(px)} px`, 'Los ojos se ven chicos. Acerca el celular, sin que la cara salga del cuadro.');
      // El enfoque es de toda la imagen: basta el ojo que mejor se ve.
      const bordes = [m.OD.ancho, m.OI.ancho].filter((v) => !Number.isNaN(v)), borde = Math.min(...bordes);
      poner('nitidez', 'Nitidez', bordes.length ? nota(borde, LIMITES.ancho, true) : 'regular', bordes.length ? `borde ${Math.round(100 * borde)} %` : '', !bordes.length ? 'No se ve el borde del iris. Abre bien los ojos y mira a la cámara.' : 'La imagen está borrosa. Limpia el lente, aleja un poco el celular o espera a que enfoque.');
      // El centro de las comisuras, no el iris: así mover los ojos no cuenta.
      const r = (cara.OD.r + cara.OI.r) / 2, en = (k) => ((cara.OD[k] - cara.OD.rel[k] * cara.OD.r + cara.OI[k] - cara.OI.rel[k] * cara.OI.r) / 2) * (IRIS_MM / 2 / r);
      lugares = [...lugares.filter((l) => t - l[0] <= MIRA_S && l[0] < t), [t, en('x'), en('y')]];
      const rango = (k) => Math.max(...lugares.map((l) => l[k])) - Math.min(...lugares.map((l) => l[k]));
      // La imagen dice cuánto se mueve; el sensor, si fue el celular.
      const mm = Math.hypot(rango(1), rango(2)), cel = sensor && movimiento(sensor.desde(t - MIRA_S));
      const golpe = cel ? nota(cel.acel, LIMITES.acel, true) : 'bien', quieto = peorDe(nota(mm, LIMITES.mueve, true), golpe);
      const quien = quieto === 'bien' || !cel ? '' : golpe !== 'bien' || cel.mm > mm / 2 ? 'celular' : 'cabeza';
      poner('quieto', 'Quieto', quieto, quien, { celular: 'El celular se mueve. Apóyalo en algo firme.', cabeza: 'La cabeza se mueve. Apóyala y mira fijo.' }[quien] ?? 'Algo se mueve. Apoya el celular y la cabeza.');
      items.medidas = { ...m, px };
    }
    if (fps) poner('cuadros', 'Cuadros', nota(fps, LIMITES.fps), `${Math.round(fps)}/s`, fps < LIMITES.fps[0] ? 'La cámara va muy lenta. Busca más luz y cierra otras apps.' : 'Con pocos cuadros por segundo se ven nistagmos de hasta unos 3 Hz. Más luz puede subirlos.');
    const estado = ['mal', 'regular', 'bien'].find((x) => items.some((i) => i.estado === x));
    return { ok, items, estado, aviso: items.find((i) => i.estado === estado && estado !== 'bien')?.arreglo ?? 'Todo listo para grabar.' };
  };
}
