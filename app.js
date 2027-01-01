import { cargarRed, nuevoLienzo } from './red.js';
import { cargarCara } from './cara.js';
import { afinar } from './fino.js';
import { abrirPista, recorrer, tramos } from './mp4.js';
import { latidos, resumir } from './nistagmo.js';
import { amplitudSacadas, deLaParte, gananciaPendular, objetivo } from './pruebas.js';
import { prepararPruebas } from './grabar.js';
import { aGrados, calibrar } from './calibrar.js';
import { crearVigia } from './condiciones.js';
import { mismoRitmo, sacudidas, toca } from './celular.js';
import { FRECUENCIAS, LENTAS, probarCamara } from './camara.js';
import { CASILLAS, PARESIA_MAX, PREPONDERANCIA_MAX, contar, culminar, irrigacion, jongkees, promediar, puntos, unir } from './medidas.js';
import { DER, IZQ, OSCURO, equis, faseLenta, latidoTipico, mapaMirada, mariposa, preparar, trazado } from './dibujos.js';
import { hacerInforme } from './informe.js';
import { ponerIcono } from './iconos.js';
import { esIOS, ofrecerInstalar, vigilarVersion } from './actualizar.js';
import { VERSION } from './version.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), encima = $('encima');
const COLOR = OSCURO;
const IRIS_MM = 11.7 / 2; // radio del iris
const PAGINA_S = 15; // ventana de los gráficos en videos largos
const ARRASTRE = 0.2; // fase lenta mínima de un eje respecto del eje mayor
const DESTELLO_S = 0.18; // cuánto queda encendida la flecha tras cada latido
const CUADRO_MIN_S = 0.0125; // en la calórica, los cuadros más seguidos que esto se saltan
const ZOOM = 2.9; // medio ancho del ojo ampliado, en radios de iris

let buscar = null, buscarCara = null;
let zonas = [];
let marcada = null; // zona dibujada a mano
let muestras = []; // { t, OD: {x, y, r} | null, OI: ... } en orden de tiempo
let centro = {}; // posición y radio de referencia por ojo
let golpes = {}; // latidos por ojo y eje: golpes.OD.h
let crudos = {}; // lo mismo, sin descartar los ejes donde no hay nistagmo que nombrar
let principal = null; // el nistagmo mayor: { eje, listas: { OD, OI }, hz, lenta }
let vivos = []; // latidos para el contador, de los dos ojos juntos: { t, dir, lenta, eje }
let celdas = null; // nistagmo en cada posición de la mirada
let escrito = null; // el resultado en palabras, para el informe
let calor = {}, casilla = null, cola = []; // prueba calórica: lo elegido y medido por irrigación
let url = null, pista = null, marcando = false, inicio = null;
let analizando = 0; // número del análisis en curso; 0 = ninguno
let ultimo = 0, perdidos = 0;
let prueba = null; // la prueba grabada con la app: partes y tiempos del estímulo
let grabado = null; // archivo de esa grabación
let calibracion = null; // la del paciente actual: { modo, ojos, error, maximo, cuando }
let enUso = null; // la que se aplicó a lo que está a la vista
let ventana = null; // tramo de tiempo dibujado en los gráficos

const SIN_RESPUESTA_S = 25; // un hilo callado más que esto se da por perdido
let paso = 'inicio'; // en qué iba la app, para saber dónde falló

function fallo(e) {
  console.error(e);
  const equipo = navigator.userAgent.match(/(iPhone OS|CPU OS|Android|Version|Chrome|Firefox)[ /][\d_.]+/g)?.join(', ') ?? navigator.userAgent;
  $('error').textContent = `${e.message || e} (Detalle: ${paso}; ${equipo}; lector ${'VideoDecoder' in globalThis ? 'sí' : 'no'}; pista ${pista ? pista.config.codec : 'no'})`;
  $('error').hidden = false;
}
addEventListener('error', (e) => { if (e.error) fallo(e.error); });
addEventListener('unhandledrejection', (e) => fallo(e.reason));

let noCarga = null;
const listo = Promise.all([cargarRed().catch(() => null), cargarCara()]).then(([a, b]) => {
  buscar = a;
  buscarCara = b;
  // Sin los pesos del primer plano queda solo el de cara.
  if (!a) for (const o of $('modo').options) o.disabled = o.value !== 'cara';
}).catch((e) => { noCarga = e; fallo(e); });
const HILOS = Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1));
let hilos = null;
const modo = () => $('modo').value;

function ponerZonas() {
  const W = video.videoWidth, H = video.videoHeight;
  $('zona').hidden = modo() === 'cara';
  if (modo() === 'cara') {
    marcada = null;
    zonas = [{ ojo: 'OD' }, { ojo: 'OI' }];
  } else if (modo() === 'dos') {
    const z = marcada || { x: 0, y: 0, w: W, h: H };
    const m = z.w / 2;
    // La cámara mira de frente: el ojo derecho queda a la izquierda.
    zonas = [{ ...z, w: m, ojo: 'OD' }, { ...z, x: z.x + m, w: m, ojo: 'OI' }];
  } else {
    zonas = [{ ...(marcada || { x: 0, y: 0, w: W, h: H }), ojo: modo() }];
  }
}

function ajustarEncima() {
  const c = video.getBoundingClientRect(), W = video.videoWidth, H = video.videoHeight;
  if (!W || !c.width) return;
  const k = Math.min(c.width / W, c.height / H);
  encima.width = W;
  encima.height = H;
  Object.assign(encima.style, { width: `${W * k}px`, height: `${H * k}px`, left: `${(c.width - W * k) / 2}px`, top: `${(c.height - H * k) / 2}px` });
}

function pintar(m) {
  const g = encima.getContext('2d'), grosor = Math.max(1.5, encima.width / 400);
  g.clearRect(0, 0, encima.width, encima.height);
  g.lineWidth = grosor;
  for (const z of zonas) {
    g.strokeStyle = COLOR[z.ojo];
    if (marcada) {
      g.globalAlpha = 0.5;
      g.strokeRect(z.x, z.y, z.w, z.h);
      g.globalAlpha = 1;
    }
    const i = m?.[z.ojo];
    if (!i) continue;
    g.beginPath();
    g.arc(i.x, i.y, i.r, 0, 2 * Math.PI);
    g.moveTo(i.x - grosor * 3, i.y);
    g.lineTo(i.x + grosor * 3, i.y);
    g.moveTo(i.x, i.y - grosor * 3);
    g.lineTo(i.x, i.y + grosor * 3);
    g.stroke();
  }
}

// En modo cara se mide respecto de las comisuras; en los demás, en px del video.
const lugar = (i) => i.rel ?? i;
const mediana = (v) => v.sort((a, b) => a - b)[v.length >> 1];

// Referencia de cada ojo: la mediana de lo visto (posición) y su radio típico.
function centrar() {
  for (const o of ['OD', 'OI']) {
    const v = muestras.filter((m) => m[o]).map((m) => lugar(m[o]));
    if (v.length) centro[o] = { x: mediana(v.map((i) => i.x)), y: mediana(v.map((i) => i.y)), r: mediana(v.map((i) => i.r)) };
  }
  anclar();
}

// Dónde queda quieto el ojo ampliado: fijo en primer plano; siguiendo la cabeza en modo cara.
function anclar() {
  for (const o of ['OD', 'OI']) {
    const c = centro[o], v = muestras.filter((m) => m[o]);
    if (!c || !v.length) continue;
    c.px = mediana(v.map((m) => m[o].r));
    if (modo() !== 'cara') continue;
    const p = v.map(({ t, [o]: i }) => [t, i.x - (i.rel.x - c.x) * c.px, i.y - (i.rel.y - c.y) * c.px]);
    let a = 0, b = 0, sx = 0, sy = 0;
    v.forEach((m, i) => {
      while (b < p.length && p[b][0] <= p[i][0] + 0.15) { sx += p[b][1]; sy += p[b][2]; b++; }
      while (p[a][0] < p[i][0] - 0.15) { sx -= p[a][1]; sy -= p[a][2]; a++; }
      m[o].ancla = [sx / (b - a), sy / (b - a)];
    });
  }
}

/** Posición en grados: h + = derecha del paciente, v + = arriba. */
function grados(i, o) {
  const c = centro[o];
  if (!i || !c) return null;
  const p = lugar(i);
  return aGrados((c.x - p.x) / c.r, (c.y - p.y) / c.r, enUso?.ojos[o]);
}

const EJES = { h: ['horizontal', 'derecha', 'izquierda'], v: ['vertical', 'arriba', 'abajo'] };
const num = (v, n) => v.toFixed(n).replace('.', ',');
const crear = (tipo, texto, clase) => Object.assign(document.createElement(tipo), { textContent: texto ?? '', className: clase ?? '' });

