// Ton, Sprachausgabe, Vibration, Bildschirm anlassen.
//
// iOS-Besonderheiten:
//  - Töne dürfen erst nach einer Berührung abgespielt werden → unlockAudio() beim ersten Tippen.
//  - Ist der Stumm-Schalter an, bleibt Web-Audio stumm. Sprachausgabe ist davon meist nicht betroffen.
//  - Safari unterstützt keine Vibration (navigator.vibrate fehlt) – auf Android klappt es.
//  - Bei gesperrtem Bildschirm pausiert iOS die App. Deshalb Bildschirm anlassen (Wake Lock).

let ctx = null;
let speechUnlocked = false;

export function unlockAudio({ speech = false } = {}) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && !ctx) ctx = new AC();
    if (ctx?.state === 'suspended') ctx.resume();
    if (ctx) {
      // stiller Puffer „entsperrt“ die Audioausgabe auf iOS
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, 22050);
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch { /* kein Ton möglich */ }
  if (speech && !speechUnlocked && 'speechSynthesis' in window) {
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
      speechUnlocked = true;
    } catch { /* egal */ }
  }
}

export function beep({ freq = 880, duration = 0.15, volume = 0.5, when = 0 } = {}) {
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume();
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + duration + 0.03);
}

/** Kurzer Piepton für den Countdown (3, 2, 1) */
export function countdownTick() {
  beep({ freq: 660, duration: 0.09, volume: 0.35 });
}

/** Signal „Pause vorbei“ / „Zeit um“ */
export function endSignal() {
  beep({ freq: 880, duration: 0.16 });
  beep({ freq: 1175, duration: 0.16, when: 0.2 });
  beep({ freq: 1568, duration: 0.35, when: 0.4 });
  vibrate([250, 120, 250]);
}

export function vibrate(pattern) {
  try { navigator.vibrate?.(pattern); } catch { /* nicht unterstützt */ }
}

let germanVoice = null;
function pickVoice() {
  if (germanVoice || !('speechSynthesis' in window)) return germanVoice;
  const voices = speechSynthesis.getVoices();
  germanVoice = voices.find((v) => v.lang === 'de-DE' && v.localService) || voices.find((v) => v.lang?.startsWith('de')) || null;
  return germanVoice;
}
if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', () => { germanVoice = null; pickVoice(); });

export function speak(text) {
  if (!('speechSynthesis' in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    u.rate = 1.05;
    const v = pickVoice();
    if (v) u.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* egal */ }
}

// ---------- Bildschirm anlassen ----------
let lock = null;
let wantLock = false;

async function acquire() {
  if (!wantLock || lock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
  } catch { lock = null; }
}

document.addEventListener('visibilitychange', acquire);

export async function keepScreenOn(on) {
  wantLock = on;
  if (on) return acquire();
  try { await lock?.release(); } catch { /* egal */ }
  lock = null;
}

export const wakeLockSupported = () => 'wakeLock' in navigator;
