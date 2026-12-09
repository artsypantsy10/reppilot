// Geometrie auf den 33 MediaPipe-Körperpunkten: Winkel, Sichtbarkeit, Bildausschnitt, Ausführungs-Hinweise.
//
// Wichtige Punkte (Index): 11/12 Schultern · 13/14 Ellbogen · 15/16 Handgelenke
//                          23/24 Hüfte · 25/26 Knie · 27/28 Knöchel (links/rechts aus Sicht der Person)

export const MIN_VISIBILITY = 0.5;

/** Gelenk → [linke Seite, rechte Seite], jeweils [Punkt A, Scheitelpunkt, Punkt C] */
export const JOINTS = {
  knee: [[23, 25, 27], [24, 26, 28]],
  elbow: [[11, 13, 15], [12, 14, 16]],
  hip: [[11, 23, 25], [12, 24, 26]],
  shoulder: [[23, 11, 13], [24, 12, 14]],
};

const PART_NAMES = {
  0: 'Kopf', 11: 'Schultern', 12: 'Schultern', 13: 'Ellbogen', 14: 'Ellbogen', 15: 'Hände', 16: 'Hände',
  23: 'Hüfte', 24: 'Hüfte', 25: 'Knie', 26: 'Knie', 27: 'Füße', 28: 'Füße',
};

export const BODY_CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30],
];

const vis = (p) => (p ? p.visibility ?? 1 : 0);

