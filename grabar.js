// Pruebas con la cámara: muestra el estímulo a pantalla completa y graba los ojos al mismo tiempo.
import { PRUEBAS, planear, objetivo } from './pruebas.js';
import { ponerIcono } from './iconos.js';

const $ = (id) => document.getElementById(id);
const FORMATOS = ['video/mp4;codecs=avc1.64002A', 'video/mp4;codecs=avc1.42E02A', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'];
const BARRA_GRADOS = 2.5; // ancho de cada barra
const cuando = (ms) => new Promise((r) => setTimeout(r, ms));

/** `mirarCara(video)` dice si se ven los dos ojos; `alTerminar(video, prueba)` recibe la grabación. */
export function prepararPruebas({ mirarCara, alTerminar, fallo, bajar }) {
  let tipo = null, camara = null, corriendo = null, vigilante = 0, turno = 0;
  const previa = $('previa'), lienzo = $('estimulo'), escenario = $('escenario');

  // En teléfonos el px de CSS mide cerca de 1/160 de pulgada; en monitores, 1/96.
  const anchoMm = $('ancho-mm'), distancia = $('distancia');
  const mmPorPx = matchMedia('(pointer: coarse)').matches ? 25.4 / 160 : 25.4 / 96;
  anchoMm.placeholder = 'automático';
  const pxPorGrado = () => {
    const mm = +anchoMm.value > 20 ? +anchoMm.value / innerWidth : mmPorPx;
    return (Math.tan(Math.PI / 180) * +distancia.value * 10) / mm;
  };

  for (const [id, p] of Object.entries(PRUEBAS)) {
    if (p.aparte) continue;
    const b = document.createElement('button');
    b.className = 'prueba';
    b.append(Object.assign(document.createElement('strong'), { textContent: p.nombre }), Object.assign(document.createElement('span'), { textContent: p.que }));
    b.onclick = () => abrir(id);
    ponerIcono(b, id);
    $('lista-pruebas').insertBefore(b, $('ir-calorica'));
  }
  ponerIcono($('ir-calorica'), 'calorica');

  async function abrir(id) {
    cerrar();
    const mio = turno;
    tipo = id;
    $('error').hidden = true;
    $('preparar-nombre').textContent = PRUEBAS[id].nombre;
    $('preparar-ayuda').textContent = PRUEBAS[id].ayuda;
    $('ajuste-velocidad').hidden = id !== 'optocinetico';
    $('ajuste-distancia').hidden = $('ajuste-ancho').hidden = id === 'calibracion';
    $('empezar').disabled = true;
    $('cara-estado').textContent = 'Abriendo la cámara…';
    $('preparar').showModal();
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Este navegador no permite grabar con la cámara. La página debe abrirse con https.');
      const c = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
      if (mio !== turno) return void c.getTracks().forEach((t) => t.stop());
      camara = c;
      previa.srcObject = c;
      await previa.play();
      vigilar(mio);
    } catch (e) {
      if (mio !== turno) return;
      cerrar();
      fallo(e.name === 'NotAllowedError' ? new Error('Falta el permiso para usar la cámara. Actívalo en el navegador y prueba otra vez.') : e.name === 'NotFoundError' ? new Error('Este equipo no tiene cámara.') : e);
    }
  }

  async function vigilar(mio) {
    while (mio === turno && camara && !corriendo) {
      let ok;
      try { ok = await mirarCara(previa); } catch (e) {
        if (mio === turno) { cerrar(); fallo(e); }
        return;
      }
      if (mio !== turno || corriendo) return;
      const fps = Math.round(camara.getVideoTracks()[0].getSettings().frameRate || 0);
      $('cara-estado').textContent = ok ? `Ojos a la vista${fps ? ` · ${fps} cuadros por segundo` : ''}` : 'No se ven los dos ojos. Acerca el teléfono o busca más luz.';
      $('cara-estado').classList.toggle('bien', ok);
      $('empezar').disabled = !ok;
      await new Promise((r) => { vigilante = setTimeout(r, 400); });
    }
  }

  function cerrar() {
    turno++;
    clearTimeout(vigilante);
    corriendo?.cancelar();
    corriendo = null;
    camara?.getTracks().forEach((t) => t.stop());
    camara = null;
    previa.srcObject = null;
    escenario.hidden = true;
    if ($('preparar').open) $('preparar').close();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  function dibujar(p, t) {
    const dpr = devicePixelRatio || 1, W = innerWidth, H = innerHeight, k = pxPorGrado();
    if (lienzo.width !== Math.round(W * dpr) || lienzo.height !== Math.round(H * dpr)) { lienzo.width = Math.round(W * dpr); lienzo.height = Math.round(H * dpr); }
    const g = lienzo.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Fondo claro: también ilumina la cara.
    g.fillStyle = '#f2f2f2';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#000';
    if (p.dibujo === 'barras') {
      const b = BARRA_GRADOS * k, corre = (((p.velocidad * (t - p.t0) * k) % (2 * b)) + 2 * b) % (2 * b);
      for (let x = corre - 2 * b; x < W; x += 2 * b) g.fillRect(x, 0, b, H);
    } else if (p.dibujo === 'punto') {
      const x = W / 2 + (objetivo(p, t) ?? 0) * k, r = Math.max(5, 0.4 * k);
      g.beginPath(); g.arc(x, H / 2, r, 0, 2 * Math.PI); g.fill();
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(x, H / 2, r / 4, 0, 2 * Math.PI); g.fill();
    } else if (p.dibujo === 'flecha') {
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(Math.atan2(-p.y, p.x));
      const l = Math.min(W, H) * 0.3;
      g.beginPath();
      g.moveTo(l, 0); g.lineTo(0, -l * 0.8); g.lineTo(0, -l * 0.3); g.lineTo(-l, -l * 0.3); g.lineTo(-l, l * 0.3); g.lineTo(0, l * 0.3); g.lineTo(0, l * 0.8);
      g.fill();
      g.restore();
    } else if (p.dibujo === 'cuenta') {
      g.font = `600 ${Math.min(W, H) * 0.35}px system-ui`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(p.texto, W / 2, H / 2);
    }
  }

  function decir(x) {
    if (!x || !$('voz').checked || !window.speechSynthesis) return;
    speechSynthesis.cancel();
    speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(x), { lang: 'es' }));
  }

  async function correr() {
    const flujo = camara, plan = planear(tipo, { velocidad: +$('velocidad-barras').value, medio: innerWidth / 2 / pxPorGrado(), hoja: { distancia: 10 * $('hoja-distancia').value, escala: $('hoja-regla').value / 10 } });
    let vivo = true, grabador = null, pantalla = null;
    corriendo = { cancelar: () => { vivo = false; if (grabador?.state === 'recording') grabador.stop(); pantalla?.release().catch(() => {}); speechSynthesis?.cancel(); } };
    try {
      escenario.hidden = false;
      $('preparar').close();
      await escenario.requestFullscreen?.().catch(() => {});
      pantalla = await navigator.wakeLock?.request('screen').catch(() => null);
      for (let i = 3; i > 0 && vivo; i--) { dibujar({ dibujo: 'cuenta', texto: i }, 0); await cuando(1000); }
      if (!vivo) return;
      const formato = FORMATOS.find((f) => MediaRecorder.isTypeSupported(f)), trozos = [];
      grabador = new MediaRecorder(flujo, { mimeType: formato, videoBitsPerSecond: 8e6, videoKeyFrameIntervalDuration: 1000 });
      grabador.ondataavailable = (e) => { if (e.data.size) trozos.push(e.data); };
      const mal = new Promise((_, no) => { grabador.onerror = (e) => no(e.error ?? new Error('Falló la grabación')); });
      mal.catch(() => {});
      const parada = new Promise((r) => { grabador.onstop = r; });
      const inicio = new Promise((r) => { grabador.onstart = () => r(performance.now()); });
      dibujar({ dibujo: 'nada' }, 0);
      grabador.start();
      const t0 = await Promise.race([inicio, mal]);
      let anterior = null;
      while (vivo) {
        const t = (performance.now() - t0) / 1000, p = plan.partes.find((x) => t < x.t1);
        if (!p) break;
        if (p !== anterior) { decir(p.voz); anterior = p; }
        dibujar(p, t);
        await Promise.race([new Promise(requestAnimationFrame), mal]);
      }
      if (!vivo) return;
      grabador.stop();
      await parada;
      pantalla?.release().catch(() => {});
      corriendo = null;
      cerrar();
      const base = formato.split(';')[0];
      alTerminar(new File(trozos, `${tipo}.${base.endsWith('mp4') ? 'mp4' : 'webm'}`, { type: base }), plan);
    } catch (e) {
      if (vivo) { cerrar(); fallo(e); }
    }
  }

  // La hoja se pide antes: el iPhone solo deja compartir justo después de tocar.
  let hoja = null;
  const abrirHoja = () => {
    hoja ??= fetch('hoja-calibracion.pdf').then((r) => (r.ok ? r.blob() : Promise.reject(new Error('No se pudo abrir la hoja.')))).catch((e) => { hoja = null; throw e; });
    hoja.catch(() => {});
    return hoja;
  };
  $('calibrar').onclick = () => { abrirHoja(); $('pasos-calibrar').showModal(); };
  $('bajar-hoja').onclick = () => abrirHoja().then((b) => bajar(b, 'hoja-calibracion.pdf')).catch(fallo);
  $('cerrar-calibrar').onclick = () => $('pasos-calibrar').close();
  $('form-calibrar').onsubmit = () => { abrir('calibracion'); };
  $('empezar').onclick = correr;
  $('cancelar-prueba').onclick = cerrar;
  $('preparar').addEventListener('cancel', (e) => { e.preventDefault(); cerrar(); });
  $('salir-prueba').onclick = cerrar;
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && corriendo) cerrar(); });
  // Con la página oculta el estímulo se detiene: la grabación ya no sirve.
  document.addEventListener('visibilitychange', () => { if (document.hidden && corriendo) { cerrar(); fallo(new Error('La prueba se interrumpió porque la app quedó en segundo plano.')); } });
}