// Latidos de cada ojo y eje, la conclusión y la tabla.
function analizar() {
  const filas = [];
  let hallazgos = [];
  golpes = {};
  crudos = {};
  for (const eje of ['h', 'v']) {
    const [nombre, mas, menos] = EJES[eje], vistos = [];
    for (const { ojo: o } of zonas) {
      const pos = muestras.map((m) => [m.t, grados(m[o], o)]).filter((p) => p[1]);
      const l = ((golpes[o] ??= {})[eje] = latidos(pos.map(([t, p]) => [t, p[eje]])));
      const r = resumir(l);
      (crudos[o] ??= {})[eje] = l;
      if (!r) golpes[o][eje] = [];
      if (r) vistos.push({ ...r, o });
      const tr = crear('tr', '', r ? '' : 'suave');
      tr.append(crear('td', o === 'OD' ? 'Derecho' : 'Izquierdo', o.toLowerCase()), crear('td', nombre));
      for (const c of r ? [r.dir > 0 ? mas : menos, `${num(r.hz, 1)} Hz`, `${num(r.lenta, 1)} °/s`, r.latidos] : ['sin nistagmo detectado', '', '', '']) tr.append(crear('td', c));
      filas.push(tr);
    }
    // Si los dos ojos laten al mismo lado se promedian; si no, cada uno va aparte.
    const juntos = vistos.length === 2 && vistos[0].dir === vistos[1].dir ? [vistos] : vistos.map((v) => [v]);
    for (const g of juntos) {
      const media = (k) => g.reduce((a, r) => a + r[k], 0) / g.length;
      const solo = g.length < zonas.length ? (g[0].o === 'OD' ? ', solo en el ojo derecho' : ', solo en el ojo izquierdo') : '';
      hallazgos.push([`Nistagmo ${nombre} hacia ${eje === 'h' ? 'la ' : ''}${g[0].dir > 0 ? mas : menos}${solo}`, `${num(media('hz'), 1)} Hz`, `${num(media('lenta'), 1)} °/s`, unir(g.map((r) => r.lista)).length, media('lenta'), { eje, hz: media('hz'), lenta: media('lenta'), listas: Object.fromEntries(g.map((r) => [r.o, r.lista])) }]);
    }
  }
  // Un movimiento grande en un eje arrastra un poco el otro: eso queda solo en la tabla.
  const mayor = Math.max(...hallazgos.map((x) => x[4]));
  hallazgos = hallazgos.filter((x) => x[4] >= ARRASTRE * mayor);
  principal = hallazgos.reduce((a, x) => (a && a.lenta >= x[4] ? a : x[5]), null);
  vivos = principal ? unir(Object.values(principal.listas)).map((l) => ({ ...l, eje: principal.eje })) : [];
  celdas = null;
  escrito = { hallazgos: hallazgos.length ? hallazgos.map((x) => [x[0], `Frecuencia ${x[1]} · Fase lenta ${x[2]} · Latidos ${x[3]}`]) : [['No se detectó nistagmo']] };
  $('nistagmo').replaceChildren(...filas);
  $('resultado').replaceChildren(...(hallazgos.length ? hallazgos : [['No se detectó nistagmo']]).map(([titulo, ...todos]) => {
    const datos = todos.slice(0, 3);
    const d = crear('div', '', 'hallazgo');
    d.append(crear('strong', titulo));
    if (datos.length) {
      const dl = crear('dl');
      ['Frecuencia', 'Fase lenta', 'Latidos'].forEach((k, i) => {
        const c = crear('div');
        c.append(crear('dt', k), crear('dd', datos[i]));
        dl.append(c);
      });
      d.append(dl);
    }
    return d;
  }));
  $('tabla-detalle').hidden = false;
  ponerEstado();
}

// ---- Calibración del paciente: vale por el día, hasta que se quite o se repita ----
const GUARDADA = 'ojo-web-calibracion';
const precision = (c) => (c ? `Grados calibrados con el paciente, error medio ${num(c.error, 1)}°.` : 'Grados aproximados, sin calibrar.');
function ponerCalibracion(c) {
  calibracion = c;
  try { if (c) localStorage.setItem(GUARDADA, JSON.stringify(c)); else localStorage.removeItem(GUARDADA); } catch {}
  // Las irrigaciones ya medidas quedarían con otros grados: se analizan de nuevo.
  for (const [k, x] of Object.entries(calor)) if (x.resp && x.cal !== c && x.modo === 'cara') calor[k] = { archivo: x.archivo };
  mostrarCalibracion();
}
function mostrarCalibracion() {
  const c = calibracion;
  $('caja-calibrar').classList.toggle('lista', Boolean(c));
  $('calibrar-titulo').textContent = c ? `Calibrado, error medio ${num(c.error, 1)}°` : 'Sin calibrar';
  $('calibrar-texto').textContent = c ? `Hecho a las ${new Date(c.cuando).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}. Vale solo para esa persona: quítalo al cambiar de paciente.` : 'Los grados son aproximados. Con una hoja impresa se ajustan a cada paciente en medio minuto.';
  $('calibrar').textContent = c ? 'Repetir' : 'Calibrar';
  $('quitar-calibracion').hidden = !c;
}
$('quitar-calibracion').onclick = () => ponerCalibracion(null);
try {
  const c = JSON.parse(localStorage.getItem(GUARDADA));
  if (c && new Date(c.cuando).toDateString() === new Date().toDateString()) calibracion = c;
} catch {}
mostrarCalibracion();

function analizarCalibracion() {
  golpes = { OD: { h: [], v: [] }, OI: { h: [], v: [] } };
  principal = celdas = enUso = null;
  vivos = [];
  const de = (o) => muestras.filter((m) => m[o]).map((m) => { const p = lugar(m[o]), r = centro[o].r; return [m.t, -p.x / r, -p.y / r]; });
  // Dónde queda la cara en la imagen, en mm, según los dos ojos.
  const cabeza = modo() !== 'cara' ? [] : muestras.filter((m) => m.OD && m.OI).map((m) => {
    const r = (centro.OD.px + centro.OI.px) / 2, en = (k) => ((m.OD[k] - m.OD.rel[k] * m.OD.r + m.OI[k] - m.OI.rel[k] * m.OI.r) / 2 / r) * IRIS_MM;
    return [m.t, en('x'), en('y')];
  });
  const r = calibrar({ OD: de('OD'), OI: de('OI') }, cabeza, prueba.partes);
  const hijos = [], boton = (texto, f, clase = 'boton') => { const b = crear('button', texto, clase); b.onclick = f; return b; }, barra = crear('div', '', 'barra');
  escrito = { notas: [] };
  if (r.ok) {
    ponerCalibracion({ modo: modo(), ojos: r.ojos, error: r.error, maximo: r.maximo, cuando: Date.now() });
    enUso = calibracion;
    // El centro es donde miraba el 1.
    for (const o of ['OD', 'OI']) { centro[o].x = -r.centro[o][0] * centro[o].r; centro[o].y = -r.centro[o][1] * centro[o].r; }
    anclar();
    escrito.notas.push(`Error medio ${num(r.error, 1)}°, máximo ${num(r.maximo, 1)}°. Sin calibrar habría sido ${num(r.antes, 1)}°.`, 'El error se mide con los puntos 6 a 9, que no se usan para calibrar.');
    barra.append(boton('Seguir con las pruebas', () => $('inicio').click(), 'boton principal'));
  } else escrito.notas.push(r.motivo);
  barra.append(boton('Repetir', () => { $('inicio').click(); $('calibrar').click(); }, r.ok ? 'boton' : 'boton principal'));
  hijos.push(crear('strong', r.ok ? 'Calibración lista' : 'La calibración no sirvió', 'nombre-prueba'), ...escrito.notas.map((n) => crear('p', n)));
  if (r.filas) {
    const par = (x) => `${num(x.h, 1)}° / ${num(x.v, 1)}°`;
    escrito.tabla = [['Punto', 'Real (horizontal / vertical)', 'Derecho', 'Izquierdo'], ...r.filas.map((f) => [String(f.n), par(f.blanco), par(f.OD), par(f.OI)])];
    hijos.push(hacerTabla(escrito.tabla));
  }
  $('resultado').replaceChildren(...hijos, barra);
  $('nistagmo').replaceChildren();
  $('tabla-detalle').hidden = true;
  ponerEstado();
}

