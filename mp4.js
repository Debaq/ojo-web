// Lee un MP4/MOV cuadro a cuadro con WebCodecs: no se salta ninguno y cada uno trae su tiempo exacto.
const BLOQUE = 4 << 20;
const texto = (v, p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
const hex = (n) => n.toString(16).padStart(2, '0');

/** Cajas hijas entre `p` y `fin`: { tipo: [[inicio, fin], ...] }. */
function cajas(v, p, fin) {
  const sal = {};
  while (p + 8 <= fin) {
    let n = v.getUint32(p), cab = 8;
    if (n === 1) { n = Number(v.getBigUint64(p + 8)); cab = 16; } else if (n === 0) n = fin - p;
    if (n < cab || p + n > fin) break;
    (sal[texto(v, p + 4)] ??= []).push([p + cab, p + n]);
    p += n;
  }
  return sal;
}

function codec(v, tipo, c) {
  if (tipo === 'avc1' || tipo === 'avc3') {
    const q = c.avcC?.[0];
    return q && { codec: `${tipo}.${hex(v.getUint8(q[0] + 1))}${hex(v.getUint8(q[0] + 2))}${hex(v.getUint8(q[0] + 3))}`, caja: q };
  }
  if (tipo === 'hvc1' || tipo === 'hev1') {
    const q = c.hvcC?.[0];
    if (!q) return null;
    const a = v.getUint8(q[0] + 1);
    let compat = v.getUint32(q[0] + 2), alReves = 0;
    for (let i = 0; i < 32; i++) { alReves = (alReves << 1) | (compat & 1); compat >>>= 1; }
    let s = `${tipo}.${['', 'A', 'B', 'C'][a >> 6]}${a & 31}.${(alReves >>> 0).toString(16)}.${a & 32 ? 'H' : 'L'}${v.getUint8(q[0] + 12)}`;
    let u = 11;
    while (u > 6 && !v.getUint8(q[0] + u)) u--;
    for (let i = 6; i <= u; i++) s += `.${v.getUint8(q[0] + i).toString(16)}`;
    return { codec: s, caja: q };
  }
  return null;
}

// Rango y matriz de color: [rango completo, primarios, transferencia, matriz] según H.273, o null.
// El decodificador supone rango limitado si no se le dice, y entonces aplasta lo oscuro (iris y pupila quedan iguales).
function colorSps(v, [ini, fin]) {
  if (!(v.getUint8(ini + 5) & 31)) return null;
  const n = v.getUint16(ini + 6), b = [];
  for (let i = ini + 8; i < Math.min(ini + 8 + n, fin); i++) {
    const x = v.getUint8(i);
    if (x === 3 && i >= ini + 10 && !v.getUint8(i - 1) && !v.getUint8(i - 2)) continue;
    b.push(x);
  }
  let p = 8;
  const u = (k) => { let r = 0; while (k--) { if (p >= b.length * 8) throw new RangeError(); r = r * 2 + ((b[p >> 3] >> (7 - (p & 7))) & 1); p++; } return r; };
  const ue = () => { let z = 0; while (!u(1)) z++; return 2 ** z - 1 + u(z); };
  const se = () => { const k = ue(); return k & 1 ? (k + 1) / 2 : -k / 2; };
  const perfil = u(8);
  u(16); ue();
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(perfil)) {
    const croma = ue();
    if (croma === 3) u(1);
    ue(); ue(); u(1);
    if (u(1)) for (let i = 0; i < (croma === 3 ? 12 : 8); i++) if (u(1)) {
      for (let j = 0, ult = 8, sig = 8; j < (i < 6 ? 16 : 64); j++) { if (sig) sig = (ult + se() + 256) % 256; ult = sig || ult; }
    }
  }
  ue();
  const orden = ue();
  if (orden === 0) ue();
  else if (orden === 1) { u(1); se(); se(); for (let k = ue(); k > 0; k--) se(); }
  ue(); u(1); ue(); ue();
  if (!u(1)) u(1);
  u(1);
  if (u(1)) { ue(); ue(); ue(); ue(); }
  if (!u(1)) return null;
  if (u(1) && u(8) === 255) u(32);
  if (u(1)) u(1);
  if (!u(1)) return null;
  u(3);
  const completo = u(1) === 1;
  return u(1) ? [completo, u(8), u(8), u(8)] : [completo, 2, 2, 2];
}

