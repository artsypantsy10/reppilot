// Zustandsmaschine für die Rep-Zählung.
//
//   Winkel (geglättet) → Fortschritt p:  p = (Winkel − rest) / (active − rest)
//     p ≤ 0  → Ausgangsposition erreicht      p ≥ 1 → Umkehrpunkt erreicht
//
//   Zustände:
//     waiting  – noch nicht in der Ausgangsposition (Start)
//     rest     – in/nahe Ausgangsposition, wartet auf Umkehrpunkt
//     active   – Umkehrpunkt erreicht, wartet auf Rückkehr
//
//   waiting ──p≤0──▶ rest ──p≥1──▶ active ──p≤0──▶ rest (+1 Wiederholung)
//
// Schutz gegen Fehlzählungen:
//   • Hysterese: Ein Zustandswechsel braucht den vollen Weg von p≤0 bis p≥1 (z. B. 160° → 100°).
//     Zittern um eine Schwelle kann deshalb nie doppelt zählen.
//   • Glättung (EMA) gegen springende Messwerte.
//   • Bestätigung: Eine Schwelle muss CONFIRM_FRAMES Bilder hintereinander überschritten sein.
//   • Mindestzeit MIN_REP_MS zwischen zwei Wiederholungen.
//   • Halbe Bewegungen (Fortschritt über 50 %, aber Umkehrpunkt nicht erreicht) werden nicht
//     gezählt, sondern als 'partial' gemeldet → Hinweis „Tiefer gehen“.

export const EMA_ALPHA = 0.5;
export const CONFIRM_FRAMES = 2;
export const MIN_REP_MS = 350;
export const PARTIAL_MIN = 0.5;

export class RepCounter {
  constructor(cfg) {
    this.setConfig(cfg);
    this.reset();
  }

  setConfig(cfg) {
    this.rest = cfg.rest;
    this.active = cfg.active;
  }

  reset() {
    this.count = 0;
    this.partials = 0;
    this.state = 'waiting';
    this.ema = null;
    this.pending = 0;
    this.peak = 0; // größter Fortschritt seit der letzten Ausgangsposition
    this.lastRepAt = -Infinity;
  }

  progress(v) {
    const span = this.active - this.rest;
    return span ? (v - this.rest) / span : 0;
  }

  /** Neuer Messwert (Grad) zum Zeitpunkt t (ms). Gibt { p, value, state, count, event } zurück. */
  update(v, t) {
    if (v == null || !Number.isFinite(v)) {
      this.pending = 0;
      return { p: null, value: null, state: this.state, count: this.count, event: null };
    }
    this.ema = this.ema == null ? v : this.ema + EMA_ALPHA * (v - this.ema);
    const p = this.progress(this.ema);
    let event = null;

    if (this.state === 'waiting') {
      if (p <= 0) {
        if (++this.pending >= CONFIRM_FRAMES) { this.state = 'rest'; this.pending = 0; this.peak = 0; event = 'ready'; }
      } else this.pending = 0;
    } else if (this.state === 'rest') {
      this.peak = Math.max(this.peak, p);
      if (p >= 1) {
        if (++this.pending >= CONFIRM_FRAMES) { this.state = 'active'; this.pending = 0; event = 'turn'; }
      } else {
        this.pending = 0;
        if (p <= 0.1) {
          if (this.peak >= PARTIAL_MIN && this.peak < 1) { this.partials++; event = 'partial'; }
          this.peak = Math.max(0, p);
        }
      }
    } else if (this.state === 'active') {
      if (p <= 0) {
        if (++this.pending >= CONFIRM_FRAMES) {
          this.pending = 0;
          this.state = 'rest';
          this.peak = 0;
          if (t - this.lastRepAt >= MIN_REP_MS) {
            this.count++;
            this.lastRepAt = t;
            event = 'rep';
          }
        }
      } else this.pending = 0;
    }
    return { p, value: this.ema, state: this.state, count: this.count, event };
  }
}