// ---- Mi cámara: qué alcanza a medir este celular; queda guardado hasta repetirlo ----
const CAMARA = 'ojo-web-camara';
let camara = null;
try { camara = JSON.parse(localStorage.getItem(CAMARA)); } catch {}
const alcance = (c) => (c.desde ? `Mide nistagmos desde unos ${c.desde} °/s y hasta ${c.hasta} Hz` : 'Así no alcanza para medir un nistagmo');
function contarCamara(c) {
  const notas = [`${Math.round(c.fps)} cuadros por segundo, iris de ${Math.round(c.iris)} px de ancho y un temblor de ${num(c.ruido, 2)}° en el trazado.`];
  if (c.iris < 30) notas.push('Acerca el celular: con los ojos más grandes el trazado tiembla menos.');
  if (c.fps < 45) notas.push('Con más cuadros por segundo se alcanzan nistagmos más rápidos. Prueba con más luz.');
  return { notas, tabla: [['Fase lenta', ...FRECUENCIAS.map((f) => `${f} Hz`)], ...LENTAS.map((l, i) => [`${l} °/s`, ...c.tabla[i].map((x) => (x ? '✓' : '–'))])] };
}
const COMO_CAMARA = 'A la grabación se le sumaron nistagmos simulados. ✓: la app los encontró y los midió con menos de 30 % de error.';
function mostrarCamara() {
  const c = camara;
  $('caja-camara').classList.toggle('lista', Boolean(c));
  $('caja-camara').classList.toggle('corta', Boolean(c && !c.desde));
  $('camara-titulo').textContent = c ? alcance(c) : 'Mi cámara';
  $('camara-texto').textContent = c ? `${Math.round(c.fps)} cuadros por segundo, temblor de ${num(c.ruido, 2)}°. Repítela si cambias de luz o de distancia.` : 'Averigua en 12 segundos qué puede medir este celular y qué no.';
  $('probar-camara').textContent = c ? 'Repetir' : 'Probar';
  $('ver-camara').hidden = !c;
}
mostrarCamara();
$('ver-camara').onclick = () => {
  const { notas, tabla } = contarCamara(camara);
  $('detalle-camara-cuerpo').replaceChildren(crear('p', `${alcance(camara)}.`), ...notas.map((n) => crear('p', n, 'suave')), hacerTabla(tabla), crear('p', COMO_CAMARA, 'suave'));
  $('detalle-camara').showModal();
};
$('cerrar-camara').onclick = () => $('detalle-camara').close();
function analizarCamara() {
  golpes = { OD: { h: [], v: [] }, OI: { h: [], v: [] } };
  principal = celdas = enUso = null;
  vivos = [];
  const [p] = prueba.partes, dentro = muestras.filter((m) => m.t >= p.t0 + 0.8 && m.t <= p.t1);
  const r = probarCamara(dentro.map((m) => m.t), ['OD', 'OI'].map((o) => dentro.filter((m) => m[o] && centro[o]).map((m) => [m.t, grados(m[o], o).h])), 2 * Math.min(centro.OD?.px ?? 0, centro.OI?.px ?? 0));
  const barra = crear('div', '', 'barra'), hijos = [];
  if (r.ok) {
    camara = { ...r, cuando: Date.now() };
    try { localStorage.setItem(CAMARA, JSON.stringify(camara)); } catch {}
    mostrarCamara();
    const { notas, tabla } = contarCamara(camara);
    escrito = { hallazgos: [[alcance(camara)]], tabla, notas: [...notas, COMO_CAMARA] };
    hijos.push(crear('strong', alcance(camara), 'nombre-prueba'), ...notas.map((n) => crear('p', n)), hacerTabla(tabla), crear('p', COMO_CAMARA, 'suave'));
  } else {
    const motivo = prueba.tapados.length ? `${r.motivo} El celular se sacudió: apóyalo.` : r.motivo;
    escrito = { notas: [motivo] };
    hijos.push(crear('strong', 'La prueba de la cámara no sirvió', 'nombre-prueba'), crear('p', motivo));
  }
  for (const [texto, f, clase] of [['Ir a las pruebas', () => $('inicio').click(), r.ok], ['Repetir', () => { $('inicio').click(); $('probar-camara').click(); }, !r.ok]]) { const b = crear('button', texto, clase ? 'boton principal' : 'boton'); b.onclick = f; barra.append(b); }
  $('resultado').replaceChildren(...hijos, barra);
  $('nistagmo').replaceChildren();
  $('tabla-detalle').hidden = true;
  ponerEstado();
}

function hacerTabla([cabeza, ...filas]) {
  const tabla = crear('table'), thead = crear('thead'), tbody = crear('tbody'), tr = crear('tr'), marco = crear('div', '', 'desliza');
  tr.append(...cabeza.map((c) => crear('th', c)));
  thead.append(tr);
  for (const f of filas) { const x = crear('tr'); x.append(...f.map((c) => crear('td', c))); tbody.append(x); }
  tabla.append(thead, tbody);
  marco.append(tabla);
  return marco;
}

const SACUDIDO_MAX = 0.2; // con más de esta parte del tiempo perdida conviene repetir
function notaSacudidas() {
  const s = prueba.tapados.reduce((a, [x, y]) => a + Math.max(0, Math.min(y, prueba.dura) - x), 0);
  return `El celular se sacudió durante ${num(s, 1)} s (en amarillo en el trazado): eso no se midió.${s > SACUDIDO_MAX * prueba.dura ? ' Es mucho: apóyalo y repite.' : ''}`;
}