function color(v, tipo, c, caja) {
  let q = null;
  for (const [a, b] of c.colr ?? []) if (b - a >= 11 && texto(v, a) === 'nclx') q = [v.getUint8(a + 10) >> 7 === 1, v.getUint16(a + 4), v.getUint16(a + 6), v.getUint16(a + 8)];
  if (!q && tipo.startsWith('avc')) try { q = colorSps(v, caja); } catch { /* SPS raro: queda lo que diga el decodificador */ }
  if (!q?.[0]) return null;
  return {
    fullRange: true,
    primaries: { 5: 'bt470bg', 6: 'smpte170m' }[q[1]] ?? 'bt709',
    transfer: { 6: 'smpte170m', 13: 'iec61966-2-1' }[q[2]] ?? 'bt709',
    matrix: { 5: 'bt470bg', 6: 'smpte170m' }[q[3]] ?? 'bt709',
  };
}

// Cuadros de un MP4 en fragmentos (así graban los navegadores): cada caja `moof` trae los suyos.
async function fragmentos(archivo, p, moov, trex, pista, m) {
  const fijo = (trex ?? []).map(([a]) => a).find((a) => moov.getUint32(a + 4) === pista);
  const deTrex = (i) => (fijo === undefined ? 0 : moov.getUint32(fijo + 8 + 4 * i));
  let dts = 0;
  while (p + 8 <= archivo.size) {
    const c = new DataView(await archivo.slice(p, p + 16).arrayBuffer());
    let n = c.getUint32(0);
    if (n === 1 && c.byteLength === 16) n = Number(c.getBigUint64(8));
    else if (n === 0) n = archivo.size - p;
    if (n < 8) return;
    if (texto(c, 4) === 'moof') {
      const v = new DataView(await archivo.slice(p, p + n).arrayBuffer());
      for (const traf of cajas(v, 8, v.byteLength).traf ?? []) {
        const h = cajas(v, traf[0], traf[1]);
        let q = h.tfhd[0][0];
        const f = v.getUint32(q);
        if (v.getUint32(q + 4) !== pista) continue;
        q += 8;
        let base = p;
        if (f & 1) { base = Number(v.getBigUint64(q)); q += 8; }
        if (f & 2) q += 4;
        const lee = (bit, i) => { if (!(f & bit)) return deTrex(i); q += 4; return v.getUint32(q - 4); };
        const dura = lee(8, 1), largo = lee(16, 2), marcas = lee(32, 3);
        if (h.tfdt) dts = v.getUint8(h.tfdt[0][0]) ? Number(v.getBigUint64(h.tfdt[0][0] + 4)) : v.getUint32(h.tfdt[0][0] + 4);
        let pos = base;
        for (const [r] of h.trun ?? []) {
          const g = v.getUint32(r), cuantos = v.getUint32(r + 4);
          let k = r + 8, primera = null;
          if (g & 1) { pos = base + v.getInt32(k); k += 4; }
          if (g & 4) { primera = v.getUint32(k); k += 4; }
          const campo = (bit, si) => { if (!(g & bit)) return si; k += 4; return v.getUint32(k - 4); };
          for (let i = 0; i < cuantos; i++) {
            const d = campo(0x100, dura), z = campo(0x200, largo), s = campo(0x400, i === 0 && primera !== null ? primera : marcas), o = campo(0x800, 0) | 0;
            m.push({ n: z, clave: !(s & 0x10000), t: dts + o, pos });
            pos += z;
            dts += d;
          }
        }
      }
    }
    p += n;
  }
}

