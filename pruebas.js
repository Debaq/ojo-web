// Qué se le muestra al paciente en cada prueba. Todo en grados; h + = derecha del paciente, v + = arriba.
import { partesCalibracion } from './calibrar.js';

const ESPERA_S = 0.8; // inicio de cada parte que no se mide: el ojo recién llega

export const PRUEBAS = {
  espontaneo: { nombre: 'Espontáneo', que: '30 s · con y sin punto', ayuda: 'Primero se mira el punto, que sale junto a la cámara; después desaparece y se sigue mirando al frente.' },
  mirada: { nombre: 'Posiciones de mirada', que: '40 s · centro y cuatro lados', ayuda: 'La cabeza queda quieta. En cada flecha, los ojos miran hacia ese lado, más allá del borde del teléfono.' },
  optocinetico: { nombre: 'Optocinético', que: '32 s · barras a ambos lados', ayuda: 'Se miran las barras al centro de la pantalla, sin elegir una para seguirla hasta el borde.' },
  pendular: { nombre: 'Pendular', que: '28 s · seguir un punto', ayuda: 'Se sigue el punto con los ojos, sin mover la cabeza.' },
  sacadas: { nombre: 'Sacadas', que: '30 s · un punto que salta', ayuda: 'Se mira el punto lo antes posible cada vez que cambia de lugar.' },
  calibracion: { nombre: 'Calibración', aparte: true, ayuda: 'El paciente mira en la hoja el número que se nombra, sin mover la cabeza. El celular va debajo de la hoja.' },
  camara: { nombre: 'Mi cámara', aparte: true, ayuda: 'Hazla tú o alguien sin nistagmo: 12 segundos mirando el punto junto a la cámara, sin moverse, a unos 30 cm y con la luz que usarás.' },
};

/** Partes de una prueba, con sus tiempos en s desde el inicio de la grabación. `medio`: medio ancho de la pantalla en grados. */
export function planear(tipo, { velocidad = 20, medio = 6, hoja } = {}, azar = Math.random) {
  const amplitud = Math.round(Math.min(10, 0.8 * medio) * 10) / 10;
  let partes;
  if (tipo === 'calibracion') partes = partesCalibracion(hoja);
  else if (tipo === 'camara') partes = [{ nombre: 'Mirando el punto', dura: 12, voz: 'Mire el punto sin moverse', dibujo: 'punto' }];
  else if (tipo === 'espontaneo') partes = [
    { nombre: 'Mirando el punto', dura: 15, voz: 'Mire el punto', dibujo: 'punto' },
    { nombre: 'Sin punto', dura: 15, voz: 'Siga mirando al frente', dibujo: 'nada' },
  ];
  else if (tipo === 'mirada') partes = [['Centro', 0, 0, 'Mire el punto'], ['Derecha', 1, 0, 'Mire a su derecha'], ['Izquierda', -1, 0, 'Mire a su izquierda'], ['Arriba', 0, 1, 'Mire hacia arriba'], ['Abajo', 0, -1, 'Mire hacia abajo']]
    .map(([nombre, x, y, voz]) => ({ nombre, dura: 8, voz, dibujo: x || y ? 'flecha' : 'punto', x, y }));
  else if (tipo === 'optocinetico') partes = [
    { nombre: 'Barras a la derecha', dura: 15, voz: 'Mire las barras', dibujo: 'barras', velocidad },
    { dura: 2, dibujo: 'nada' },
    { nombre: 'Barras a la izquierda', dura: 15, dibujo: 'barras', velocidad: -velocidad },
  ];
  else if (tipo === 'pendular') partes = [[0.2, 15], [0.4, 12.5]].map(([hz, dura], i) => ({ nombre: `${String(hz).replace('.', ',')} Hz`, dura, voz: i ? '' : 'Siga el punto', dibujo: 'punto', hz, amplitud }));
  else {
    const pasos = [{ t: 0, x: 0 }];
    let t = 1.5, x = 0;
    while (t < 29) {
      const otros = [-amplitud, -amplitud / 2, 0, amplitud / 2, amplitud].filter((v) => Math.abs(v - x) >= amplitud / 2 - 1e-9 && v !== x);
      x = otros[Math.floor(azar() * otros.length)];
      pasos.push({ t, x });
      t += 1.3 + 0.6 * azar();
    }
    partes = [{ nombre: 'Punto que salta', dura: 30, voz: 'Mire el punto cada vez que salte', dibujo: 'punto', pasos }];
  }
  let t = 0;
  for (const p of partes) { p.t0 = t; t += p.dura; p.t1 = t; }
  return { tipo, nombre: PRUEBAS[tipo].nombre, partes, dura: t };
}