/** Resultado de una prueba grabada con la app: una fila por parte. */
function analizarPrueba() {
  const filas = [], detalle = [], notas = [], lentas = [];
  golpes = { OD: { h: [], v: [] }, OI: { h: [], v: [] } };
  principal = celdas = null;
  vivos = [];
  const pos = Object.fromEntries(zonas.map(({ ojo: o }) => [o, muestras.map((m) => [m.t, grados(m[o], o)]).filter((x) => x[1])]));
  // Con el celular sacudiéndose no se mide.
  const firme = (x) => !toca(prueba.tapados, x[0]), eje = (o, e) => pos[o].map(([t, p]) => [t, p[e]]);
  const media = (v) => { const u = v.filter((x) => x !== null && x !== undefined); return u.length ? u.reduce((a, b) => a + b, 0) / u.length : null; };
  const pct = (v) => (v === null ? 'no se pudo medir' : v ? `${Math.round(100 * v)} %` : 'no sigue el punto');
  const { tipo } = prueba;
  const alRitmo = [];
  let cabeza;
  if (tipo === 'pendular') {
    cabeza = ['Vaivén', 'Velocidad máxima del punto', 'Ganancia'];
    // Promedio de los dos ojos: con la cámara del teléfono, uno solo trae demasiado ruido.
    const ambos = muestras.map((m) => [m.t, media([grados(m.OD, 'OD')?.h, grados(m.OI, 'OI')?.h]), m.OD && m.OI]).filter((x) => x[2] && firme(x));
    for (const p of prueba.partes) {
      const g = gananciaPendular(ambos, p);
      filas.push([p.nombre, `${num(2 * Math.PI * p.hz * p.amplitud, 0)} °/s`, g === null ? 'no se pudo medir' : g ? num(g, 2) : 'no sigue el punto']);
    }
    notas.push('Ganancia: velocidad del ojo sobre la del punto. 1 es seguimiento completo.');
  } else if (tipo === 'sacadas') {
    cabeza = ['Sacadas', 'Amplitud alcanzada', 'Derecho', 'Izquierdo', 'Medidas'];
    const r = ['OD', 'OI'].map((o) => amplitudSacadas(eje(o, 'h').filter(firme), prueba.partes[0]));
    for (const [k, nombre] of [['mas', 'Hacia la derecha'], ['menos', 'Hacia la izquierda']]) {
      const [a, b] = r.map((x) => x[k]?.valor ?? null);
      filas.push([nombre, pct(a === 0 || b === 0 ? 0 : media([a, b])), pct(a), pct(b), String(Math.max(r[0][k]?.n ?? 0, r[1][k]?.n ?? 0))]);
    }
    notas.push('Cuánto se movió el ojo respecto de lo que saltó el punto, medio segundo después. La latencia no se informa: la cámara del teléfono no da el tiempo exacto.');
  } else {
    const okn = tipo === 'optocinetico';
    cabeza = ['Parte', 'Nistagmo hacia', 'Fase lenta', 'Frecuencia', 'Latidos', ...(okn ? ['Ganancia'] : [])];
    if (tipo === 'mirada') celdas = [];
    for (const p of prueba.partes.filter((x) => x.nombre)) {
      const hallados = [];
      for (const e of okn ? ['h'] : ['h', 'v']) {
        const [nombre, mas, menos] = EJES[e], vistos = [];
        for (const { ojo: o } of zonas) {
          const l = latidos(deLaParte(eje(o, e), p)).filter((x) => !toca(prueba.tapados, x.t0, x.t3)), r = resumir(l);
          if (r) { vistos.push({ ...r, o }); golpes[o][e].push(...l); }
          detalle.push([o, `${p.nombre}, ${nombre}`, ...(r ? [r.dir > 0 ? mas : menos, `${num(r.hz, 1)} Hz`, `${num(r.lenta, 1)} °/s`, String(r.latidos)] : ['sin nistagmo detectado', '', '', ''])]);
        }
        if (!vistos.length || vistos.some((r) => r.dir !== vistos[0].dir)) continue;
        const m = (k) => media(vistos.map((r) => r[k]));
        hallados.push({ hacia: vistos[0].dir > 0 ? mas : menos, dir: vistos[0].dir, lenta: m('lenta'), hz: m('hz'), latidos: unir(vistos.map((r) => r.lista)).length, eje: e, listas: Object.fromEntries(vistos.map((r) => [r.o, r.lista])), uno: vistos.length < zonas.length });
      }
      const mayor = Math.max(...hallados.map((x) => x.lenta));
      const quedan = hallados.filter((x) => x.lenta >= ARRASTRE * mayor);
      const jefe = quedan.reduce((a, x) => (a && a.lenta >= x.lenta ? a : x), null);
      if (!okn && quedan.some((x) => Object.keys(x.listas).some((o) => mismoRitmo(deLaParte(eje(o, x.eje), p), prueba.celular ?? [], x.hz)))) alRitmo.push(p.nombre);
      if (jefe) {
        vivos.push(...unir(Object.values(jefe.listas)).map((l) => ({ ...l, eje: jefe.eje })));
        if (!principal || jefe.lenta > principal.lenta) principal = jefe;
      }
      const de = (e) => { const x = quedan.find((q) => q.eje === e); return x ? x.dir * x.lenta : 0; };
      celdas?.push({ nombre: p.nombre, x: p.x, y: p.y, h: de('h'), v: de('v') });
      if (!quedan.length) filas.push([p.nombre, 'no se detectó', ...cabeza.slice(2).map(() => '')]);
      quedan.forEach((x, i) => {
        const fila = [i ? '' : p.nombre, x.hacia + (x.uno ? ' (un ojo)' : ''), `${num(x.lenta, 1)} °/s`, `${num(x.hz, 1)} Hz`, String(x.latidos)];
        if (okn) {
          // La fase rápida va contra las barras; si no, no es respuesta a ellas.
          const responde = x.dir === -Math.sign(p.velocidad);
          fila.push(responde ? num(x.lenta / Math.abs(p.velocidad), 2) : '–');
          if (responde) lentas.push(x.lenta);
        }
        filas.push(fila);
      });
    }
    if (okn && lentas.length === 2) notas.push(`Asimetría entre ambos lados: ${Math.round((100 * Math.abs(lentas[0] - lentas[1])) / (lentas[0] + lentas[1]))} %.`);
    if (okn) notas.push(`Barras a ${Math.abs(prueba.partes[0].velocidad)} °/s. Ganancia: fase lenta sobre la velocidad de las barras.`);
  }
  const avisos = [];
  if (alRitmo.length) avisos.push(`En ${alRitmo.map((n) => `«${n}»`).join(' y ')}, los ojos se mueven al mismo ritmo que el celular: puede ser su temblor y no un nistagmo. Apoya el celular y repite.`);
  if (prueba.tapados.length) avisos.push(notaSacudidas());
  escrito = { tabla: [cabeza, ...filas], notas: [...avisos, ...notas] };
  $('resultado').replaceChildren(crear('strong', prueba.nombre, 'nombre-prueba'), ...avisos.map((n) => crear('p', n, 'aviso-celular')), hacerTabla(escrito.tabla), ...notas.map((n) => crear('p', n, 'suave')));
  $('nistagmo').replaceChildren(...detalle.map(([o, ...c]) => { const x = crear('tr'); x.append(crear('td', o === 'OD' ? 'Derecho' : 'Izquierdo', o.toLowerCase()), ...c.map((k) => crear('td', k))); return x; }));
  $('tabla-detalle').hidden = !detalle.length;
  ponerEstado();
}

function ponerEstado() {
  const con = zonas.map((z) => `${z.ojo} ${Math.round((100 * muestras.filter((m) => m[z.ojo]).length) / muestras.length)} %`).join(' · ');
  $('estado').textContent = `${muestras.length}${pista ? ` de ${pista.cuadros}` : ''} cuadros${casilla && pista?.cuadros > 1.5 * muestras.length ? ' (los necesarios para 60 por segundo)' : ''} · iris visible: ${con}${perdidos ? ` · ${perdidos} saltados` : ''}`;
}

// Con las otras posiciones por medio: ¿crece hacia la fase rápida?
function alexander() {
  const en = (n) => celdas.find((c) => c.nombre === n)?.h ?? 0, d = en('Derecha'), c = en('Centro'), i = en('Izquierda');
  const s = Math.sign(d + c + i), [a, b] = s > 0 ? [d, i] : [i, d];
  if (!s || [d, c, i].some((v) => v * s < 0) || !(a * s > c * s && c * s >= b * s)) return '';
  return `El nistagmo aumenta al mirar hacia ${s > 0 ? 'la derecha' : 'la izquierda'}, el lado de la fase rápida: sigue la ley de Alexander.`;
}

const tramoVideo = () => { const ini = muestras[0]?.t ?? 0; return [ini, Math.max(muestras.at(-1)?.t ?? 1, ini + 1)]; };
const serieDe = (eje, desde, hasta) => {
  const ver = muestras.filter((m) => m.t >= desde && m.t <= hasta);
  return Object.fromEntries(['OD', 'OI'].map((o) => [o, ver.map((m) => { const p = grados(m[o], o); return p && [m.t, p[eje]]; })]));
};
const datosTrazado = (eje, desde, hasta) => ({ serie: serieDe(eje, desde, hasta), golpes: { OD: golpes.OD?.[eje], OI: golpes.OI?.[eje] }, partes: prueba?.partes, tapados: prueba?.tapados, conPunto: eje === 'h' || prueba?.tipo === 'calibracion' ? eje : null, desde, hasta });
function datosLenta() {
  const [desde, hasta] = tramoVideo(), { eje } = principal;
  const pts = { OD: puntos(golpes.OD?.[eje] ?? []), OI: puntos(golpes.OI?.[eje] ?? []) };
  const lados = eje === 'h' ? ['la derecha', 'la izquierda'] : ['arriba', 'abajo'];
  return { pts, cima: prueba ? null : culminar([...pts.OD, ...pts.OI], desde, hasta), desde, hasta, lados };
}
const tipicos = () => Object.fromEntries(Object.entries(principal.listas).map(([o, l]) => [o, promediar(muestras.map((m) => [m.t, grados(m[o], o)]).filter((x) => x[1]).map(([t, p]) => [t, p[principal.eje]]), l, principal.hz)]));

// Los gráficos que no cambian mientras corre el video.
function dibujarFijos() {
  const hay = Boolean(muestras.length && !analizando);
  $('caja-lenta').hidden = $('caja-tipico').hidden = !(hay && principal);
  $('caja-mapa').hidden = !(hay && celdas?.length);
  if (!$('caja-lenta').hidden) {
    const a = preparar($('gl')), b = preparar($('gt'));
    if (a) faseLenta(...a, datosLenta(), OSCURO);
    if (b) latidoTipico(...b, tipicos(), OSCURO);
  }
  if (!$('caja-mapa').hidden) {
    const a = preparar($('gp'));
    if (a) mapaMirada(...a, celdas, OSCURO);
    $('alexander').textContent = alexander();
  }
}

// Ojo ampliado y centrado: solo se mueve lo que se mueve dentro de la órbita.
function ampliar(g, W, H, o, m, fuente = video) {
  const c = centro[o], i = m?.[o];
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  if (!c) return;
  if (i?.ancla) c.ultima = i.ancla;
  const [x, y] = c.ultima ?? [c.x, c.y], k = W / (2 * ZOOM * c.px);
  g.imageSmoothingQuality = 'high';
  g.drawImage(fuente, x - W / 2 / k, y - H / 2 / k, W / k, H / k, 0, 0, W, H);
  g.strokeStyle = 'rgb(255 255 255 / .45)';
  g.lineWidth = 1;
  g.setLineDash([3, 4]);
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
  g.setLineDash([]);
  if (!i) return;
  const u = W / 2 + (i.x - x) * k, v = H / 2 + (i.y - y) * k;
  g.strokeStyle = COLOR[o];
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(u - 9, v); g.lineTo(u + 9, v); g.moveTo(u, v - 9); g.lineTo(u, v + 9); g.stroke();
}

