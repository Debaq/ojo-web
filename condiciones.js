// Semáforo antes de grabar: luz, tamaño, nitidez, quietud y cuadros por segundo, medidos en la imagen de la cámara.
import { nuevoLienzo } from './red.js';

const IRIS_MM = 11.7; // ancho del iris
const MIRA_S = 2; // lo que se recuerda para saber si la cabeza está quieta
const VECES = 5; // la nota sale de la mediana de estas lecturas: un parpadeo no la cambia
const LADO = 3; // medio ancho del recorte de cada ojo, en radios de iris
const RAYOS = [-24, -16, -8, 0, 8, 16, 24].map((a) => (a * Math.PI) / 180);
const DESDE = 0.55, PASO = 0.05, N = 20; // perfil que cruza el borde del iris, en radios
const MEDIO = { OD: 'derecho', OI: 'izquierdo' };

/** Límites: [bajo esto es rojo, bajo esto es amarillo]; en `ancho` y `mueve`, al revés. */
export const LIMITES = { iris: [20, 30], claro: [45, 80], contraste: [12, 25], ancho: [0.65, 0.4], mueve: [15, 6], fps: [20, 45] };

const crudo = { g: null };
/** Cómo se ve un ojo {x, y, r}: claridad (0 a 255), contraste entre el iris y lo blanco, y ancho del borde en radios. */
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
  let mejor = { contraste: 0, ancho: 1 };
  for (const lado2 of [1, -1]) {
    const perfil = Array.from({ length: N }, (_, k) => RAYOS.reduce((s, a) => s + en(x - x0 - 0.5 + lado2 * Math.cos(a) * (DESDE + k * PASO) * r, y - y0 - 0.5 + Math.sin(a) * (DESDE + k * PASO) * r), 0) / RAYOS.length);
    const media = (a, b) => perfil.slice(a, b).reduce((s, v) => s + v, 0) / (b - a), contraste = media(N - 4, N) - media(0, 4);
    let salto = 0;
    for (let k = 2; k < N; k++) salto = Math.max(salto, (perfil[k] - perfil[k - 2]) / (2 * PASO));
    if (contraste > mejor.contraste) mejor = { contraste, ancho: salto > 0 ? Math.min(1, contraste / salto) : 1 };
  }
  return { claro: Float32Array.from(luz).sort()[Math.floor(0.75 * luz.length)], ...mejor };
}

const nota = (v, [rojo, amarillo], menos = false) => ((menos ? v > rojo : v < rojo) ? 'mal' : (menos ? v > amarillo : v < amarillo) ? 'regular' : 'bien');
const peorDe = (a, b) => (['mal', 'regular', 'bien'].find((x) => x === a || x === b));

/** Devuelve `mirar(fuente, cara, t, fps)`: { ok, items: [{ id, nombre, estado, dato }], aviso, estado }. */
export function crearVigia() {
  let lugares = [], leidas = [];
  return function mirar(fuente, cara, t, fps = 0) {
    const items = [], poner = (id, nombre, estado, dato, arreglo) => items.push({ id, nombre, estado, dato, arreglo });
    const ok = Boolean(cara?.OD && cara.OI);
    poner('ojos', 'Ojos', ok ? 'bien' : 'mal', '', cara ? 'Un ojo no se ve. Mira a la cámara con los ojos bien abiertos.' : 'No se ve la cara. Ponla frente a la cámara, con luz.');
    if (!ok) lugares = leidas = [];
    else {
      leidas = [...leidas, { OD: medirOjo(fuente, cara.OD), OI: medirOjo(fuente, cara.OI) }].slice(-VECES);
      const tipica = (o, k) => leidas.map((l) => l[o][k]).sort((a, b) => a - b)[leidas.length >> 1];
      const m = Object.fromEntries(['OD', 'OI'].map((o) => [o, { claro: tipica(o, 'claro'), contraste: tipica(o, 'contraste'), ancho: tipica(o, 'ancho') }])), peor = (k, mayor) => ((mayor ? m.OD[k] > m.OI[k] : m.OD[k] < m.OI[k]) ? 'OD' : 'OI');
      const oscuro = peor('claro'), palido = peor('contraste'), borroso = peor('ancho', true);
      const a = nota(m[oscuro].claro, LIMITES.claro), b = nota(m[palido].contraste, LIMITES.contraste), luz = peorDe(a, b), cual = a === luz ? oscuro : palido, ve = (k) => (['OD', 'OI'].every((o) => o === cual || nota(m[o][k], LIMITES[k]) === 'bien') ? `El ojo ${MEDIO[cual]} se ve` : 'Los ojos se ven');
      poner('luz', 'Luz', luz, '', a === luz ? `${ve('claro')} con poca luz. Ponla frente a la cara, no atrás ni de un lado.` : `No se distingue bien el iris del ojo ${MEDIO[cual]}. Abre bien los ojos y mira a la cámara; si sigue igual, pon más luz de frente.`);
      const px = 2 * Math.min(cara.OD.r, cara.OI.r);
      poner('cerca', 'Tamaño', nota(px, LIMITES.iris), `${Math.round(px)} px`, 'Los ojos se ven chicos. Acerca el celular, sin que la cara salga del cuadro.');
      // Sin contraste no hay borde que medir.
      poner('nitidez', 'Nitidez', b === 'mal' ? 'regular' : nota(m[borroso].ancho, LIMITES.ancho, true), '', 'La imagen está borrosa. Limpia el lente, aleja un poco el celular o espera a que enfoque.');
      // El centro de las comisuras, no el iris: así mover los ojos no cuenta.
      const r = (cara.OD.r + cara.OI.r) / 2, en = (k) => ((cara.OD[k] - cara.OD.rel[k] * cara.OD.r + cara.OI[k] - cara.OI.rel[k] * cara.OI.r) / 2) * (IRIS_MM / 2 / r);
      lugares = [...lugares.filter((l) => t - l[0] <= MIRA_S && l[0] < t), [t, en('x'), en('y')]];
      const rango = (k) => Math.max(...lugares.map((l) => l[k])) - Math.min(...lugares.map((l) => l[k]));
      poner('quieto', 'Quieto', nota(Math.hypot(rango(1), rango(2)), LIMITES.mueve, true), '', 'Algo se mueve. Apoya el celular y la cabeza.');
      items.medidas = { ...m, px };
    }
    if (fps) poner('cuadros', 'Cuadros', nota(fps, LIMITES.fps), `${Math.round(fps)}/s`, fps < LIMITES.fps[0] ? 'La cámara va muy lenta. Busca más luz y cierra otras apps.' : 'Con pocos cuadros por segundo se ven nistagmos de hasta unos 3 Hz. Más luz puede subirlos.');
    const estado = ['mal', 'regular', 'bien'].find((x) => items.some((i) => i.estado === x));
    return { ok, items, estado, aviso: items.find((i) => i.estado === estado && estado !== 'bien')?.arreglo ?? 'Todo listo para grabar.' };
  };
}
