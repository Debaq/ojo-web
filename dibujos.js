// Gráficos. Todos reciben el contexto, el tamaño y el tema: así sirven igual en la pantalla y en el informe.
import { objetivo } from './pruebas.js';
import { CASILLAS, suavizar } from './medidas.js';

export const OSCURO = { OD: '#ff7b72', OI: '#6cb6ff', texto: '#e8edf2', suave: '#a3b0bd', linea: '#35404b', panel: '#1d232a', lenta: '#fff', banda: 'rgb(255 255 255 / .08)', sacudida: 'rgb(246 200 80 / .28)' };
export const CLARO = { OD: '#c8322b', OI: '#1f6fd1', texto: '#14181d', suave: '#55606b', linea: '#d5dbe1', panel: '#fff', lenta: '#14181d', banda: 'rgb(20 24 29 / .07)', sacudida: 'rgb(214 150 0 / .28)' };
export const IZQ = 44, DER = 20, ABAJO = 20;
export const equis = (t, desde, hasta, W) => IZQ + ((t - desde) / (hasta - desde)) * (W - IZQ - DER);
const num = (v, n = 1) => v.toFixed(n).replace('.', ',');

/** Deja un <canvas> listo para dibujar en px de CSS, o null si no se ve. */
export function preparar(cv) {
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W) return null;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  return [g, W, H];
}

const escalon = (tope) => [1, 2, 5, 10, 20, 50, 100].find((p) => tope / p <= 3.2) ?? 200;
function escalaY(g, W, H, tope, tema, unidad) {
  const Y = (v) => (H - ABAJO) / 2 - (v / tope) * ((H - ABAJO) / 2 - 6), paso = escalon(tope);
  Object.assign(g, { font: '12px system-ui', fillStyle: tema.suave, strokeStyle: tema.linea, lineWidth: 1, textAlign: 'right', textBaseline: 'middle' });
  for (let v = -Math.floor(tope / paso) * paso; v <= tope; v += paso) {
    g.beginPath(); g.moveTo(IZQ, Y(v)); g.lineTo(W - 8, Y(v)); g.stroke();
    g.fillText(unidad ? `${v}${unidad}` : Math.abs(v), IZQ - 6, Y(v));
  }
  return Y;
}
function escalaT(g, W, H, desde, hasta) {
  g.textAlign = 'center';
  const cabe = Math.max(3, (W - IZQ - DER) / 55), ps = [1, 2, 5, 10, 20, 30, 60, 120, 300].find((p) => (hasta - desde) / p <= cabe) ?? 600;
  for (let t = Math.ceil(desde / ps) * ps; t <= hasta; t += ps) g.fillText(`${t} s`, equis(t, desde, hasta, W), H - 9);
}
function linea(g, pts, X, Y) {
  let sigue = false;
  g.beginPath();
  for (const p of pts) {
    if (!p || p[1] === null) { sigue = false; continue; } // ojo cerrado o perdido: hueco
    g[sigue ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[1]));
    sigue = true;
  }
  g.stroke();
}