function mostrarVivo(m, t) {
  for (const o of ['OD', 'OI']) {
    const cv = $(`ojo-${o}`);
    cv.parentNode.hidden = !centro[o];
    const a = centro[o] && preparar(cv);
    if (a) ampliar(...a, o, m);
  }
  if (!vivos.length) return;
  const parte = prueba?.partes.find((p) => t >= p.t0 && t < p.t1), c = contar(vivos, t, parte?.t0 ?? 0), u = c.ultimo;
  $('cuantos').textContent = c.total;
  $('flecha').classList.toggle('late', Boolean(u && t - u.t < DESTELLO_S));
  if (u) $('flecha').style.setProperty('--giro', u.eje === 'h' ? (u.dir > 0 ? '0deg' : '180deg') : u.dir > 0 ? '90deg' : '-90deg');
  $('hacia').textContent = u ? `Hacia ${u.eje === 'h' ? 'la ' : ''}${EJES[u.eje][u.dir > 0 ? 1 : 2]}` : 'Latidos';
  $('reciente').textContent = c.hz && c.lenta ? `${num(c.hz, 1)} Hz · ${num(c.lenta, 1)} °/s` : '';
}

// Gráficos: todo el video si es corto; si no, la página donde va la reproducción.
function dibujarGraficos(t, forzar) {
  const [ini, fin] = tramoVideo();
  const pag = Math.floor((Math.min(t, fin) - ini) / PAGINA_S);
  const v = fin - ini <= 1.4 * PAGINA_S ? [ini, fin] : [ini + pag * PAGINA_S, ini + (pag + 1) * PAGINA_S];
  if (forzar || !ventana || v[0] !== ventana[0] || v[1] !== ventana[1]) {
    ventana = v;
    for (const [id, eje] of [['gh', 'h'], ['gv', 'v']]) {
      const a = preparar($(id));
      if (a) trazado(...a, datosTrazado(eje, v[0], v[1]), OSCURO);
    }
  }
  for (const c of document.querySelectorAll('.cursor')) {
    c.hidden = !muestras.length;
    c.style.transform = `translateX(${equis(Math.min(Math.max(t, v[0]), v[1]), v[0], v[1], c.parentNode.clientWidth)}px)`;
  }
  const c = document.querySelector('.cursor-todo');
  c.style.transform = `translateX(${equis(Math.min(Math.max(t, ini), fin), ini, fin, c.parentNode.clientWidth)}px)`;
}
for (const marco of document.querySelectorAll('#trabajo .marco')) {
  const ir = (e) => {
    if (!muestras.length || analizando) return;
    const c = marco.getBoundingClientRect(), f = (e.clientX - c.left - IZQ) / (c.width - IZQ - DER);
    const [a, b] = marco.classList.contains('todo') ? tramoVideo() : ventana;
    video.currentTime = a + Math.min(1, Math.max(0, f)) * (b - a);
  };
  marco.onpointerdown = (e) => { marco.setPointerCapture(e.pointerId); ir(e); };
  marco.onpointermove = (e) => { if (e.buttons) ir(e); };
}

// Muestra más cercana al tiempo t.
function muestraEn(t) {
  let a = 0, b = muestras.length - 1;
  while (a < b) { const m = (a + b) >> 1; if (muestras[m].t < t) a = m + 1; else b = m; }
  return a && t - muestras[a - 1].t < muestras[a].t - t ? muestras[a - 1] : muestras[a];
}

function mostrar(t) {
  if (analizando || !muestras.length) return;
  const m = muestraEn(t);
  pintar(m);
  mostrarVivo(m, t);
  dibujarGraficos(t);
}

function mirar(t) {
  const m = { t, OD: null, OI: null };
  if (modo() === 'cara') return Object.assign(m, buscarCara(video, video.videoWidth, video.videoHeight, t, true));
  const antes = muestras.at(-1);
  for (const z of zonas) m[z.ojo] = buscar(video, z, antes?.[z.ojo]);
  return m;
}

function avance(p) {
  $('barra').value = p;
  $('avance').textContent = `Analizando… ${Math.round(100 * p)} %`;
}

/** Reparte los tramos entre los hilos. Devuelve las muestras, o null si se canceló. */
function repartir(id, semilla) {
  hilos ??= Array.from({ length: HILOS }, () => new Worker('analista.js', { type: 'module' }));
  const cola = tramos(pista, HILOS * 3), partes = cola.map(() => null);
  // Salteados, para que los primeros cuadros ya representen al video completo.
  const orden = [0, 1, 2].flatMap((r) => cola.map((_, i) => i).filter((i) => i % 3 === r));
  // Una calórica son varios minutos: con cámara rápida bastan unos 60 cuadros por segundo. Donde la cámara perdió cuadros se usan todos.
  const minimo = casilla ? CUADRO_MIN_S : 0;
  const total = pista.muestras.at(-1).t;
  let listos = 0, sig = 0, hechos = 0, vistos = 0, faltan = cola.length;
  return new Promise((si, no) => {
    let reloj = 0;
    const bien = (x) => { clearTimeout(reloj); si(x); }, mal = (e) => { clearTimeout(reloj); no(e); };
    const vivo = () => { clearTimeout(reloj); reloj = setTimeout(() => (analizando === id ? mal(new Error('los hilos no respondieron')) : bien(null)), SIN_RESPUESTA_S * 1000); };
    vivo();
    const dar = (h) => {
      if (sig >= cola.length) return;
      h.parte = orden[sig++];
      h.postMessage({ id, pista, tramo: cola[h.parte], W: video.videoWidth, H: video.videoHeight, modo: modo(), zonas, semilla, minimo });
    };
    for (const h of hilos) {
      h.onerror = (e) => mal(new Error(e.message || 'Falló un hilo de análisis'));
      h.onmessage = ({ data: d }) => {
        if (d.id !== id) return;
        vivo();
        if (analizando !== id) return bien(null);
        if (d.error) return mal(new Error(d.error));
        hechos += d.avance;
        if (d.muestras) listos += Math.min(total, cola[h.parte].t1) - cola[h.parte].t0;
        vistos += d.vistos;
        if (buscar && !prueba && semilla && modo() === 'cara' && hechos >= 200 && vistos < 0.2 * hechos) {
          for (const x of hilos) x.postMessage({ cancelar: true, id: 0 });
          return bien('no es cara');
        }
        avance(minimo ? listos / total : hechos / pista.cuadros);
        if (!d.muestras) return;
        partes[h.parte] = d.muestras;
        if (--faltan) dar(h); else bien(partes.flat());
      };
      dar(h);
    }
  });
}

/** Sin acceso directo a los cuadros: se analiza mientras el video corre. */
function alVuelo(id) {
  const sal = [];
  let vistos = null;
  muestras = sal;
  return new Promise((bien, mal) => {
    const cuadro = (_ahora, meta) => {
      if (analizando !== id) return bien(null);
      if (vistos !== null && meta.presentedFrames - vistos > 1) {
        perdidos += meta.presentedFrames - vistos - 1;
        if (video.playbackRate > 0.25) video.playbackRate = Math.max(0.25, video.playbackRate / 2);
      }
      vistos = meta.presentedFrames;
      try {
        if (!sal.length || meta.mediaTime > sal.at(-1).t) sal.push(mirar(meta.mediaTime));
      } catch (e) { return mal(e); }
      if (Number.isFinite(video.duration)) avance(meta.mediaTime / video.duration);
      if (!video.ended) video.requestVideoFrameCallback(cuadro);
    };
    video.addEventListener('ended', () => bien(analizando === id ? sal : null), { once: true });
    video.requestVideoFrameCallback(cuadro);
    video.play().catch(mal);
  });
}

