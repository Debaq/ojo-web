import { cargarRed, nuevoLienzo } from './red.js';
import { cargarCara } from './cara.js';
import { afinar } from './fino.js';
import { abrirPista, tramos } from './mp4.js';
import { latidos, resumir } from './nistagmo.js';
import { amplitudSacadas, deLaParte, gananciaPendular, objetivo } from './pruebas.js';
import { prepararPruebas } from './grabar.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), encima = $('encima');
const COLOR = { OD: '#ff7b72', OI: '#6cb6ff' };
const IRIS_MM = 11.7 / 2; // radio del iris
const GIRO_MM = 10.5; // del centro de giro del ojo al plano del iris
const PAGINA_S = 15; // ventana de los gráficos en videos largos
const ARRASTRE = 0.2; // fase lenta mínima de un eje respecto del eje mayor
const IZQ = 40, DER = 20; // márgenes de los gráficos

let buscar = null, buscarCara = null;
let zonas = [];
let marcada = null; // zona dibujada a mano
let muestras = []; // { t, OD: {x, y, r} | null, OI: ... } en orden de tiempo
let centro = {}; // posición y radio de referencia por ojo
let golpes = {}; // latidos por ojo y eje: golpes.OD.h
let url = null, pista = null, marcando = false, inicio = null;
let analizando = 0; // número del análisis en curso; 0 = ninguno
let ultimo = 0, perdidos = 0;
let prueba = null; // la prueba grabada con la app: partes y tiempos del estímulo
let grabado = null; // archivo de esa grabación
let ventana = null; // tramo de tiempo dibujado en los gráficos

function fallo(e) {
  console.error(e);
  $('error').textContent = e.message || String(e);
  $('error').hidden = false;
}
addEventListener('error', (e) => { if (e.error) fallo(e.error); });
addEventListener('unhandledrejection', (e) => fallo(e.reason));

const listo = Promise.all([cargarRed().catch(() => null), cargarCara()]).then(([a, b]) => {
  buscar = a;
  buscarCara = b;
  // Sin los pesos del modo máscara queda solo el de cara.
  if (!a) for (const o of $('modo').options) o.disabled = o.value !== 'cara';
}).catch(fallo);
const HILOS = Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1));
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
}

/** Posición en grados aproximados: h + = derecha del paciente, v + = arriba. */
function grados(i, o) {
  const c = centro[o];
  if (!i || !c) return null;
  const g = (px) => (Math.asin(Math.max(-1, Math.min(1, ((px / c.r) * IRIS_MM) / GIRO_MM))) * 180) / Math.PI;
  const p = lugar(i);
  return { h: g(c.x - p.x), v: g(c.y - p.y) };
}

const EJES = { h: ['horizontal', 'derecha', 'izquierda'], v: ['vertical', 'arriba', 'abajo'] };
const num = (v, n) => v.toFixed(n).replace('.', ',');
const crear = (tipo, texto, clase) => Object.assign(document.createElement(tipo), { textContent: texto ?? '', className: clase ?? '' });