/** Pista de video de `archivo`, o null si no se puede leer así (otro formato, códec sin soporte). */
export async function abrirPista(archivo) {
  if (!('VideoDecoder' in globalThis)) return null;
  let moov = null, tras = 0;
  for (let p = 0; p + 8 <= archivo.size;) {
    const v = new DataView(await archivo.slice(p, p + 16).arrayBuffer());
    let n = v.getUint32(0);
    if (n === 1 && v.byteLength === 16) n = Number(v.getBigUint64(8));
    else if (n === 0) n = archivo.size - p;
    if (n < 8) return null;
    if (texto(v, 4) === 'moov') { moov = new DataView(await archivo.slice(p, p + n).arrayBuffer()); tras = p + n; break; }
    p += n;
  }
  if (!moov) return null;
  const v = moov, hijas = (c) => cajas(v, c[0], c[1]);
  const raiz = hijas([8, v.byteLength]);
  const escalaPeli = raiz.mvhd && v.getUint32(raiz.mvhd[0][0] + (v.getUint8(raiz.mvhd[0][0]) ? 20 : 12));
  for (const trak of raiz.trak ?? []) {
    const t = hijas(trak), mdia = t.mdia && hijas(t.mdia[0]);
    if (!mdia?.hdlr || texto(v, mdia.hdlr[0][0] + 8) !== 'vide') continue;
    const s = hijas(hijas(mdia.minf[0]).stbl[0]);
    const escala = v.getUint32(mdia.mdhd[0][0] + (v.getUint8(mdia.mdhd[0][0]) ? 20 : 12));
    const e = s.stsd[0][0] + 8, tipo = texto(v, e + 4);
    const dentro = cajas(v, e + 86, e + v.getUint32(e)), c = codec(v, tipo, dentro);
    const co = s.stco?.[0] ?? s.co64?.[0];
    if (!c || !co || !s.stsz || !s.stsc || !s.stts) return null;

    // Edición: cuánto se recorta al inicio y cuánto se espera.
    let corte = 0, espera = 0;
    const elst = t.edts && hijas(t.edts[0]).elst?.[0];
    if (elst) {
      const v1 = v.getUint8(elst[0]) === 1;
      for (let i = 0, p = elst[0] + 8; i < v.getUint32(elst[0] + 4); i++, p += v1 ? 20 : 12) {
        const dur = v1 ? Number(v.getBigUint64(p)) : v.getUint32(p), ini = v1 ? Number(v.getBigInt64(p + 8)) : v.getInt32(p + 4);
        if (ini >= 0) { corte = ini / escala; break; }
        espera += dur / escalaPeli;
      }
    }

    const z = s.stsz[0][0], fijo = v.getUint32(z + 4), n = v.getUint32(z + 8);
    const m = Array.from({ length: n }, (_, i) => ({ n: fijo || v.getUint32(z + 12 + 4 * i), clave: !s.stss }));
    if (s.stss) for (let i = 0, p = s.stss[0][0]; i < v.getUint32(p + 4); i++) m[v.getUint32(p + 8 + 4 * i) - 1].clave = true;
    let k = 0, dts = 0;
    for (let i = 0, p = s.stts[0][0]; i < v.getUint32(p + 4); i++) {
      for (let j = v.getUint32(p + 8 + 8 * i), d = v.getUint32(p + 12 + 8 * i); j > 0 && k < n; j--) { m[k++].t = dts; dts += d; }
    }
    if (s.ctts) {
      k = 0;
      for (let i = 0, p = s.ctts[0][0]; i < v.getUint32(p + 4); i++) {
        for (let j = v.getUint32(p + 8 + 8 * i), d = v.getInt32(p + 12 + 8 * i); j > 0 && k < n; j--) m[k++].t += d;
      }
    }
    k = 0;
    const largo = v.getUint32(co[0] + 4), sc = s.stsc[0][0], tramos = v.getUint32(sc + 4);
    for (let i = 0, r = 0; i < largo; i++) {
      while (r + 1 < tramos && v.getUint32(sc + 8 + 12 * (r + 1)) <= i + 1) r++;
      let pos = s.stco ? v.getUint32(co[0] + 8 + 4 * i) : Number(v.getBigUint64(co[0] + 8 + 8 * i));
      for (let j = v.getUint32(sc + 12 + 12 * r); j > 0 && k < n; j--) { m[k].pos = pos; pos += m[k++].n; }
    }

    if (raiz.mvex) await fragmentos(archivo, tras, v, hijas(raiz.mvex[0]).trex, v.getUint32(t.tkhd[0][0] + (v.getUint8(t.tkhd[0][0]) ? 20 : 12)), m);
    if (!m.length) return null;
    for (const x of m) x.t = x.t / escala - corte + espera;

    const mat = t.tkhd[0][0] + (v.getUint8(t.tkhd[0][0]) ? 52 : 40);
    const giro = (Math.round(Math.atan2(v.getInt32(mat + 4), v.getInt32(mat)) / (Math.PI / 2)) + 4) % 4;
    const config = { codec: c.codec, description: new Uint8Array(v.buffer.slice(c.caja[0], c.caja[1])) };
    const colorSpace = color(v, tipo, dentro, c.caja);
    if (colorSpace) config.colorSpace = colorSpace;
    try {
      if (!(await VideoDecoder.isConfigSupported(config)).supported) return null;
    } catch { return null; }
    return { archivo, config, muestras: m, giro, cuadros: m.filter((x) => x.t >= -1e-6).length };
  }
  return null;
}