async function procesar(semilla = null) {
  detener();
  const id = (analizando = ++ultimo);
  muestras = [];
  centro = {};
  golpes = {};
  perdidos = 0;
  ventana = null;
  $('resultado').replaceChildren();
  $('nistagmo').replaceChildren();
  $('precision').textContent = '';
  $('estado').textContent = '';
  $('jugar').disabled = $('guardar').disabled = $('informe').disabled = true;
  $('vivo').hidden = true;
  principal = celdas = null;
  vivos = [];
  pintar(null);
  dibujarGraficos(0, true);
  dibujarFijos();
  avance(0);
  $('espera').hidden = false;
  try {
    let m = null;
    paso = 'análisis por partes';
    if (pista) {
      try { m = await repartir(id, semilla); } catch (e) {
        // El navegador no pudo leer los cuadros aparte: queda analizar mientras el video corre.
        console.warn(e);
        if (analizando !== id) return;
        for (const h of hilos ?? []) h.terminate();
        hilos = pista = null;
        sinPista = e.message;
      }
    }
    if (pista && Array.isArray(m) && m.length >= 30 && !m.some((x) => x.OD || x.OI)) {
      // Ni un ojo en todo el video: puede que el lector entregue mal la imagen. Se parte de nuevo con el <video>.
      hilos.forEach((h) => h.terminate());
      hilos = pista = null;
      sinPista = 'sin ojos a la vista en los cuadros';
      analizando = 0;
      return void (await alCargar());
    }
    if (!pista) { paso = `análisis al reproducir${sinPista ? `, porque: ${sinPista}` : ''}`; m = await alVuelo(id); }
    if (!m || analizando !== id) return;
    const noEsCara = m === 'no es cara';
    muestras = noEsCara ? [] : m;
    analizando = 0;
    // Se tomó por cara algo que no lo era: se prueba como primer plano.
    if (noEsCara || (buscar && !prueba && semilla && modo() === 'cara' && muestras.filter((x) => x.OD || x.OI).length < 0.2 * muestras.length)) {
      $('modo').value = 'dos';
      $('ayuda').textContent = 'No se ve una cara completa: se busca un ojo en cada mitad.';
      ponerZonas();
      return void procesar();
    }
    if (!muestras.length) throw new Error('No se pudo leer ningún cuadro del video.');
    if (modo() === 'cara') afinar(muestras);
    presentar();
    if (casilla) guardarCasilla();
  } catch (e) {
    if (analizando === id || !analizando) { analizando = 0; if (!fallaCasilla(e)) fallo(e); }
  } finally {
    if (!analizando) $('espera').hidden = true;
  }
}

/** Con las muestras listas: resultado, gráficos y reproducción. */
function presentar() {
  centrar();
  const ya = casilla && calor[casilla]?.resp && calor[casilla];
  enUso = ya ? ya.cal : calibracion?.modo === modo() ? calibracion : null;
  if (prueba?.tipo === 'calibracion') analizarCalibracion(); else if (prueba?.tipo === 'camara') analizarCamara(); else if (prueba) analizarPrueba(); else analizar();
  $('precision').textContent = ['calibracion', 'camara'].includes(prueba?.tipo) ? '' : precision(enUso) + (calibracion && !enUso ? ' La calibración se hizo con la cara a la vista y no sirve para este modo.' : '');
  $('jugar').disabled = $('guardar').disabled = $('informe').disabled = false;
  $('vivo').hidden = false;
  $('vivo').classList.toggle('sin-latidos', !vivos.length);
  video.currentTime = 0;
  dibujarGraficos(0, true);
  dibujarFijos();
  pintar(muestras[0]);
  mostrarVivo(muestras[0], 0);
  video.playbackRate = +$('velocidad').value;
  video.play().catch(() => {});
}

function detener() {
  if (analizando) for (const h of hilos ?? []) h.postMessage({ cancelar: true, id: 0 });
  analizando = 0;
  video.pause();
  video.playbackRate = 1;
  if (video.currentTime) video.currentTime = 0;
}

/** `cerca`: 'dos', 'OD' u 'OI' si se sabe que es un primer plano de esos ojos. */
async function abrir(archivo, hecha = null, cual = null, cerca = null) {
  if (!archivo) return;
  deCerca = cerca;
  casilla = cual;
  if (!cual) cola = [];
  $('volver-calorica').hidden = !cual;
  $('calorica').hidden = true;
  prueba = hecha;
  if (prueba) prueba.tapados = sacudidas(prueba.celular ?? []);
  grabado = hecha && archivo;
  sinPista = '';
  $('guardar-video').hidden = !hecha;
  $('inicio').hidden = false;
  detener();
  $('error').hidden = true;
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(archivo);
  marcada = null;
  pista = await abrirPista(archivo).catch((e) => { console.warn(e); return null; });
  $('vacio').hidden = true;
  $('trabajo').hidden = false;
  paso = 'abriendo el video';
  const este = url;
  cargando = este;
  video.addEventListener(pista ? 'loadedmetadata' : 'loadeddata', () => { if (cargando === este) { cargando = null; alCargar().catch((e) => { $('espera').hidden = true; if (!fallaCasilla(e)) fallo(e); }); } }, { once: true });
  video.src = url;
  video.load();
  // El iPhone no carga ningún cuadro hasta que se reproduce.
  if (!pista) video.play().catch(() => {});
  $('avance').textContent = 'Abriendo el video…';
  $('espera').hidden = false;
}
let cargando = null, sinPista = '', deCerca = null;

const antesDe = (p, s, que) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(que)), s * 1000))]);
/** Un cuadro del comienzo, del lector propio si se puede: el <video> del iPhone puede no tener ninguno listo. */
async function primerCuadro() {
  if (pista) {
    const l = nuevoLienzo(video.videoWidth, video.videoHeight), leer = async () => { for await (const _ of recorrer(pista, l, tramos(pista, 1)[0])) return l; throw new Error('El lector no entregó cuadros'); };
    try { return await antesDe(leer(), 10, 'El lector no respondió'); } catch (e) { console.warn(e); pista = null; }
  }
  if (video.readyState < 2) {
    const llega = new Promise((r) => video.addEventListener('loadeddata', r, { once: true }));
    video.play().catch(() => {});
    await antesDe(llega, 10, 'El navegador no entregó la imagen del video. Si el teléfono está en modo de bajo consumo, desactívalo.');
  }
  video.pause();
  // En `loadeddata` el cuadro puede no estar pintado aún.
  const g = nuevoLienzo(8, 8).getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 50));
    g.drawImage(video, 0, 0, 8, 8);
    if (g.getImageData(0, 0, 8, 8).data.some((v, k) => k % 4 < 3 && v > 20)) break;
  }
  return video;
}

async function alCargar() {
  await listo;
  if (!buscarCara) throw noCarga ?? new Error('No se pudo cargar la red.');
  ajustarEncima();
  const ya = casilla && calor[casilla]?.muestras && calor[casilla];
  if (ya) {
    $('modo').value = ya.modo;
    $('ayuda').textContent = '';
    marcada = ya.marcada;
    ponerZonas();
    muestras = ya.muestras;
    centro = {};
    perdidos = 0;
    ventana = null;
    return presentar();
  }
  paso = 'primer cuadro';
  const deEste = url, cuadro = await primerCuadro();
  if (url !== deEste) return;
  // Sin cara a la vista (primer plano, Frenzel): cada mitad del cuadro es un ojo.
  buscarCara.partir(null);
  const hay = prueba || (!deCerca && buscarCara(cuadro, video.videoWidth, video.videoHeight, 0));
  if (!hay && !buscar) {
    const e = new Error('No se ve una cara completa y no se pudieron cargar las redes para los ojos de cerca. Recarga la página.');
    $('espera').hidden = true;
    return void (fallaCasilla(e) || fallo(e));
  }
  $('modo').value = hay ? 'cara' : deCerca ?? 'dos';
  $('ayuda').textContent = hay || deCerca ? '' : 'No se ve una cara completa: se busca un ojo en cada mitad.';
  ponerZonas();
  await procesar(buscarCara.zona());
}
video.addEventListener('error', () => {
  if (!video.src) return;
  $('espera').hidden = true;
  const e = new Error('Este navegador no puede leer ese video. Prueba con MP4 (H.264) o WebM.');
  if (!fallaCasilla(e)) fallo(e);
});

// Reproducción: círculos y cursor siguen al video.
const seguir = (_ahora, meta) => {
  mostrar(meta.mediaTime);
  video.requestVideoFrameCallback(seguir);
};
video.requestVideoFrameCallback(seguir);
const textoBoton = () => { $('jugar').textContent = video.paused || video.ended ? 'Reproducir' : 'Pausar'; };
for (const ev of ['play', 'pause', 'ended']) video.addEventListener(ev, textoBoton);
$('jugar').onclick = () => { if (video.paused || video.ended) video.play().catch(fallo); else video.pause(); };
$('velocidad').onchange = () => { if (!analizando) video.playbackRate = +$('velocidad').value; };
$('reiniciar').onclick = () => { if (!analizando) video.currentTime = 0; };
$('archivo').onchange = (e) => { abrir(e.target.files[0]); e.target.value = ''; };
$('modo').onchange = () => { $('ayuda').textContent = ''; ponerZonas(); procesar(); };

