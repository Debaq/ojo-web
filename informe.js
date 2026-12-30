// Informe de una página: se dibuja en un lienzo A4 y se guarda como PDF.
import { CLARO } from './dibujos.js';

const ANCHO = 794, ALTO = 1123, NITIDEZ = 2.5, BORDE = 48; // A4 a 96 px por pulgada

/** PDF de una página con una imagen JPEG a hoja completa. */
export function pdfDeJpeg(jpeg, w, h) {
  const enc = new TextEncoder(), partes = [], pos = [];
  let n = 0;
  const poner = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); n += b.length; };
  const objeto = (i, x) => { pos[i] = n; poner(`${i} 0 obj\n`); for (const y of [x].flat()) poner(y); poner('\nendobj\n'); };
  const hoja = 'q 595.28 0 0 841.89 0 0 cm /I Do Q';
  poner('%PDF-1.4\n');
  objeto(1, '<</Type/Catalog/Pages 2 0 R>>');
  objeto(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>');
  objeto(3, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I 5 0 R>>>>/Contents 4 0 R>>');
  objeto(4, `<</Length ${hoja.length}>>stream\n${hoja}\nendstream`);
  objeto(5, [`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`, jpeg, '\nendstream']);
  const xref = n;
  poner(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((i) => `${String(pos[i]).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(partes, { type: 'application/pdf' });
}

/**
 * `bloques`: [{ titulo, alto, dibujo(g, W, H, tema) } | { grande, datos } | { tabla: [[...]...] } | { texto }].
 * Devuelve el PDF y el lienzo. Si no caben, los gráficos se achican en proporción.
 */
export async function hacerInforme({ titulo, paciente, notas, bloques }) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(ANCHO * NITIDEZ);
  cv.height = Math.round(ALTO * NITIDEZ);
  const g = cv.getContext('2d'), W = ANCHO - 2 * BORDE;
  const letra = (f, color, x = 'left') => Object.assign(g, { font: `${f} system-ui`, fillStyle: color, textAlign: x, textBaseline: 'top' });
  const parrafo = (texto, y, f, alto, color, pintar) => {
    letra(f, color);
    let fila = '';
    for (const p of texto.split(/\s+/)) {
      if (fila && g.measureText(`${fila} ${p}`).width > W) { if (pintar) g.fillText(fila, BORDE, y); y += alto; fila = p; } else fila = fila ? `${fila} ${p}` : p;
    }
    if (pintar && fila) g.fillText(fila, BORDE, y);
    return fila ? y + alto : y;
  };
  const armar = (escala, pintar) => {
    g.setTransform(NITIDEZ, 0, 0, NITIDEZ, 0, 0);
    if (pintar) {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, ANCHO, ALTO);
      letra('600 22px', CLARO.texto);
      g.fillText(titulo, BORDE, BORDE - 8);
      letra('13px', CLARO.suave, 'right');
      g.fillText(new Date().toLocaleDateString('es', { dateStyle: 'long' }), ANCHO - BORDE, BORDE - 2);
    }
    let y = BORDE + 26;
    if (paciente) y = parrafo(`Paciente: ${paciente}`, y, '14px', 20, CLARO.texto, pintar);
    y += 8;
    for (const b of bloques) {
      if (b.grande) {
        y = parrafo(b.grande, y, '600 17px', 23, CLARO.texto, pintar);
        if (b.datos) y = parrafo(b.datos, y, '14px', 20, CLARO.texto, pintar);
        y += 8;
      } else if (b.texto) y = parrafo(b.texto, y, '12px', 17, CLARO.suave, pintar) + 6;
      else if (b.tabla) {
        const n = b.tabla[0].length, x = (i) => BORDE + (i ? W * (0.28 + (0.72 * (i - 1)) / (n - 1)) : 0), ancho = (i) => (i ? (W * 0.72) / (n - 1) : W * 0.28) - 8;
        b.tabla.forEach((f, k) => {
          if (pintar) {
            letra('12px', k ? CLARO.texto : CLARO.suave);
            f.forEach((c, i) => g.fillText(c, x(i), y + 4, ancho(i)));
            g.fillStyle = CLARO.linea;
            g.fillRect(BORDE, y + 21, W, 1);
          }
          y += 22;
        });
        y += 10;
      } else {
        if (pintar) { letra('600 13px', CLARO.texto); g.fillText(b.titulo, BORDE, y); }
        y += 20;
        const alto = b.alto * escala;
        if (pintar) { g.save(); g.translate(BORDE, y); b.dibujo(g, W, alto, CLARO); g.restore(); }
        y += alto + 12;
      }
    }
    if (notas) y = parrafo(`Observaciones: ${notas}`, y, '13px', 18, CLARO.texto, pintar);
    return y;
  };
  const tope = ALTO - 58, fijo = armar(0, false), alto = armar(1, false);
  armar(Math.min(1, Math.max(0.35, (tope - fijo) / (alto - fijo || 1))), true);
  letra('11px', CLARO.suave);
  g.fillText('Grados aproximados, calculados con el tamaño del iris y sin calibración. Análisis hecho en el equipo con ojo-web.', BORDE, ALTO - 38);
  const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92));
  return pdfDeJpeg(new Uint8Array(await b.arrayBuffer()), cv.width, cv.height);
}