/** Parte la pista en hasta `n` tramos que se pueden decodificar por separado (cada uno parte en un cuadro clave). */
export function tramos(pista, n) {
  const m = pista.muestras, claves = m.flatMap((x, i) => (x.clave ? [i] : []));
  const sal = [];
  for (let k = 0; k < n; k++) {
    const i = claves[Math.floor((k * claves.length) / n)];
    if (i !== sal.at(-1)?.desde) sal.push({ desde: i });
  }
  sal.forEach((s, k) => {
    s.t0 = k ? m[s.desde].t : 0;
    s.t1 = sal[k + 1] ? m[sal[k + 1].desde].t : Infinity;
    // Tras la clave siguiente puede haber cuadros que se muestran antes que ella: son de este tramo.
    s.hasta = m.length;
    while (s.hasta > s.desde + 1 && m[s.hasta - 1].t >= s.t1) s.hasta--;
  });
  return sal;
}

/**
 * Recorre los cuadros de un tramo en orden. Dibuja cada uno, ya derecho, en `lienzo`
 * (con el tamaño que tenga) y entrega su tiempo en segundos.
 */
export async function* recorrer(pista, lienzo, tramo, minimo = 0) {
  const g = lienzo.getContext('2d', { willReadFrequently: true });
  const cola = [];
  let error = null, avisar = () => {};
  const d = new VideoDecoder({ output: (f) => { cola.push(f); avisar(); }, error: (e) => { error = e; avisar(); } });
  d.ondequeue = () => avisar();
  d.configure(pista.config);
  let bloque = null, base = 0, i = tramo.desde, fin = false, ultimo = -Infinity;
  const trozo = async (x) => {
    if (!bloque || x.pos < base || x.pos + x.n > base + bloque.byteLength) {
      base = x.pos;
      bloque = await pista.archivo.slice(base, base + Math.max(x.n, BLOQUE)).arrayBuffer();
    }
    return new Uint8Array(bloque, x.pos - base, x.n);
  };
  try {
    while (true) {
      while (i < tramo.hasta && d.decodeQueueSize < 6 && cola.length < 4 && !error) {
        const x = pista.muestras[i++];
        d.decode(new EncodedVideoChunk({ type: x.clave ? 'key' : 'delta', timestamp: Math.round(x.t * 1e6), data: await trozo(x) }));
      }
      if (i === tramo.hasta && !fin) { fin = 'vaciando'; d.flush().then(() => { fin = 'listo'; avisar(); }, (e) => { error ??= e; avisar(); }); }
      if (error) throw error;
      const f = cola.shift();
      if (!f) {
        if (fin === 'listo') return;
        await new Promise((r) => { avisar = r; if (cola.length || error || fin === 'listo') r(); else setTimeout(r, 50); });
        continue;
      }
      const t = f.timestamp / 1e6, W = lienzo.width, H = lienzo.height, parado = pista.giro % 2;
      const mio = t >= tramo.t0 - 2e-6 && t < tramo.t1 - 2e-6 && t - ultimo >= minimo;
      if (mio) {
        ultimo = t;
        g.setTransform(1, 0, 0, 1, W / 2, H / 2);
        g.rotate((pista.giro * Math.PI) / 2);
        const w = parado ? H : W, h = parado ? W : H;
        g.drawImage(f, -w / 2, -h / 2, w, h);
      }
      f.close();
      if (mio) yield t;
    }
  } finally {
    for (const f of cola) f.close();
    if (d.state !== 'closed') d.close();
  }
}
