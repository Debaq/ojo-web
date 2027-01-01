// Dibujo de cada prueba: el mismo estímulo que se va a ver, en miniatura.
const DIBUJOS = {
  espontaneo: '<circle cx="48" cy="28" r="7"/><circle cx="48" cy="28" r="16" fill="none" stroke="currentColor" stroke-width="2" opacity=".35"/>',
  mirada: '<circle cx="48" cy="28" r="4"/><path d="M34 28H16m7-7-7 7 7 7M62 28h18m-7-7 7 7-7 7M48 17V5m-6 6 6-6 6 6M48 39v12m-6-6 6 6 6-6" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
  optocinetico: '<g class="corre"><path d="M-14 4h9v48h-9zM4 4h9v48H4zM22 4h9v48h-9zM40 4h9v48h-9zM58 4h9v48h-9zM76 4h9v48h-9zM94 4h9v48h-9z"/></g>',
  pendular: '<path d="M16 28h64" stroke="currentColor" stroke-width="2" opacity=".35"/><circle class="va" cx="48" cy="28" r="7"/>',
  sacadas: '<circle cx="20" cy="28" r="7" opacity=".3"/><circle cx="76" cy="28" r="7" opacity=".3"/><circle class="salta" cx="20" cy="28" r="7"/>',
  calorica: '<path d="M48 28C36 20 24 16 12 16c7 8 7 18 0 27 14 0 26-6 36-15z" fill="var(--od)"/><path d="M48 28C60 14 72 6 84 5c-8 14-8 30 0 46-14-3-26-11-36-23z" fill="var(--oi)"/>',
};
DIBUJOS.cerca = '<path d="M14 28Q48-6 82 28Q48 62 14 28z" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="48" cy="28" r="13" opacity=".45"/><circle cx="48" cy="28" r="6"/>';
const DESDE = { espontaneo: 30, mirada: 13, pendular: 13, sacadas: 12, calorica: 11, cerca: 12 }; // para que todos partan del mismo borde
export function ponerIcono(boton, id) {
  const d = document.createElement('div');
  d.className = 'icono';
  d.innerHTML = `<svg viewBox="${DESDE[id] ?? 0} 0 96 56" fill="currentColor" aria-hidden="true">${DIBUJOS[id]}</svg>`;
  boton.prepend(d);
}
