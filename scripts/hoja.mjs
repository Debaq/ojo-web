// Dibuja web/hoja-calibracion.pdf (A4 horizontal, medidas reales) con los puntos de web/calibrar.js.
import { execFileSync } from 'node:child_process';
import { PUNTOS } from '../web/calibrar.js';
const W = 297, H = 210, t = (x, y, s, txt, extra = '') => `<text x="${x}" y="${y}" font-size="${s}" ${extra}>${txt}</text>`;
const puntos = PUNTOS.map((p) => { const x = W / 2 + p.x, y = H / 2 - p.y; return `<circle cx="${x}" cy="${y}" r="6"/>${t(x, y + 2.3, 6.5, p.n, 'fill="#fff" text-anchor="middle" font-weight="700"')}`; }).join('');
const marcas = Array.from({ length: 11 }, (_, i) => `<path d="M${14 + 10 * i} ${i % 5 ? 189 : 186}V192"/>`).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" font-family="Noto Sans, sans-serif" fill="#000">
<rect width="${W}" height="${H}" fill="#fff"/>
${t(14, 18, 6, 'Hoja de calibración', 'font-weight="700"')}${t(14, 25, 4, 'Movimientos oculares')}
${t(W - 14, 18, 4.2, 'Este lado hacia arriba ↑', 'text-anchor="end"')}${t(W - 14, 25, 4, 'Punto 1 a la altura de los ojos, a 50 cm', 'text-anchor="end"')}
${puntos}
<g stroke="#000" stroke-width=".4" fill="none"><path d="M14 192H114"/>${marcas}</g>
${t(14, 197, 4, 'Esta regla debe medir 10 cm.')}${t(14, 202, 4, 'Imprime al 100 %, sin ajustar a la página.')}
${t(W - 14, 192, 4, 'El celular va apoyado debajo de la hoja,', 'text-anchor="end"')}${t(W - 14, 198, 4, 'con la pantalla hacia el paciente.', 'text-anchor="end"')}
</svg>`;
execFileSync('rsvg-convert', ['-f', 'pdf', '-o', new URL('../web/hoja-calibracion.pdf', import.meta.url).pathname], { input: svg });