/** Lugar del punto en grados al tiempo `t` de la grabación, o null si la parte no tiene un blanco que seguir. */
export function objetivo(p, t, eje = 'h') {
  if (p.blanco) return p.blanco[eje];
  if (p.hz) return p.amplitud * Math.sin(2 * Math.PI * p.hz * (t - p.t0));
  if (p.pasos) return p.pasos.findLast((s) => p.t0 + s.t <= t)?.x ?? 0;
  return null;
}

const mitad = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
export const deLaParte = (pos, p) => pos.filter(([t]) => t >= p.t0 + ESPERA_S && t <= p.t1);

// Mínimos cuadrados de y = a + b·sen + c·cos, con rechazo de atípicos.
function seno(datos, w) {
  let v = datos, r = null;
  for (let vuelta = 0; vuelta < 4; vuelta++) {
    if (v.length < 20) return null;
    const M = [0, 1, 2].map(() => [0, 0, 0, 0]);
    for (const [t, y] of v) {
      const f = [1, Math.sin(w * t), Math.cos(w * t)];
      for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += f[i] * f[j]; M[i][3] += f[i] * y; }
    }
    for (let i = 0; i < 3; i++) {
      if (Math.abs(M[i][i]) < 1e-9) return null;
      for (let k = 0; k < 3; k++) if (k !== i) { const q = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= q * M[i][j]; }
    }
    r = [0, 1, 2].map((i) => M[i][3] / M[i][i]);
    const resto = ([t, y]) => Math.abs(y - r[0] - r[1] * Math.sin(w * t) - r[2] * Math.cos(w * t));
    const lim = 3 * 1.4826 * mitad(datos.map(resto));
    v = datos.filter((d) => resto(d) <= lim);
  }
  return r;
}

const ATRASO_S = [-0.1, 0.35]; // atraso posible entre el punto y el ojo, contando el de la cámara
const SOBRE_RUIDO = 2; // cuánto debe superar la respuesta a la de otras frecuencias

/** Seguimiento: velocidad del ojo sobre la del punto (las sacadas de alcance no cuentan). 0 si no lo sigue; null si no alcanza a medirse. */
export function gananciaPendular(pos, p) {
  const v = deLaParte(pos, p), vel = [];
  for (let i = 1; i < v.length; i++) { const d = v[i][0] - v[i - 1][0]; if (d > 0 && d < 0.1) vel.push([(v[i][0] + v[i - 1][0]) / 2 - p.t0, (v[i][1] - v[i - 1][1]) / d]); }
  const w = 2 * Math.PI * p.hz, r = seno(vel, w);
  if (!r) return null;
  const a = Math.hypot(r[1], r[2]), atraso = Math.atan2(r[1], r[2]) / w;
  const fondo = Math.max(...[0.4, 1.6, 2.2].map((k) => { const q = seno(vel, k * w); return q ? Math.hypot(q[1], q[2]) : 0; }));
  if (atraso < ATRASO_S[0] || atraso > ATRASO_S[1] || a < SOBRE_RUIDO * fondo) return 0;
  return a / (w * p.amplitud);
}

/** Sacadas: cuánto se movió el ojo por cada grado que saltó el punto, a cada lado. */
export function amplitudSacadas(pos, p) {
  const sal = { mas: [], menos: [] };
  p.pasos.forEach((s, i) => {
    if (!i) return;
    const t = p.t0 + s.t, sig = p.pasos[i + 1] ? p.t0 + p.pasos[i + 1].t : p.t1;
    const en = (a, b) => { const v = pos.filter(([x]) => x >= a && x < b).map((x) => x[1]); return v.length >= 3 ? mitad(v) : null; };
    const antes = en(t - 0.4, t + 0.05), despues = en(t + 0.5, sig), salto = s.x - p.pasos[i - 1].x;
    if (antes !== null && despues !== null) (salto > 0 ? sal.mas : sal.menos).push((despues - antes) / salto);
  });
  // Si la mayoría de los saltos no tuvo una respuesta parecida, no estaba siguiendo el punto.
  const sigue = (v) => v.filter((x) => x > 0.3 && x < 1.8).length >= 0.6 * v.length;
  const r = (v) => (v.length >= 3 ? { valor: sigue(v) ? mitad(v) : 0, n: v.length } : null);
  return { mas: r(sal.mas), menos: r(sal.menos) };
}
