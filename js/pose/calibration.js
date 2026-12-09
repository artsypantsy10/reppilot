// Kalibrierung: Du machst 2–3 Wiederholungen vor, die App misst den Winkelbereich
// und setzt die Schwellwerte mit 20 % Sicherheitsabstand zu den Extremen.
//
// Beispiel Kniebeuge: gemessen 172° (stehend) bis 82° (unten), Bereich 90°
//   → Ausgangsposition rest = 172 − 18 = 154°, Umkehrpunkt active = 82 + 18 = 100°
//
// Bei eigenen Übungen kann die App auch das Gelenk selbst finden: Sie misst alle
// Gelenke gleichzeitig und nimmt das mit der größten Bewegung.

import { measure, JOINTS } from './metrics.js';
import { RepCounter } from './repCounter.js';

export const MARGIN = 0.2;
export const MIN_RANGE = 25; // Grad
export const TARGET_REPS = 3;

function percentile(sorted, q) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i];
}

/**
 * Schwellwerte aus einer Messreihe berechnen.
 * restHigh: Ist die Ausgangsposition der große Winkel? (true/false) – bei null wird es geschätzt.
 */
export function thresholdsFrom(values, restHigh = null) {
  const clean = values.filter((v) => v != null && Number.isFinite(v));
  if (clean.length < 20) return { error: 'Zu wenige Messwerte. Bleib ganz im Bild und versuche es noch einmal.' };
  const sorted = [...clean].sort((a, b) => a - b);
  const lo = percentile(sorted, 0.05);
  const hi = percentile(sorted, 0.95);
  const range = hi - lo;
  if (range < MIN_RANGE) {
    return { error: `Nur ${Math.round(range)}° Bewegung erkannt. Prüfe Kameraposition und Gelenk und bewege dich vollständig.`, lo, hi };
  }
  if (restHigh == null) {
    // Schätzung: In der Ausgangsposition verweilt man länger (zwischen den Wiederholungen)
    // und dort beginnt man meistens.
    const nearHi = clean.filter((v) => v >= hi - range * 0.25).length / clean.length;
    const nearLo = clean.filter((v) => v <= lo + range * 0.25).length / clean.length;
    const startVals = [...clean.slice(0, 10)].sort((a, b) => a - b);
    const start = startVals[Math.floor(startVals.length / 2)];
    const startBonus = Math.abs(start - hi) <= Math.abs(start - lo) ? 0.05 : -0.05;
    restHigh = nearHi - nearLo + startBonus >= 0;
  }
  const m = range * MARGIN;
  const r5 = (x) => Math.round(x / 5) * 5;
  return restHigh
    ? { rest: r5(hi - m), active: r5(lo + m), lo, hi, range }
    : { rest: r5(lo + m), active: r5(hi - m), lo, hi, range };
}

/** Zählt, wie viele Wiederholungen eine Messreihe mit den gegebenen Schwellwerten ergibt. */
export function simulateReps(values, th) {
  const c = new RepCounter(th);
  values.forEach((v, i) => c.update(v, i * 1000));
  return c.count;
}

export const HOLD_FRAMES = 15; // ca. 0,5 s still halten
export const HOLD_RANGE = 8; // Grad

export class Calibrator {
  /**
   * cfg: wirksame Regel. autoJoint: Gelenk automatisch bestimmen (eigene Übungen).
   * Bei autoJoint ist die Richtung unbekannt: Dann hältst du zuerst die Ausgangsposition
   * kurz still. Dieser Winkel legt fest, welches Ende die Ausgangsposition ist.
   */
  constructor(cfg, { autoJoint = false } = {}) {
    this.cfg = cfg;
    this.autoJoint = autoJoint;
    this.series = {}; // joint → Werte
    for (const j of autoJoint ? Object.keys(JOINTS) : [cfg.joint]) this.series[j] = [];
    this.needHold = autoJoint;
    this.holdIndex = null;
    this.restRef = {};
  }

  get phase() {
    return this.needHold && this.holdIndex == null ? 'hold' : 'record';
  }

  add(lm, W, H) {
    for (const j of Object.keys(this.series)) {
      const side = this.autoJoint ? (this.cfg.side === 'avg' ? 'avg' : 'best') : this.cfg.side;
      this.series[j].push(lm ? measure(lm, { joint: j, side }, W, H).value : null);
    }
    if (this.phase === 'hold') this.detectHold();
  }

  detectHold() {
    const entries = Object.entries(this.series);
    const n = entries[0][1].length;
    if (n < HOLD_FRAMES) return;
    let anyValid = false;
    for (const [, values] of entries) {
      const win = values.slice(-HOLD_FRAMES);
      if (win.some((v) => v == null)) continue;
      anyValid = true;
      if (Math.max(...win) - Math.min(...win) > HOLD_RANGE) return; // noch in Bewegung
    }
    if (!anyValid) return;
    this.holdIndex = n - HOLD_FRAMES;
    for (const [joint, values] of entries) {
      const win = values.slice(-HOLD_FRAMES).filter((v) => v != null).sort((a, b) => a - b);
      this.restRef[joint] = win.length ? win[Math.floor(win.length / 2)] : null;
    }
  }

  /** Bester Kandidat: Gelenk mit der größten Bewegung. */
  result() {
    const known = !this.autoJoint && this.cfg.rest != null && this.cfg.active != null;
    let best = null;
    for (const [joint, all] of Object.entries(this.series)) {
      const values = all.slice(this.holdIndex ?? 0);
      let restHigh = known ? this.cfg.rest > this.cfg.active : null;
      if (!known && this.restRef[joint] != null) {
        const sorted = values.filter((v) => v != null).sort((a, b) => a - b);
        const lo = percentile(sorted, 0.05);
        const hi = percentile(sorted, 0.95);
        if (lo != null) restHigh = Math.abs(this.restRef[joint] - hi) <= Math.abs(this.restRef[joint] - lo);
      }
      const th = thresholdsFrom(values, restHigh);
      if (th.error) { if (!best) best = { joint, ...th }; continue; }
      if (!best || best.error || th.range > best.range) best = { joint, ...th, reps: simulateReps(values, th) };
    }
    if (this.phase === 'hold' && best && !best.error) best.estimated = true;
    return best;
  }

  /** Für die Live-Anzeige: wie viele Wiederholungen sind schon erkennbar? */
  repsSoFar() {
    if (this.phase === 'hold') return 0;
    const r = this.result();
    return r && !r.error ? r.reps : 0;
  }
}