/** Posición del ojo. `serie`: { OD: [[t, grados] | null...], OI }, `golpes`: { OD: latidos, OI }; `tapados`: [[desde, hasta], ...]; `conPunto`: eje del blanco que se dibuja, o nada. */
export function trazado(g, W, H, { serie, golpes, partes = [], tapados = [], conPunto, desde, hasta }, tema) {
  let tope = 10;
  for (const o of ['OD', 'OI']) for (const p of serie[o]) if (p) tope = Math.max(tope, Math.abs(p[1]) * 1.1);
  const Y = escalaY(g, W, H, tope, tema, '°'), X = (t) => equis(t, desde, hasta, W);
  escalaT(g, W, H, desde, hasta);
  // Sacudidas del celular: ahí no se cuentan latidos.
  for (const [a, b] of tapados) if (b > desde && a < hasta) { const x = X(Math.max(a, desde)); g.save(); g.fillStyle = tema.sacudida; g.fillRect(x, 0, X(Math.min(b, hasta)) - x, H - ABAJO); g.restore(); }
  // Partes de la prueba y, si lo hay, el recorrido del punto.
  for (const p of partes) {
    if (p.t0 > desde && p.t0 < hasta) { g.strokeStyle = tema.suave; g.beginPath(); g.moveTo(X(p.t0), 0); g.lineTo(X(p.t0), H - ABAJO); g.stroke(); }
    if (p.nombre && p.t1 > desde && p.t0 < hasta) { g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(p.nombre, X(Math.max(p.t0, desde)) + 5, 3, X(Math.min(p.t1, hasta)) - X(Math.max(p.t0, desde)) - 8); }
    if (conPunto && objetivo(p, p.t0, conPunto) !== null) {
      g.strokeStyle = tema.texto;
      g.setLineDash([4, 4]);
      const v = [];
      for (let t = Math.max(p.t0, desde); t < Math.min(p.t1, hasta); t += 1 / 30) v.push([t, objetivo(p, t, conPunto)]);
      linea(g, v, X, Y);
      g.setLineDash([]);
    }
  }
  g.lineWidth = 1.5;
  for (const o of ['OD', 'OI']) { g.strokeStyle = tema[o]; linea(g, serie[o], X, Y); }
  // Fases lentas halladas, sobre el trazado.
  g.strokeStyle = tema.lenta;
  g.lineWidth = 2;
  for (const o of ['OD', 'OI']) for (const l of golpes[o] ?? []) {
    if (l.t0 < desde || l.t1 > hasta) continue;
    g.beginPath(); g.moveTo(X(l.t0), Y(l.x0)); g.lineTo(X(l.t1), Y(l.x0 + l.lenta * (l.t1 - l.t0))); g.stroke();
  }
}

/** Un punto por latido, su media y la culminación. `pts`: { OD: [[t, °/s con signo]...], OI }. */
export function faseLenta(g, W, H, { pts, cima, desde, hasta, lados }, tema) {
  const todos = [...pts.OD, ...pts.OI], orden = todos.map((p) => Math.abs(p[1])).sort((a, b) => a - b);
  // La escala no la manda un latido suelto.
  const tope = Math.max(10, 1.25 * (orden[Math.floor(0.97 * orden.length)] ?? 0), 1.25 * Math.abs(cima?.valor ?? 0));
  const X = (t) => equis(t, desde, hasta, W);
  if (cima) { g.fillStyle = tema.banda; g.fillRect(X(cima.desde), 0, X(cima.hasta) - X(cima.desde), H - ABAJO); }
  const Y = escalaY(g, W, H, tope, tema, ''), lim = (v) => Math.max(-tope, Math.min(tope, v));
  escalaT(g, W, H, desde, hasta);
  g.textAlign = 'left';
  g.fillText(`hacia ${lados[0]}`, IZQ + 4, 9);
  g.fillText(`hacia ${lados[1]}`, IZQ + 4, H - ABAJO - 9);
  for (const o of ['OD', 'OI']) {
    g.fillStyle = tema[o];
    for (const [t, v] of pts[o]) { g.beginPath(); g.arc(X(t), Y(lim(v)), 2.6, 0, 2 * Math.PI); g.fill(); }
  }
  if (!cima) return;
  const dom = todos.filter((p) => p[1] * cima.valor > 0);
  g.strokeStyle = tema.texto;
  g.lineWidth = 2;
  linea(g, suavizar(dom, desde, hasta), X, (v) => Y(lim(v)));
  Object.assign(g, { font: '600 13px system-ui', fillStyle: tema.texto, textAlign: 'right' });
  g.fillText(`máxima ${num(Math.abs(cima.valor))} °/s`, W - DER, cima.valor > 0 ? 9 : H - ABAJO - 9);
}

