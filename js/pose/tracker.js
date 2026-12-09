// Kamera-Tracker: Kamera + Pose-Erkennung + Skelett-Overlay + Rep-Zählung + Hinweise.
// Wird im Workout-Modus und auf der Test-/Kalibrierseite einer Übung verwendet.
//
// Datenschutz: Das Kamerabild wird nur im Speicher an die Pose-Erkennung übergeben.
// Es wird nichts gespeichert und nichts hochgeladen.

import { h, icon, cls } from '../ui.js';
import * as db from '../db.js';
import { loadLandmarker } from './landmarker.js';
import { measure, framingIssue, formIssue, BODY_CONNECTIONS, MIN_VISIBILITY } from './metrics.js';
import { RepCounter } from './repCounter.js';
import { Calibrator } from './calibration.js';
import { beep, speak } from '../device.js';
import { CAMERA_LABELS } from './presets.js';

const JOINT_SHORT = { knee: 'Knie', elbow: 'Ellbogen', hip: 'Hüfte', shoulder: 'Schulter' };
const LIGHT_MIN = 45; // mittlere Helligkeit 0–255
const FEEDBACK_HOLD_MS = 2500;
const SPEAK_GAP_MS = 4000;

/** Wo läuft die App gerade? (Hilft bei der Fehlersuche) */
export function cameraContext() {
  let inFrame = false;
  try { inFrame = window.self !== window.top; } catch { inFrame = true; }
  return {
    inFrame,
    secure: window.isSecureContext,
    hasApi: !!navigator.mediaDevices?.getUserMedia,
    standalone: !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches),
    host: location.host,
  };
}

function contextLabel(c) {
  if (c.inFrame) return 'eingebettete Vorschau';
  return `${c.standalone ? 'Home-Bildschirm-App' : 'Safari-Tab'} · ${location.protocol.replace(':', '')}${c.secure ? '' : ' (unsicher)'} · ${c.host}`;
}

const FRAME_MSG = 'Du nutzt gerade eine eingebettete Vorschau (z. B. die Testversion in Claude). Dort blockiert die Seite die Kamera – egal, was in Safari erlaubt ist. Öffne die App über deine eigene Adresse, z. B. https://DEIN-NAME.github.io/reppilot/';

/** Schritt-für-Schritt-Hilfe für „Zugriff verweigert“ */
function deniedHelp(c) {
  const items = [
    ['Website-Erlaubnis:', ' In der Adressleiste das Seitenmenü (aA bzw. ⋯) → Website-Einstellungen → Kamera → „Erlauben“. Danach die Seite neu laden.'],
    ['Safari allgemein:', ' iPhone-Einstellungen → Apps → Safari → Kamera → „Fragen“ oder „Erlauben“.'],
    ['Bildschirmzeit:', ' Einstellungen → Bildschirmzeit → Beschränkungen → Erlaubte Apps: Kamera muss an sein.'],
  ];
  if (c.standalone) items.push(['Home-Bildschirm-App:', ' App ganz schließen (nach oben wegwischen) und neu öffnen. Die Abfrage erscheint dann erneut.']);
  else items.push(['Abfrage verpasst?', ' Safari merkt sich ein „Nicht erlauben“ bis zum Neuladen. Seite neu laden und bei der Abfrage „Erlauben“ tippen.']);
  return items;
}

function cameraError(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Safari hat den Kamerazugriff abgelehnt.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Keine passende Kamera gefunden.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Die Kamera ist gerade belegt (z. B. durch FaceTime, die Kamera-App oder einen anderen Safari-Tab). Diese schließen und erneut versuchen.';
    default:
      return `Kamera konnte nicht gestartet werden (${err?.message || err}).`;
  }
}

/** Kamera öffnen – bei Problemen mit den Wunsch-Einstellungen schrittweise einfacher. */
async function openCamera(facing) {
  const attempts = [
    { audio: false, video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } } },
    { audio: false, video: { facingMode: facing } },
    { audio: false, video: true },
  ];
  let lastErr;
  for (const c of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(c);
    } catch (err) {
      lastErr = err;
      // Abgelehnt bleibt abgelehnt – weitere Versuche würden nur erneut scheitern
      if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') throw err;
    }
  }
  throw lastErr;
}