/** Winkel am Punkt b in Grad (0–180). W/H gleichen das Seitenverhältnis des Bildes aus. */
export function angleAt(a, b, c, W = 1, H = 1) {
  const abx = (a.x - b.x) * W;
  const aby = (a.y - b.y) * H;
  const cbx = (c.x - b.x) * W;
  const cby = (c.y - b.y) * H;
  const m = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (!m) return null;
  const cos = Math.max(-1, Math.min(1, (abx * cbx + aby * cby) / m));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Misst den Gelenkwinkel laut Regel.
 * Ergebnis: { value (Grad|null), used: [[a,b,c] …] (für die Anzeige), sides: [{angle, vis}] }
 */
export function measure(lm, cfg, W = 1, H = 1) {
  const triplets = JOINTS[cfg.joint] || JOINTS.elbow;
  const sides = triplets.map((idx) => {
    const pts = idx.map((i) => lm[i]);
    const v = Math.min(...pts.map(vis));
    return { idx, vis: v, angle: v >= MIN_VISIBILITY ? angleAt(pts[0], pts[1], pts[2], W, H) : null };
  });
  const ok = sides.filter((s) => s.angle != null);
  if (!ok.length) return { value: null, used: [], sides };
  let chosen;
  switch (cfg.side) {
    case 'left': chosen = sides[0].angle != null ? [sides[0]] : []; break;
    case 'right': chosen = sides[1].angle != null ? [sides[1]] : []; break;
    case 'min': chosen = [ok.reduce((a, b) => (b.angle < a.angle ? b : a))]; break;
    case 'max': chosen = [ok.reduce((a, b) => (b.angle > a.angle ? b : a))]; break;
    case 'avg': chosen = ok; break;
    default: chosen = [ok.reduce((a, b) => (b.vis > a.vis ? b : a))];
  }
  if (!chosen.length) return { value: null, used: [], sides };
  const value = chosen.reduce((s, x) => s + x.angle, 0) / chosen.length;
  return { value, used: chosen.map((c) => c.idx), sides };
}

/** Prüft, ob die nötigen Körperteile im Bild sind. Ergebnis: Hinweistext oder null. */
export function framingIssue(lm, cfg) {
  if (!lm) return 'Keine Person erkannt – stell dich ganz ins Bild';
  const triplets = JOINTS[cfg.joint] || JOINTS.elbow;
  const needSides = cfg.side === 'left' ? [triplets[0]] : cfg.side === 'right' ? [triplets[1]] : triplets;
  const sideOk = needSides.map((t) => t.every((i) => vis(lm[i]) >= MIN_VISIBILITY));
  const anyOk = cfg.side === 'avg' ? sideOk.every(Boolean) || sideOk.some(Boolean) : sideOk.some(Boolean);
  if (!anyOk) {
    const missing = new Set();
    for (const t of needSides) for (const i of t) if (vis(lm[i]) < MIN_VISIBILITY) missing.add(PART_NAMES[i]);
    return `Nicht gut sichtbar: ${[...missing].join(', ')}`;
  }
  const used = needSides.filter((_, k) => sideOk[k]).flat();
  const edge = used.some((i) => lm[i].x < 0.02 || lm[i].x > 0.98 || lm[i].y < 0.02 || lm[i].y > 0.98);
  if (edge) return 'Etwas weiter weg von der Kamera';
  return null;
}

function bestSide(lm, pairs) {
  // pairs: [[links…], [rechts…]] → Seite mit besserer Sichtbarkeit
  const score = (ids) => Math.min(...ids.map((i) => vis(lm[i])));
  return score(pairs[0]) >= score(pairs[1]) ? pairs[0] : pairs[1];
}

/**
 * Ausführungs-Hinweise. Jede Funktion bekommt (Punkte, W, H, Zustand) und liefert Text oder null.
 * p = Bewegungsfortschritt 0 (Ausgangsposition) … 1 (Umkehrpunkt).
 */
export const FORM_CHECKS = {
  // Oberkörper sollte nicht zu weit nach vorne kippen (Kniebeuge, Ausfallschritt)
  torsoUpright(lm, W, H, { p }) {
    if (p < 0.5) return null;
    const [sh, hip] = bestSide(lm, [[11, 23], [12, 24]]);
    if (vis(lm[sh]) < MIN_VISIBILITY || vis(lm[hip]) < MIN_VISIBILITY) return null;
    const dx = (lm[sh].x - lm[hip].x) * W;
    const dy = (lm[hip].y - lm[sh].y) * H;
    const lean = (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI; // 0° = senkrecht
    return lean > 55 ? 'Brust aufrecht halten' : null;
  },
  // Gerade Linie Schulter–Hüfte–Knöchel (Liegestütz)
  bodyLine(lm, W, H, { p }) {
    if (p < 0.2) return null;
    const [sh, hip, an] = bestSide(lm, [[11, 23, 27], [12, 24, 28]]);
    if ([sh, hip, an].some((i) => vis(lm[i]) < MIN_VISIBILITY)) return null;
    const a = angleAt(lm[sh], lm[hip], lm[an], W, H);
    if (a == null || a >= 150) return null;
    // Liegt die Hüfte unter (größeres y) oder über der Linie Schulter–Knöchel?
    const t = (lm[hip].x - lm[sh].x) / ((lm[an].x - lm[sh].x) || 1e-6);
    const lineY = lm[sh].y + t * (lm[an].y - lm[sh].y);
    return lm[hip].y > lineY ? 'Rücken gerade – Hüfte nicht durchhängen lassen' : 'Rücken gerade – Po nicht hochstrecken';
  },
  // Oberarm bleibt am Körper (Bizeps-Curl)
  elbowStill(lm, W, H, { p }) {
    if (p < 0.3) return null;
    for (const [hip, sh, el] of [[23, 11, 13], [24, 12, 14]]) {
      if ([hip, sh, el].some((i) => vis(lm[i]) < MIN_VISIBILITY)) continue;
      const a = angleAt(lm[hip], lm[sh], lm[el], W, H);
      if (a != null && a > 40) return 'Oberarme am Körper lassen';
    }
    return null;
  },
};

export function formIssue(lm, cfg, W, H, state) {
  for (const name of cfg.checks || []) {
    const msg = FORM_CHECKS[name]?.(lm, W, H, state);
    if (msg) return msg;
  }
  return null;
}