$('zona').onclick = () => {
  detener();
  $('espera').hidden = true;
  marcando = !marcando;
  encima.classList.toggle('marcando', marcando);
  $('ayuda').textContent = marcando ? 'Arrastra un recuadro de comisura a comisura (si son dos ojos, que los encierre a ambos).' : '';
  if (!marcando) procesar();
};
const punto = (e) => {
  const c = encima.getBoundingClientRect();
  const lim = (v, m) => Math.min(Math.max(v, 0), m);
  return [lim(((e.clientX - c.left) / c.width) * encima.width, encima.width), lim(((e.clientY - c.top) / c.height) * encima.height, encima.height)];
};
encima.onpointerdown = (e) => { if (marcando) { inicio = punto(e); encima.setPointerCapture(e.pointerId); } };
encima.onpointermove = (e) => {
  if (!inicio) return;
  const [x, y] = punto(e), g = encima.getContext('2d');
  g.clearRect(0, 0, encima.width, encima.height);
  g.strokeStyle = '#fff';
  g.lineWidth = Math.max(2, encima.width / 400);
  g.strokeRect(inicio[0], inicio[1], x - inicio[0], y - inicio[1]);
};
encima.onpointerup = (e) => {
  if (!inicio) return;
  const [x, y] = punto(e), [a, b] = inicio;
  inicio = null;
  const z = { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(x - a), h: Math.abs(y - b) };
  marcada = z.w > 20 && z.h > 20 ? z : null;
  marcando = false;
  encima.classList.remove('marcando');
  $('ayuda').textContent = '';
  ponerZonas();
  procesar();
};