/** Latidos superpuestos y el típico encima. `ojos`: { OD: promediar(...), OI }. */
export function latidoTipico(g, W, H, ojos, tema) {
  const hay = ['OD', 'OI'].filter((o) => ojos[o]);
  if (!hay.length) return;
  const ancho = W / hay.length;
  let min = -0.5, max = 0.5;
  for (const o of hay) for (const v of ojos[o].medio) if (v !== null) { min = Math.min(min, v); max = Math.max(max, v); }
  const holgura = 0.35 * (max - min), tope = (max - min) / 2 + holgura, medioY = (max + min) / 2;
  hay.forEach((o, i) => {
    const { eje, curvas, medio } = ojos[o], x0 = i * ancho + 30, x1 = (i + 1) * ancho - 8;
    const X = (t) => x0 + ((t - eje[0]) / (eje.at(-1) - eje[0])) * (x1 - x0), Y = (v) => (H - ABAJO) / 2 - ((v - medioY) / tope) * ((H - ABAJO) / 2 - 4);
    Object.assign(g, { font: '12px system-ui', fillStyle: tema.suave, strokeStyle: tema.linea, lineWidth: 1, textAlign: 'right', textBaseline: 'middle' });
    const paso = escalon(tope);
    for (let v = Math.ceil((medioY - tope) / paso) * paso; v <= medioY + tope; v += paso) { if (Y(v) < 16) continue; g.beginPath(); g.moveTo(x0, Y(v)); g.lineTo(x1, Y(v)); g.stroke(); g.fillText(`${v}°`, x0 - 5, Y(v)); }
    g.beginPath(); g.moveTo(X(0), 0); g.lineTo(X(0), H - ABAJO); g.stroke();
    g.textAlign = 'center';
    g.fillText('fase rápida', Math.min(X(0), x1 - 32), H - 9);
    if (x1 - x0 > 190) g.fillText('fase lenta', X(eje[0] / 2), H - 9);
    g.save();
    g.beginPath(); g.rect(x0, 0, x1 - x0, H - ABAJO); g.clip();
    g.strokeStyle = tema[o];
    g.globalAlpha = Math.max(0.08, Math.min(0.35, 6 / curvas.length));
    for (const c of curvas) linea(g, c.map((v, k) => [eje[k], v]), X, Y);
    g.globalAlpha = 1;
    g.strokeStyle = tema.lenta;
    g.lineWidth = 3;
    linea(g, medio.map((v, k) => [eje[k], v]), X, Y);
    g.restore();
    Object.assign(g, { font: '12px system-ui', fillStyle: tema.suave, textAlign: 'left' });
    g.fillText(`${o === 'OD' ? 'Derecho' : 'Izquierdo'}, ${curvas.length} latidos`, x0 + 6, 9);
  });
}

function flecha(g, x, y, dx, dy, grosor) {
  const l = Math.hypot(dx, dy), u = dx / l, v = dy / l, p = Math.min(l * 0.5, grosor * 3);
  g.lineWidth = grosor;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx - u * p * 0.8, y + dy - v * p * 0.8); g.stroke();
  g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx - u * p - v * p * 0.6, y + dy - v * p + u * p * 0.6); g.lineTo(x + dx - u * p + v * p * 0.6, y + dy - v * p - u * p * 0.6); g.fill();
}

/** Nistagmo en cada posición de la mirada, visto de frente. `celdas`: [{ nombre, x, y, h, v }] con °/s con signo. */
export function mapaMirada(g, W, H, celdas, tema) {
  const u = Math.min(W / 3.3, H / 3.1), mayor = Math.max(5, ...celdas.map((c) => Math.hypot(c.h, c.v)));
  for (const c of celdas) {
    // De frente, la derecha del paciente queda a la izquierda.
    const x = W / 2 - c.x * u * 1.05, y = H / 2 - c.y * u, r = u * 0.45, f = Math.hypot(c.h, c.v);
    Object.assign(g, { strokeStyle: tema.linea, lineWidth: 1, fillStyle: tema.banda });
    g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill(); g.stroke();
    Object.assign(g, { fillStyle: tema.suave, font: '12px system-ui', textAlign: 'center', textBaseline: 'middle' });
    g.fillText(c.nombre, x, y - r * 0.66);
    g.fillStyle = g.strokeStyle = tema.texto;
    if (f) {
      const k = (r * 1.5 * (0.3 + (0.7 * f) / mayor)) / f;
      flecha(g, x + (c.h * k) / 2, y + (c.v * k) / 2, -c.h * k, -c.v * k, 4);
    }
    g.font = f ? '600 13px system-ui' : '12px system-ui';
    g.fillText(f ? `${num(f)} °/s` : 'sin nistagmo', x, y + (f ? r * 0.66 : 0));
  }
}