export function createTracker({ config, settings = {}, target = null, onRep, onStatus, autoStart = false }) {
  let cfg = config;
  let facing = 'user';
  let stream = null;
  let landmarker = null;
  let running = false;
  let paused = false;
  let rafId = null;
  let lastVideoTime = -1;
  let lastLightCheck = 0;
  let dark = false;
  let feedback = null; // { msg, until }
  let lastSpoken = 0;
  let calibrator = null;
  let calibFrames = 0;
  let onCalib = null;
  let last = { p: null, value: null, state: 'waiting', count: 0 };
  const counter = new RepCounter(cfg);

  // ---------- DOM ----------
  const video = h('video', { playsinline: true, muted: true, autoplay: true, class: 'cam-video' });
  video.muted = true;
  const canvas = h('canvas', { class: 'cam-canvas' });
  const ctx = canvas.getContext('2d');
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = 32;
  lightCanvas.height = 24;
  const lightCtx = lightCanvas.getContext('2d', { willReadFrequently: true });

  const msgEl = h('div', { class: 'cam-msg', role: 'status', 'aria-live': 'polite' });
  const meterFill = h('div', { class: 'cam-meter-fill' });
  const meter = h('div', { class: 'cam-meter', 'aria-hidden': 'true' }, h('div', { class: 'cam-meter-mark' }), meterFill);
  const countEl = h('div', { class: 'cam-count', 'aria-live': 'polite' }, '0');
  const targetEl = h('div', { class: 'cam-target' }, target ? `von ${target}` : '');
  const angleEl = h('div', { class: 'cam-angle' });
  const flipBtn = h('button', { class: 'icon-btn cam-flip', 'aria-label': 'Kamera wechseln', onclick: flip }, icon('repeat'));
  const intro = h('div', { class: 'cam-intro' });
  const stage = h('div', { class: 'cam-stage' }, video, canvas, msgEl, meter, h('div', { class: 'cam-count-wrap' }, countEl, targetEl), angleEl, flipBtn, intro);
  const el = h('div', { class: 'cam' }, stage);

  function showIntro({ title, text, button, error, busy, help, details } = {}) {
    intro.hidden = false;
    intro.replaceChildren(
      h('div', { class: 'cam-intro-card' },
        busy ? h('div', { class: 'spinner', 'aria-hidden': 'true' }) : h('div', { class: 'cam-intro-icon' }, icon(error ? 'info' : 'camera', 34)),
        h('h3', null, title),
        text ? h('p', null, text) : null,
        error ? h('p', { class: 'cam-error' }, error) : null,
        help ? h('ol', { class: 'cam-help' }, help.map(([b, t]) => h('li', null, h('strong', null, b), t))) : null,
        button || null,
        details ? h('p', { class: 'cam-details' }, details) : null)
    );
  }

  function showStartScreen() {
    showIntro({
      title: 'Wiederholungen per Kamera zählen',
      text: `Die Kamera erkennt deine Körperhaltung und zählt mit. Das Bild wird nur live auf diesem Gerät ausgewertet – nichts wird gespeichert oder hochgeladen. Kamera: ${CAMERA_LABELS[cfg.camera] || 'frontal'}. ${cfg.hint || ''}`,
      button: h('button', { class: 'btn btn-primary btn-lg', onclick: start }, icon('camera'), 'Kamera starten'),
    });
  }

  // ---------- Start / Stopp ----------
  async function start() {
    if (running) return;
    const c = cameraContext();
    const retry = h('button', { class: 'btn btn-secondary', onclick: () => location.reload() }, icon('repeat'), 'Seite neu laden');
    if (c.inFrame) {
      return showIntro({ title: 'Kamera hier nicht möglich', error: FRAME_MSG, details: contextLabel(c) });
    }
    if (!c.secure) {
      return showIntro({ title: 'Kamera nicht verfügbar', error: 'Die Kamera funktioniert nur über eine sichere Verbindung (https://…), z. B. über GitHub Pages – nicht über http:// im WLAN.', details: contextLabel(c) });
    }
    if (!c.hasApi) {
      return showIntro({ title: 'Kamera nicht verfügbar', error: 'Dieser Browser bietet keinen Kamerazugriff an. Bitte Safari verwenden und iOS aktualisieren.', details: contextLabel(c) });
    }
    showIntro({ title: 'Kamera wird gestartet …', text: 'Falls Safari fragt: „Erlauben“ tippen.', busy: true });
    const modelPromise = loadLandmarker(settings.modelQuality || 'lite');
    modelPromise.catch(() => {}); // Fehler wird unten behandelt
    try {
      stream = await openCamera(facing);
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      return showIntro({
        title: 'Kamera nicht verfügbar',
        error: cameraError(err),
        help: denied ? deniedHelp(c) : null,
        button: denied ? retry : h('button', { class: 'btn btn-secondary', onclick: start }, 'Erneut versuchen'),
        details: `Fehler: ${err?.name || 'unbekannt'} · ${contextLabel(c)}`,
      });
    }
    db.setSetting('cameraGranted', true).catch(() => {});
    video.srcObject = stream;
    stage.classList.toggle('mirror', facing === 'user');
    try { await video.play(); } catch { /* Autoplay wird nach Nutzeraktion erlaubt */ }
    showIntro({ title: 'Erkennung wird geladen …', text: 'Beim ersten Mal werden ca. 20 MB geladen (WLAN empfohlen). Danach geht es auch offline.', busy: true });
    try {
      landmarker = await modelPromise;
    } catch (err) {
      console.error(err);
      stopStream();
      return showIntro({
        title: 'Erkennung nicht geladen',
        error: 'Die Kamera läuft, aber das Erkennungsmodell konnte nicht geladen werden. Beim ersten Mal ist eine Internetverbindung nötig (ca. 20 MB). Inhaltsblocker in Safari können das Laden verhindern.',
        button: h('button', { class: 'btn btn-secondary', onclick: start }, 'Erneut versuchen'),
        details: `Fehler: ${err?.name || ''} ${err?.message || err} · ${contextLabel(cameraContext())}`,
      });
    }
    intro.hidden = true;
    running = true;
    paused = false;
    schedule();
    onStatus?.('running');
  }

  function stopStream() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
  }

  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
    stopStream();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    showStartScreen();
  }

  async function flip() {
    facing = facing === 'user' ? 'environment' : 'user';
    if (!running) return;
    running = false;
    cancelAnimationFrame(rafId);
    stopStream();
    await start();
  }

  function pause() { paused = true; }
  function resume() {
    if (!paused) return;
    paused = false;
    if (running) schedule();
  }

  function schedule() {
    if (!running || paused) return;
    rafId = requestAnimationFrame(frame);
  }

  // ---------- Bildverarbeitung ----------
  function frame() {
    if (!running || paused) return;
    // Wird das Video im DOM verschoben (neue Ansicht), pausiert der Browser es – weiterlaufen lassen
    if (video.paused && stream && el.isConnected) video.play().catch(() => {});
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime && video.videoWidth) {
      lastVideoTime = video.currentTime;
      const now = performance.now();
      let lm = null;
      try {
        const res = landmarker.detectForVideo(video, now);
        lm = res?.landmarks?.[0] || null;
      } catch (err) {
        console.error(err);
      }
      process(lm, now);
    }
    schedule();
  }

  function checkLight(now) {
    if (now - lastLightCheck < 1000) return;
    lastLightCheck = now;
    try {
      lightCtx.drawImage(video, 0, 0, 32, 24);
      const d = lightCtx.getImageData(0, 0, 32, 24).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      dark = sum / (d.length / 4) < LIGHT_MIN;
    } catch { dark = false; }
  }

  function setFeedback(msg, now) {
    feedback = { msg, until: now + FEEDBACK_HOLD_MS };
    if (settings.speech && now - lastSpoken > SPEAK_GAP_MS) {
      lastSpoken = now;
      speak(msg);
    }
  }

  function process(lm, now) {
    const W = video.videoWidth;
    const H = video.videoHeight;
    checkLight(now);
    const m = lm ? measure(lm, cfg, W, H) : { value: null, used: [] };

    if (calibrator) {
      calibrator.add(lm, W, H);
      if (++calibFrames % 10 === 0) onCalib?.(calibrator.repsSoFar(), calibrator.phase);
    } else {
      last = counter.update(m.value, now);
      if (last.event === 'rep') {
        countEl.textContent = String(last.count);
        countEl.classList.remove('pop');
        void countEl.offsetWidth;
        countEl.classList.add('pop');
        if (settings.sound) beep({ freq: 990, duration: 0.08, volume: 0.35 });
        if (settings.countAloud) speak(target && last.count === target ? `${last.count}! Ziel erreicht.` : `${last.count}`);
        onRep?.(last.count);
      } else if (last.event === 'partial') {
        setFeedback(cfg.partialMsg || 'Bewegung vollständig ausführen', now);
      }
      if (lm && last.p != null) {
        const f = formIssue(lm, cfg, W, H, last);
        if (f) setFeedback(f, now);
      }
    }

    // Statuszeile: Bildausschnitt > Licht > Ausführung > Zustand
    const frameMsg = framingIssue(lm, cfg);
    let msg = null;
    let tone = 'info';
    if (frameMsg) { msg = frameMsg; tone = 'warn'; }
    else if (dark) { msg = 'Zu dunkel – mehr Licht von vorne'; tone = 'warn'; }
    else if (feedback && feedback.until > now) { msg = feedback.msg; tone = 'tip'; }
    else if (calibrator) { msg = calibrator.phase === 'hold' ? 'Ausgangsposition kurz still halten …' : 'Jetzt langsame, vollständige Wiederholungen'; }
    else if (last.state === 'waiting') { msg = 'Ausgangsposition einnehmen'; }
    if (frameMsg && dark) msg = `${frameMsg} · zu dunkel`;
    msgEl.textContent = msg || '';
    msgEl.className = cls('cam-msg', msg && `show ${tone}`);

    // Fortschrittsbalken und Winkel
    const p = calibrator ? null : last.p;
    meterFill.style.height = `${Math.round(Math.max(0, Math.min(1, p ?? 0)) * 100)}%`;
    meter.classList.toggle('reached', last.state === 'active' && !calibrator);
    angleEl.textContent = m.value != null ? `${JOINT_SHORT[cfg.joint] || ''} ${Math.round(m.value)}°` : '';

    draw(lm, m.used, W, H);
  }

  function draw(lm, used, W, H) {
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    ctx.clearRect(0, 0, W, H);
    if (!lm) return;
    const mirror = facing === 'user';
    const X = (p) => (mirror ? 1 - p.x : p.x) * W;
    const Y = (p) => p.y * H;
    const lw = Math.max(3, W / 110);
    ctx.lineCap = 'round';
    for (const [a, b] of BODY_CONNECTIONS) {
      const pa = lm[a];
      const pb = lm[b];
      if (!pa || !pb) continue;
      const ok = (pa.visibility ?? 1) >= MIN_VISIBILITY && (pb.visibility ?? 1) >= MIN_VISIBILITY;
      ctx.strokeStyle = ok ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(X(pa), Y(pa));
      ctx.lineTo(X(pb), Y(pb));
      ctx.stroke();
    }
    const accent = '#c8f53b';
    for (const [a, b, c] of used) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = lw * 1.8;
      ctx.beginPath();
      ctx.moveTo(X(lm[a]), Y(lm[a]));
      ctx.lineTo(X(lm[b]), Y(lm[b]));
      ctx.lineTo(X(lm[c]), Y(lm[c]));
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(X(lm[b]), Y(lm[b]), lw * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      const p = lm[i];
      if (!p || (p.visibility ?? 1) < MIN_VISIBILITY) continue;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(X(p), Y(p), lw * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- Steuerung ----------
  function reset(newTarget = target) {
    counter.reset();
    last = { p: null, value: null, state: 'waiting', count: 0 };
    target = newTarget;
    countEl.textContent = '0';
    targetEl.textContent = target ? `von ${target}` : '';
    feedback = null;
  }

  function setConfig(newCfg) {
    cfg = newCfg;
    counter.setConfig(cfg);
  }

  /** Kalibrierung starten. onProgress(erkannteWiederholungen) wird laufend aufgerufen. */
  function startCalibration({ autoJoint = false, onProgress } = {}) {
    calibrator = new Calibrator(cfg, { autoJoint });
    calibFrames = 0;
    onCalib = onProgress;
    stage.classList.add('calibrating');
  }

  function stopCalibration() {
    const r = calibrator?.result() || { error: 'Keine Daten' };
    calibrator = null;
    onCalib = null;
    stage.classList.remove('calibrating');
    return r;
  }

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') pause();
    else resume();
  };
  document.addEventListener('visibilitychange', onVisibility);

  function destroy() {
    running = false;
    cancelAnimationFrame(rafId);
    stopStream();
    document.removeEventListener('visibilitychange', onVisibility);
  }

  showStartScreen();
  if (autoStart) start();

  return {
    el,
    start,
    stop,
    pause,
    resume,
    reset,
    setConfig,
    startCalibration,
    stopCalibration,
    destroy,
    get count() { return counter.count; },
    get running() { return running; },
  };
}
