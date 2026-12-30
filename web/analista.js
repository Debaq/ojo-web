// Un hilo de análisis: decodifica un tramo del video y busca los ojos en cada cuadro.
import { cargarRed, nuevoLienzo } from './red.js';
import { cargarCara } from './cara.js';
import { recorrer } from './mp4.js';

const redes = Promise.all([cargarRed().catch(() => null), cargarCara()]);
let vigente = 0;

onmessage = async ({ data: d }) => {
  if (d.cancelar) { vigente = d.id; return; }
  vigente = d.id;
  try {
    const [buscar, cara] = await redes;
    const lienzo = nuevoLienzo(d.W, d.H), sal = [], previo = {};
    let n = 0, vistos = 0;
    cara.partir(d.semilla);
    for await (const t of recorrer(d.pista, lienzo, d.tramo, d.minimo)) {
      if (vigente !== d.id) return;
      const m = { t, OD: null, OI: null };
      if (d.modo === 'cara') Object.assign(m, cara(lienzo, d.W, d.H, t, true));
      else for (const z of d.zonas) m[z.ojo] = previo[z.ojo] = buscar(lienzo, z, previo[z.ojo]);
      sal.push(m);
      if (m.OD || m.OI) vistos++;
      if (++n % 8 === 0) { postMessage({ id: d.id, avance: 8, vistos }); vistos = 0; }
    }
    postMessage({ id: d.id, avance: n % 8, vistos, muestras: sal });
  } catch (e) {
    postMessage({ id: d.id, error: e.message || String(e) });
  }
};