/** Mariposa: ala izquierda = oído derecho; arriba = late a la derecha. `valor`: { d44, d30, i30, i44 } en °/s. */
export function mariposa(g, W, H, valor, tema) {
  const tope = Math.max(20, ...Object.values(valor).map((v) => 1.12 * v)), cx = W / 2, medio = H / 2, alto = medio - 40, ala = Math.min(W / 2 - 78, alto * 1.7);
  const Y = (v) => medio - (v / tope) * alto, paso = escalon(tope);
  Object.assign(g, { strokeStyle: tema.linea, fillStyle: tema.suave, lineWidth: 1, font: '12px system-ui', textBaseline: 'middle', textAlign: 'center' });
  for (let v = -Math.floor(tope / paso) * paso; v <= tope; v += paso) {
    g.beginPath(); g.moveTo(cx - ala, Y(v)); g.lineTo(cx + ala, Y(v)); g.stroke();
  }
  g.beginPath(); g.moveTo(cx, Y(tope)); g.lineTo(cx, Y(-tope)); g.stroke();
  for (let v = paso; v <= tope; v += paso) for (const s of [1, -1]) {
    const w = g.measureText(v).width + 6;
    g.fillStyle = tema.panel; g.fillRect(cx - w / 2, Y(s * v) - 7, w, 14);
    g.fillStyle = tema.suave; g.fillText(v, cx, Y(s * v));
  }
  g.fillText('late a la derecha', cx, 10);
  g.fillText('late a la izquierda', cx, H - 10);
  for (const oido of ['OD', 'OI']) {
    const lado = oido === 'OD' ? -1 : 1, x = cx + lado * ala, dos = CASILLAS.filter((c) => c.oido === oido);
    const [a, b] = dos.map((c) => (valor[c.id] === undefined ? null : c.dir * valor[c.id]));
    g.strokeStyle = g.fillStyle = tema[oido];
    if (a !== null && b !== null) {
      g.globalAlpha = 0.28;
      g.beginPath(); g.moveTo(cx, medio);
      // Bordes curvos, como un ala.
      g.quadraticCurveTo(cx + lado * ala * 0.45, Y(a * 0.95), x, Y(a));
      g.quadraticCurveTo(cx + lado * ala * 0.72, medio, x, Y(b));
      g.quadraticCurveTo(cx + lado * ala * 0.45, Y(b * 0.95), cx, medio);
      g.fill();
      g.globalAlpha = 1;
    }
    for (const c of dos) {
      if (valor[c.id] === undefined) continue;
      const v = c.dir * valor[c.id], y = Y(v);
      g.strokeStyle = g.fillStyle = tema[oido];
      g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(cx, medio); g.quadraticCurveTo(cx + lado * ala * 0.45, Y(v * 0.95), x, y); g.stroke();
      g.beginPath(); g.arc(x, y, 6, 0, 2 * Math.PI); g.fill();
      g.textAlign = lado < 0 ? 'right' : 'left';
      const dy = Math.abs(y - medio) < 18 ? c.dir * -18 : 0;
      g.fillStyle = tema.texto; g.font = '600 16px system-ui'; g.fillText(num(valor[c.id]), x + lado * 12, y - 8 + dy);
      g.fillStyle = tema.suave; g.font = '12px system-ui'; g.fillText(c.id.slice(1) + ' °C', x + lado * 12, y + 9 + dy);
    }
    g.textAlign = 'center';
    g.fillStyle = tema.suave;
    g.fillText(oido === 'OD' ? 'Oído derecho' : 'Oído izquierdo', cx + lado * ala * 0.8, 10);
  }
}