$('guardar').onclick = () => {
  const f = (v, n = 3) => (v == null ? '' : v.toFixed(n));
  const extra = (t) => { const p = prueba?.partes.find((x) => t >= x.t0 && t < x.t1); return prueba ? `,${p?.nombre?.replace(',', '.') ?? ''},${f(p && objetivo(p, t))}` : ''; };
  const filas = ['tiempo_s,OD_h_grados,OD_v_grados,OI_h_grados,OI_v_grados,OD_x_px,OD_y_px,OD_r_px,OI_x_px,OI_y_px,OI_r_px' + (prueba ? ',parte,punto_h_grados' : '')];
  for (const m of muestras) {
    const a = grados(m.OD, 'OD'), b = grados(m.OI, 'OI');
    filas.push([f(m.t, 4), f(a?.h), f(a?.v), f(b?.h), f(b?.v), f(m.OD?.x), f(m.OD?.y), f(m.OD?.r), f(m.OI?.x), f(m.OI?.y), f(m.OI?.r)].join(',') + extra(m.t));
  }
  bajar(new Blob([filas.join('\n')], { type: 'text/csv' }), `${prueba?.tipo ?? 'movimientos-oculares'}.csv`);
};
async function bajar(b, nombre) {
  // Instalada en el iPhone no hay descargas: se ofrece guardar o enviar.
  const f = new File([b], nombre, { type: b.type });
  if (esIOS && navigator.canShare?.({ files: [f] })) {
    try { return void (await navigator.share({ files: [f] })); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('guardar-video').onclick = () => { if (grabado) bajar(grabado, grabado.name); };

$('inicio').onclick = () => {
  detener();
  $('espera').hidden = true;
  $('error').hidden = true;
  $('trabajo').hidden = $('inicio').hidden = $('calorica').hidden = true;
  $('vacio').hidden = false;
  cola = [];
};

// ---- Prueba calórica: un video por irrigación, analizados uno tras otro ----
function verCalorica() {
  detener();
  cola = [];
  $('espera').hidden = $('error').hidden = true;
  $('vacio').hidden = $('trabajo').hidden = true;
  $('calorica').hidden = $('inicio').hidden = false;
  dibujarCalorica();
}
const minuscula = (x) => x[0].toLowerCase() + x.slice(1);
const curvasCalorica = (ojo) => {
  const hechas = CASILLAS.filter((c) => calor[c.id]?.resp), hasta = Math.max(...hechas.map((c) => calor[c.id].fin));
  return hechas.map((c) => { const r = calor[c.id].resp[ojo]; return [c, { pts: { OD: [], OI: [], [c.oido]: r.pts }, cima: r.cima, desde: 0, hasta, lados: ['la derecha', 'la izquierda'] }]; });
};
const medirCalorica = () => jongkees(Object.fromEntries(Object.entries(calor).filter(([, c]) => c.resp).map(([k, c]) => [k, c.resp])));
function textoCalorica(j) {
  if (j.paresia === null) {
    const faltan = CASILLAS.filter((c) => j.valor[c.id] === undefined).map((c) => minuscula(c.nombre));
    return [faltan.length ? ['Faltan irrigaciones', `La paresia y la preponderancia se calculan con las cuatro. Falta: ${faltan.join('; ')}.`] : ['Sin respuesta en las cuatro irrigaciones', '']];
  }
  const p = Math.round(Math.abs(j.paresia)), d = Math.round(Math.abs(j.preponderancia));
  return [
    [`Paresia canalicular ${p} %${p ? (j.paresia > 0 ? ', responde menos el oído derecho' : ', responde menos el oído izquierdo') : ''}`, `${p >= PARESIA_MAX ? 'Sobre' : 'Bajo'} el límite de ${PARESIA_MAX} %.`],
    [`Preponderancia direccional ${d} %${d ? (j.preponderancia > 0 ? ' hacia la derecha' : ' hacia la izquierda') : ''}`, `${d >= PREPONDERANCIA_MAX ? 'Sobre' : 'Bajo'} el límite de ${PREPONDERANCIA_MAX} %.`],
  ];
}
function estadoCasilla(c, j) {
  const x = calor[c.id], v = j.valor[c.id];
  if (!x) return ['–', 'Sin video'];
  if (x.falla) return ['–', x.falla];
  if (!x.resp) return ['–', x.archivo.name];
  if (v === undefined) return ['–', 'El iris se ve en menos de la mitad del video'];
  const { cima } = x.resp[j.ojo];
  return [`${num(v, 1)} °/s`, j.alReves[c.id] ? 'Late al lado contrario del esperado' : cima ? `Máxima entre ${num(cima.desde, 0)} y ${num(cima.hasta, 0)} s` : 'Sin nistagmo'];
}
function dibujarCalorica() {
  const j = medirCalorica(), hechas = Object.values(calor).filter((c) => c.resp).length;
  $('casillas').replaceChildren(...CASILLAS.map((c) => {
    const d = crear('div', '', 'casilla'), x = calor[c.id], [valor, nota] = estadoCasilla(c, j), barra = crear('div', '', 'barra');
    const elegir = crear('label', x ? 'Cambiar video' : 'Elegir video', 'boton'), entrada = Object.assign(crear('input'), { type: 'file', accept: 'video/*' });
    elegir.setAttribute('aria-label', `${elegir.textContent}: ${c.nombre}`);
    entrada.dataset.casilla = c.id;
    entrada.onchange = () => { if (entrada.files[0]) { calor[c.id] = { archivo: entrada.files[0] }; dibujarCalorica(); } };
    elegir.append(entrada);
    barra.append(elegir);
    if (x?.resp) { const b = crear('button', 'Ver', 'boton'); b.onclick = () => abrir(x.archivo, null, c.id); barra.append(b); }
    d.append(crear('strong', c.nombre, c.oido.toLowerCase()), crear('p', valor, 'valor'), crear('p', nota, 'suave'), barra);
    return d;
  }));
  $('analizar-calorica').disabled = !Object.values(calor).some((c) => !c.resp && !c.falla);
  $('informe-calorica').hidden = !hechas;
  $('marco-mariposa').hidden = !hechas;
  $('resultado-calorica').replaceChildren(...(hechas ? textoCalorica(j) : []).map(([a, b]) => { const d = crear('div', '', 'hallazgo'); d.append(crear('strong', a), crear('span', b, 'suave')); return d; }));
  if (hechas) $('resultado-calorica').append(crear('p', `Medido en el ojo ${j.ojo === 'OD' ? 'derecho' : 'izquierdo'}, el mismo en todas las irrigaciones.`, 'suave'));
  $('curvas').replaceChildren();
  if (!hechas) return;
  mariposa(...preparar($('gm')), j.valor, OSCURO);
  const porDibujar = [];
  for (const [c, datos] of curvasCalorica(j.ojo)) {
    const caja = crear('div'), titulo = crear('div', '', 'titulo'), marco = crear('div', '', 'lamina'), cv = crear('canvas'), h = crear('h2', `${c.nombre} `);
    h.append(crear('small', 'fase lenta, °/s'));
    titulo.append(h);
    marco.append(cv);
    caja.append(titulo, marco);
    $('curvas').append(caja);
    porDibujar.push([cv, datos]);
  }
  // Con todas puestas, porque la grilla cambia el ancho de cada una.
  for (const [cv, datos] of porDibujar) faseLenta(...preparar(cv), datos, OSCURO);
}
function seguirCalorica() {
  const id = cola.shift();
  if (!id) return verCalorica();
  abrir(calor[id].archivo, null, id);
  $('ayuda').textContent = '';
}
function guardarCasilla() {
  calor[casilla] = { archivo: calor[casilla].archivo, muestras, modo: modo(), marcada, cal: enUso, fin: muestras.at(-1).t, resp: irrigacion(muestras, (o) => crudos[o]?.h ?? []) };
  if (enCola) seguirCola();
}
function fallaCasilla(e) {
  if (!casilla || !enCola) return false;
  console.warn(e);
  calor[casilla].falla = `No se pudo analizar: ${e.message}`;
  seguirCola();
  return true;
}
let enCola = false;
function seguirCola() {
  if (!cola.length) enCola = false;
  seguirCalorica();
}
$('ir-calorica').onclick = $('volver-calorica').onclick = () => { enCola = false; verCalorica(); };
$('analizar-calorica').onclick = () => {
  cola = CASILLAS.map((c) => c.id).filter((id) => calor[id] && !calor[id].resp && !calor[id].falla);
  enCola = true;
  seguirCalorica();
};

// ---- Primer plano o Frenzel: se dice qué ojos son ----
ponerIcono($('ir-cerca'), 'cerca');
$('ir-cerca').onclick = () => $('pasos-cerca').showModal();
$('cerrar-cerca').onclick = () => $('pasos-cerca').close();
for (const i of document.querySelectorAll('[data-cerca]')) i.onchange = () => { const [f] = i.files; i.value = ''; if (f) { $('pasos-cerca').close(); abrir(f, null, null, i.dataset.cerca); } };

// ---- Informe ----
let informar = null;
const pedirInforme = (f) => { informar = f; $('datos-informe').showModal(); };
$('cancelar-informe').onclick = () => $('datos-informe').close();
$('crear-informe').onclick = async () => {
  $('datos-informe').close();
  const { archivo, ...datos } = informar();
  bajar(await hacerInforme({ ...datos, paciente: $('paciente').value.trim(), notas: $('notas').value.trim() }), archivo);
};
$('informe').onclick = () => {
  video.pause();
  pedirInforme(() => {
    const bloques = [], ojos = ['OD', 'OI'].filter((o) => centro[o]);
    for (const [grande, datos] of escrito.hallazgos ?? []) bloques.push({ grande, datos });
    if (escrito.tabla) bloques.push({ tabla: escrito.tabla.map((f) => f.map(String)) });
    bloques.push(...(escrito.notas ?? []).map((texto) => ({ texto })));
    const m = muestraEn(video.currentTime);
    bloques.push({ titulo: `Ojos: ${ojos.map((o) => (o === 'OD' ? 'derecho' : 'izquierdo')).join(' e ')}`, alto: 130, dibujo: (g, W, H) => ojos.forEach((o, i) => { g.save(); g.translate(i * (1.5 * H + 12), 0); g.beginPath(); g.rect(0, 0, 1.5 * H, H); g.clip(); ampliar(g, 1.5 * H, H, o, m); g.restore(); }) });
    // El tramo de la culminación; en las pruebas grabadas, todo.
    const [ini, fin] = tramoVideo(), cima = principal && datosLenta().cima;
    const [a, b] = prueba ? [ini, fin] : cima ? [cima.desde, Math.min(fin, cima.hasta)] : [ini, Math.min(fin, ini + PAGINA_S)];
    const ejes = prueba?.tipo === 'mirada' || !principal ? ['h', 'v'] : [...new Set(prueba ? ['h'] : ['h', principal.eje])];
    for (const e of ejes) bloques.push({ titulo: e === 'h' ? 'Horizontal: derecho en rojo, izquierdo en azul; arriba = derecha del paciente' : 'Vertical: arriba = mirada arriba', alto: 150, dibujo: (g, W, H, tema) => trazado(g, W, H, datosTrazado(e, a, b), tema) });
    if (principal && !celdas) bloques.push({ titulo: 'Fase lenta en el tiempo (°/s, un punto por latido)', alto: 150, dibujo: (g, W, H, tema) => faseLenta(g, W, H, datosLenta(), tema) });
    if (principal) bloques.push({ titulo: 'Latido típico (todos superpuestos y su mediana)', alto: 150, dibujo: (g, W, H, tema) => latidoTipico(g, W, H, tipicos(), tema) });
    if (celdas) {
      bloques.push({ titulo: 'Nistagmo según la mirada, visto de frente (la derecha del paciente queda a la izquierda)', alto: 280, dibujo: (g, W, H, tema) => mapaMirada(g, W, H, celdas, tema) });
      if (alexander()) bloques.push({ texto: alexander() });
    }
    return { precision: precision(enUso), titulo: prueba?.nombre ?? 'Movimientos oculares', bloques, archivo: `informe-${prueba?.tipo ?? 'movimientos-oculares'}.pdf` };
  });
};
$('informe-calorica').onclick = () => pedirInforme(() => {
  const j = medirCalorica(), bloques = textoCalorica(j).map(([grande, datos]) => ({ grande, datos }));
  bloques.push({ tabla: [['Irrigación', 'Fase lenta máxima', 'Detalle'], ...CASILLAS.map((c) => { const [a, b] = estadoCasilla(c, j); return [c.nombre, a, calor[c.id]?.resp ? b : 'Sin medir']; })] });
  bloques.push({ titulo: 'Mariposa calórica (fase lenta máxima, °/s)', alto: 300, dibujo: (g, W, H, tema) => mariposa(g, W, H, j.valor, tema) });
  const v = curvasCalorica(j.ojo);
  for (let i = 0; i < v.length; i += 2) {
    const dos = v.slice(i, i + 2);
    bloques.push({ titulo: `Fase lenta en el tiempo: ${dos.map(([c]) => minuscula(c.nombre)).join(' | ')}`, alto: 130, dibujo: (g, W, H, tema) => dos.forEach(([, d], k) => { g.save(); g.translate((k * W) / 2, 0); faseLenta(g, W / 2, H, d, tema); g.restore(); }) });
  }
  bloques.push({ texto: `Medido en el ojo ${j.ojo === 'OD' ? 'derecho' : 'izquierdo'}, el mismo en todas las irrigaciones.` });
  const cal = Object.values(calor).filter((x) => x.resp).map((x) => x.cal);
  return { precision: precision(cal.every(Boolean) ? cal[0] : null), titulo: 'Prueba calórica', bloques, archivo: 'informe-calorica.pdf' };
});

const vigia = crearVigia(), quieto = document.createElement('canvas');
prepararPruebas({
  fallo,
  alTerminar: abrir,
  bajar,
  async mirarCara(v, fps, sensor) {
    await listo;
    if (!buscarCara) throw noCarga ?? new Error('No se pudo cargar la red.');
    if (!v.videoWidth) return null;
    // Una sola foto para todo: la cámara sigue andando mientras la red busca la cara.
    const W = v.videoWidth, H = v.videoHeight;
    if (quieto.width !== W || quieto.height !== H) { quieto.width = W; quieto.height = H; }
    quieto.getContext('2d').drawImage(v, 0, 0);
    buscarCara.partir(null);
    const r = buscarCara(quieto, W, H, 0);
    return vigia(quieto, r, performance.now() / 1000, fps, sensor);
  },
});

addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('soltar'); });
addEventListener('dragleave', () => document.body.classList.remove('soltar'));
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('soltar'); abrir(e.dataTransfer.files[0]); });
let anchoAntes = 0;
new ResizeObserver(([e]) => {
  // Solo si cambia el ancho: el alto cambia con los propios gráficos.
  if (e.contentRect.width === anchoAntes) return;
  anchoAntes = e.contentRect.width;
  if ($('trabajo').hidden) { if (!$('calorica').hidden) dibujarCalorica(); return; }
  ajustarEncima();
  dibujarGraficos(video.currentTime, true);
  dibujarFijos();
  mostrar(video.currentTime);
}).observe(document.querySelector('main'));

$('version').textContent = VERSION.fecha ? `Versión ${VERSION.commit} · ${VERSION.fecha}` : 'Versión local';
// El aviso de qué es esto sale solo la primera vez.
$('que-es').onclick = () => $('bienvenida').showModal();
$('entendido').onclick = () => $('bienvenida').close();
$('bienvenida').onclose = () => { try { localStorage.setItem('ojo-web-visto', '1'); } catch {} };
try { if (!localStorage.getItem('ojo-web-visto')) $('bienvenida').showModal(); } catch {}
ofrecerInstalar($('instalar'), $('instalar-ya'), $('instalar-como'));
// Solo se recarga en la portada, sin nada abierto ni una calórica a medias.
vigilarVersion(() => $('vacio').hidden || analizando || document.querySelector('dialog[open]') || !$('escenario').hidden || Object.keys(calor).length > 0).catch(console.warn);