// Latidos de cada ojo y eje, la conclusión y la tabla.
function analizar() {
  const filas = [];
  let hallazgos = [];
  golpes = {};
  for (const eje of ['h', 'v']) {
    const [nombre, mas, menos] = EJES[eje], vistos = [];
    for (const { ojo: o } of zonas) {
      const pos = muestras.map((m) => [m.t, grados(m[o], o)]).filter((p) => p[1]);
      const l = ((golpes[o] ??= {})[eje] = latidos(pos.map(([t, p]) => [t, p[eje]])));
      const r = resumir(l);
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
      hallazgos.push([`Nistagmo ${nombre} hacia ${eje === 'h' ? 'la ' : ''}${g[0].dir > 0 ? mas : menos}${solo}`, `${num(media('hz'), 1)} Hz`, `${num(media('lenta'), 1)} °/s`, Math.round(media('latidos')), media('lenta')]);
    }
  }
  // Un movimiento grande en un eje arrastra un poco el otro: eso queda solo en la tabla.
  const mayor = Math.max(...hallazgos.map((x) => x[4]));
  hallazgos = hallazgos.filter((x) => x[4] >= ARRASTRE * mayor);
  $('nistagmo').replaceChildren(...filas);
  $('resultado').replaceChildren(...(hallazgos.length ? hallazgos : [['No se detectó nistagmo']]).map(([titulo, ...datos]) => {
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

/** Resultado de una prueba grabada con la app: una fila por parte. */
function analizarPrueba() {
  const filas = [], detalle = [], notas = [], lentas = [];
  golpes = { OD: { h: [], v: [] }, OI: { h: [], v: [] } };
  const pos = Object.fromEntries(zonas.map(({ ojo: o }) => [o, muestras.map((m) => [m.t, grados(m[o], o)]).filter((x) => x[1])]));
  const eje = (o, e) => pos[o].map(([t, p]) => [t, p[e]]);
  const media = (v) => { const u = v.filter((x) => x !== null && x !== undefined); return u.length ? u.reduce((a, b) => a + b, 0) / u.length : null; };
  const pct = (v) => (v === null ? 'no se pudo medir' : v ? `${Math.round(100 * v)} %` : 'no sigue el punto');
  const { tipo } = prueba;
  let cabeza;
  if (tipo === 'pendular') {
    cabeza = ['Vaivén', 'Velocidad máxima del punto', 'Ganancia'];
    // Promedio de los dos ojos: con la cámara del teléfono, uno solo trae demasiado ruido.
    const ambos = muestras.map((m) => [m.t, media([grados(m.OD, 'OD')?.h, grados(m.OI, 'OI')?.h]), m.OD && m.OI]).filter((x) => x[2]);
    for (const p of prueba.partes) {
      const g = gananciaPendular(ambos, p);
      filas.push([p.nombre, `${num(2 * Math.PI * p.hz * p.amplitud, 0)} °/s`, g === null ? 'no se pudo medir' : g ? num(g, 2) : 'no sigue el punto']);
    }
    notas.push('Ganancia: velocidad del ojo sobre la del punto. 1 es seguimiento completo.');
  } else if (tipo === 'sacadas') {
    cabeza = ['Sacadas', 'Amplitud alcanzada', 'Derecho', 'Izquierdo', 'Medidas'];
    const r = ['OD', 'OI'].map((o) => amplitudSacadas(eje(o, 'h'), prueba.partes[0]));
    for (const [k, nombre] of [['mas', 'Hacia la derecha'], ['menos', 'Hacia la izquierda']]) {
      const [a, b] = r.map((x) => x[k]?.valor ?? null);
      filas.push([nombre, pct(a === 0 || b === 0 ? 0 : media([a, b])), pct(a), pct(b), String(Math.max(r[0][k]?.n ?? 0, r[1][k]?.n ?? 0))]);
    }
    notas.push('Cuánto se movió el ojo respecto de lo que saltó el punto, medio segundo después. La latencia no se informa: la cámara del teléfono no da el tiempo exacto.');
  } else {
    const okn = tipo === 'optocinetico';
    cabeza = ['Parte', 'Nistagmo hacia', 'Fase lenta', 'Frecuencia', 'Latidos', ...(okn ? ['Ganancia'] : [])];
    for (const p of prueba.partes.filter((x) => x.nombre)) {
      const hallados = [];
      for (const e of okn ? ['h'] : ['h', 'v']) {
        const [nombre, mas, menos] = EJES[e], vistos = [];
        for (const { ojo: o } of zonas) {
          const l = latidos(deLaParte(eje(o, e), p)), r = resumir(l);
          if (r) { vistos.push(r); golpes[o][e].push(...l); }
          detalle.push([o, `${p.nombre}, ${nombre}`, ...(r ? [r.dir > 0 ? mas : menos, `${num(r.hz, 1)} Hz`, `${num(r.lenta, 1)} °/s`, String(r.latidos)] : ['sin nistagmo detectado', '', '', ''])]);
        }
        if (!vistos.length || vistos.some((r) => r.dir !== vistos[0].dir)) continue;
        const m = (k) => media(vistos.map((r) => r[k]));
        hallados.push({ hacia: vistos[0].dir > 0 ? mas : menos, dir: vistos[0].dir, lenta: m('lenta'), hz: m('hz'), latidos: Math.round(m('latidos')), uno: vistos.length < zonas.length });
      }
      const mayor = Math.max(...hallados.map((x) => x.lenta));
      const quedan = hallados.filter((x) => x.lenta >= ARRASTRE * mayor);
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
  const tabla = crear('table'), thead = crear('thead'), tbody = crear('tbody'), tr = crear('tr');
  tr.append(...cabeza.map((c) => crear('th', c)));
  thead.append(tr);
  for (const f of filas) { const x = crear('tr'); x.append(...f.map((c) => crear('td', c))); tbody.append(x); }
  tabla.append(thead, tbody);
  const marco = crear('div', '', 'desliza');
  marco.append(tabla);
  $('resultado').replaceChildren(crear('strong', prueba.nombre, 'nombre-prueba'), marco, ...notas.map((n) => crear('p', n, 'suave')));
  $('nistagmo').replaceChildren(...detalle.map(([o, ...c]) => { const x = crear('tr'); x.append(crear('td', o === 'OD' ? 'Derecho' : 'Izquierdo', o.toLowerCase()), ...c.map((k) => crear('td', k))); return x; }));
  $('tabla-detalle').hidden = !detalle.length;
  ponerEstado();
}

function ponerEstado() {
  const con = zonas.map((z) => `${z.ojo} ${Math.round((100 * muestras.filter((m) => m[z.ojo]).length) / muestras.length)} %`).join(' · ');
  $('estado').textContent = `${muestras.length}${pista ? ` de ${pista.cuadros}` : ''} cuadros · iris visible: ${con}${perdidos ? ` · ${perdidos} saltados` : ''}`;
}

const equis = (t, desde, hasta, W) => IZQ + ((t - desde) / (hasta - desde)) * (W - IZQ - DER);

// Gráficos: todo el video si es corto; si no, la página donde va la reproducción.
function dibujarGraficos(t, forzar) {
  const ini = muestras[0]?.t ?? 0, fin = Math.max(muestras.at(-1)?.t ?? 1, ini + 1);
  const pag = Math.floor((Math.min(t, fin) - ini) / PAGINA_S);
  const v = fin - ini <= 1.4 * PAGINA_S ? [ini, fin] : [ini + pag * PAGINA_S, ini + (pag + 1) * PAGINA_S];
  if (forzar || !ventana || v[0] !== ventana[0] || v[1] !== ventana[1]) {
    ventana = v;
    const ver = muestras.filter((m) => m.t >= v[0] && m.t <= v[1]);
    grafico($('gh'), 'h', ver, v[0], v[1]);
    grafico($('gv'), 'v', ver, v[0], v[1]);
  }
  for (const c of document.querySelectorAll('.cursor')) {
    c.hidden = !muestras.length;
    c.style.transform = `translateX(${equis(Math.min(Math.max(t, v[0]), v[1]), v[0], v[1], c.parentNode.clientWidth)}px)`;
  }
}
for (const marco of document.querySelectorAll('.marco')) {
  const ir = (e) => {
    if (!muestras.length || analizando) return;
    const c = marco.getBoundingClientRect(), f = (e.clientX - c.left - IZQ) / (c.width - IZQ - DER);
    video.currentTime = ventana[0] + Math.min(1, Math.max(0, f)) * (ventana[1] - ventana[0]);
  };
  marco.onpointerdown = (e) => { marco.setPointerCapture(e.pointerId); ir(e); };
  marco.onpointermove = (e) => { if (e.buttons) ir(e); };
}

function grafico(cv, eje, ver, desde, hasta) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W) return;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const serie = { OD: [], OI: [] };
  let tope = 10;
  for (const m of ver) for (const o of ['OD', 'OI']) {
    const p = grados(m[o], o);
    serie[o].push(p && [m.t, p[eje]]);
    if (p) tope = Math.max(tope, Math.abs(p[eje]) * 1.1);
  }
  const aba = 20, X = (t) => equis(t, desde, hasta, W), Y = (v) => (H - aba) / 2 - (v / tope) * ((H - aba) / 2 - 6);
  g.font = '12px system-ui';
  g.fillStyle = '#a3b0bd';
  g.strokeStyle = '#35404b';
  g.lineWidth = 1;
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  const paso = tope > 40 ? 20 : tope > 15 ? 10 : 5;
  for (let v = -Math.floor(tope / paso) * paso; v <= tope; v += paso) {
    g.beginPath(); g.moveTo(IZQ, Y(v)); g.lineTo(W - 8, Y(v)); g.stroke();
    g.fillText(`${v}°`, IZQ - 6, Y(v));
  }
  g.textAlign = 'center';
  const ps = [1, 2, 5, 10, 30, 60, 300].find((p) => (hasta - desde) / p <= 12) ?? 600;
  for (let t = Math.ceil(desde / ps) * ps; t <= hasta; t += ps) g.fillText(`${t} s`, X(t), H - 9);
  // Partes de la prueba y, si lo hay, el recorrido del punto.
  for (const p of prueba?.partes ?? []) {
    if (p.t0 > desde && p.t0 < hasta) { g.strokeStyle = '#6b7785'; g.beginPath(); g.moveTo(X(p.t0), 0); g.lineTo(X(p.t0), H - aba); g.stroke(); }
    if (p.nombre && p.t1 > desde && p.t0 < hasta) { g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(p.nombre, X(Math.max(p.t0, desde)) + 5, 3, X(Math.min(p.t1, hasta)) - X(Math.max(p.t0, desde)) - 8); }
    if (eje === 'h' && objetivo(p, p.t0) !== null) {
      g.strokeStyle = '#e8edf2';
      g.setLineDash([4, 4]);
      g.beginPath();
      for (let t = Math.max(p.t0, desde), n = 0; t < Math.min(p.t1, hasta); t += 1 / 30, n++) g[n ? 'lineTo' : 'moveTo'](X(t), Y(objetivo(p, t)));
      g.stroke();
      g.setLineDash([]);
    }
  }
  // Fases lentas halladas, en blanco sobre el trazado.
  const lentas = () => {
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (const o of ['OD', 'OI']) for (const l of golpes[o]?.[eje] ?? []) {
      if (l.t0 < desde || l.t1 > hasta) continue;
      g.beginPath();
      g.moveTo(X(l.t0), Y(l.x0));
      g.lineTo(X(l.t1), Y(l.x0 + l.lenta * (l.t1 - l.t0)));
      g.stroke();
    }
  };
  g.lineWidth = 1.5;
  for (const o of ['OD', 'OI']) {
    g.strokeStyle = COLOR[o];
    g.beginPath();
    let sigue = false;
    for (const p of serie[o]) {
      if (!p) { sigue = false; continue; } // ojo cerrado o perdido: hueco
      if (sigue) g.lineTo(X(p[0]), Y(p[1])); else g.moveTo(X(p[0]), Y(p[1]));
      sigue = true;
    }
    g.stroke();
  }
  lentas();
}

// Muestra más cercana al tiempo t.
function muestraEn(t) {
  let a = 0, b = muestras.length - 1;
  while (a < b) { const m = (a + b) >> 1; if (muestras[m].t < t) a = m + 1; else b = m; }
  return a && t - muestras[a - 1].t < muestras[a].t - t ? muestras[a - 1] : muestras[a];
}

function mostrar(t) {
  if (analizando || !muestras.length) return;
  pintar(muestraEn(t));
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
  let sig = 0, hechos = 0, vistos = 0, faltan = cola.length;
  return new Promise((bien, mal) => {
    const dar = (h) => {
      if (sig >= cola.length) return;
      h.parte = orden[sig++];
      h.postMessage({ id, pista, tramo: cola[h.parte], W: video.videoWidth, H: video.videoHeight, modo: modo(), zonas, semilla });
    };
    for (const h of hilos) {
      h.onerror = (e) => mal(new Error(e.message || 'Falló un hilo de análisis'));
      h.onmessage = ({ data: d }) => {
        if (d.id !== id) return;
        if (analizando !== id) return bien(null);
        if (d.error) return mal(new Error(d.error));
        hechos += d.avance;
        vistos += d.vistos;
        if (buscar && !prueba && semilla && modo() === 'cara' && hechos >= 200 && vistos < 0.2 * hechos) {
          for (const x of hilos) x.postMessage({ cancelar: true, id: 0 });
          return bien('no es cara');
        }
        avance(hechos / pista.cuadros);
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
  $('estado').textContent = '';
  $('jugar').disabled = $('guardar').disabled = true;
  pintar(null);
  dibujarGraficos(0, true);
  avance(0);
  $('espera').hidden = false;
  try {
    const m = await (pista ? repartir(id, semilla) : alVuelo(id));
    if (!m || analizando !== id) return;
    const noEsCara = m === 'no es cara';
    muestras = noEsCara ? [] : m;
    analizando = 0;
    // Se tomó por cara algo que no lo era: se prueba como máscara.
    if (noEsCara || (buscar && !prueba && semilla && modo() === 'cara' && muestras.filter((x) => x.OD || x.OI).length < 0.2 * muestras.length)) {
      $('modo').value = 'dos';
      $('ayuda').textContent = 'No se ve una cara completa: se busca un ojo en cada mitad.';
      ponerZonas();
      return void procesar();
    }
    if (!muestras.length) throw new Error('No se pudo leer ningún cuadro del video.');
    if (modo() === 'cara') afinar(muestras);
    centrar();
    if (prueba) analizarPrueba(); else analizar();
    $('jugar').disabled = $('guardar').disabled = false;
    video.currentTime = 0;
    dibujarGraficos(0, true);
    pintar(muestras[0]);
    video.playbackRate = +$('velocidad').value;
    video.play().catch(() => {});
  } catch (e) {
    if (analizando === id || !analizando) { analizando = 0; fallo(e); }
  } finally {
    if (!analizando) $('espera').hidden = true;
  }
}

function detener() {
  if (analizando) for (const h of hilos ?? []) h.postMessage({ cancelar: true, id: 0 });
  analizando = 0;
  video.pause();
  video.playbackRate = 1;
  if (video.currentTime) video.currentTime = 0;
}

async function abrir(archivo, hecha = null) {
  if (!archivo) return;
  prueba = hecha;
  grabado = hecha && archivo;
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
  video.src = url;
}

video.addEventListener('loadeddata', async () => {
  await listo;
  if (!buscarCara) return;
  ajustarEncima();
  // En `loadeddata` el cuadro puede no estar pintado aún.
  const g = nuevoLienzo(8, 8).getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 50));
    g.drawImage(video, 0, 0, 8, 8);
    if (g.getImageData(0, 0, 8, 8).data.some((v, k) => k % 4 < 3 && v > 20)) break;
  }
  // Sin cara a la vista (máscara, primer plano): cada mitad del cuadro es un ojo.
  buscarCara.partir(null);
  const hay = prueba || buscarCara(video, video.videoWidth, video.videoHeight, 0);
  if (!hay && !buscar) { $('espera').hidden = true; return fallo(new Error('No se ve una cara completa. Esta versión solo analiza videos donde se vea toda la cara.')); }
  $('modo').value = hay ? 'cara' : 'dos';
  $('ayuda').textContent = hay ? '' : 'No se ve una cara completa: se busca un ojo en cada mitad.';
  ponerZonas();
  procesar(buscarCara.zona());
});
video.addEventListener('error', () => { if (video.src) fallo(new Error('Este navegador no puede leer ese video. Prueba con MP4 (H.264) o WebM.')); });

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
function bajar(b, nombre) {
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
  $('trabajo').hidden = $('inicio').hidden = true;
  $('vacio').hidden = false;
};

prepararPruebas({
  fallo,
  alTerminar: abrir,
  async mirarCara(v) {
    await listo;
    if (!buscarCara || !v.videoWidth) return false;
    buscarCara.partir(null);
    const r = buscarCara(v, v.videoWidth, v.videoHeight, 0);
    return Boolean(r?.OD && r.OI);
  },
});

addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('soltar'); });
addEventListener('dragleave', () => document.body.classList.remove('soltar'));
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('soltar'); abrir(e.dataTransfer.files[0]); });
new ResizeObserver(() => { ajustarEncima(); dibujarGraficos(video.currentTime, true); mostrar(video.currentTime); }).observe($('trabajo'));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
