// Erkennungsregeln pro Übung.
//
// So funktioniert eine Regel:
//   joint   – welcher Gelenkwinkel gemessen wird (siehe JOINTS in metrics.js)
//   side    – welche Körperseite: 'best' (besser sichtbare), 'min' (stärker gebeugte, z. B. abwechselnde Curls),
//             'avg' (Durchschnitt beider Seiten), 'left', 'right'
//   rest    – Winkel der Ausgangsposition (z. B. Kniebeuge: Beine fast gestreckt ≈ 160°)
//   active  – Winkel, der erreicht werden muss, damit die Wiederholung zählt (Kniebeuge: ≈ 100°)
//   camera  – empfohlene Kameraposition: 'side' (seitlich) oder 'front' (frontal)
//   checks  – Ausführungs-Hinweise (siehe FORM_CHECKS in metrics.js)
//
// Zählung: Ausgangsposition → Umkehrpunkt erreicht → zurück in Ausgangsposition = 1 Wiederholung.
// Der Abstand zwischen rest und active ist die Hysterese: Zittern innerhalb dieses Bereichs
// zählt nie doppelt.
//
// SCHWELLWERTE ANPASSEN: Zählt die App zu wenig, rest und active näher zusammenrücken
// (z. B. Kniebeuge active 100 → 110). Zählt sie halbe Bewegungen, weiter auseinander.
// Einfacher geht es in der App: Übung bearbeiten → Kamera-Zählung → Regler oder Kalibrieren.

export const JOINT_LABELS = {
  knee: 'Knie (Hüfte–Knie–Fuß)',
  elbow: 'Ellbogen (Schulter–Ellbogen–Hand)',
  hip: 'Hüfte (Schulter–Hüfte–Knie)',
  shoulder: 'Schulter (Arm heben)',
};
export const SIDE_LABELS = {
  best: 'Automatisch (besser sichtbare Seite)',
  min: 'Beide – stärker gebeugte zählt',
  avg: 'Beide – Durchschnitt',
  left: 'Nur linke Körperseite',
  right: 'Nur rechte Körperseite',
};
export const CAMERA_LABELS = { side: 'Seitlich', front: 'Frontal' };

export const POSE_PRESETS = {
  squat: {
    joint: 'knee', side: 'best', rest: 160, active: 100, camera: 'side',
    hint: 'Handy seitlich auf Hüfthöhe, 2–3 m entfernt. Kopf bis Füße müssen im Bild sein.',
    partialMsg: 'Tiefer gehen', checks: ['torsoUpright'],
  },
  pushup: {
    joint: 'elbow', side: 'best', rest: 155, active: 95, camera: 'side',
    hint: 'Handy seitlich auf den Boden, 1,5–2 m entfernt. Ganzer Körper im Bild.',
    partialMsg: 'Tiefer gehen', checks: ['bodyLine'],
  },
  curl: {
    joint: 'elbow', side: 'min', rest: 145, active: 65, camera: 'front',
    hint: 'Frontal, ca. 2 m entfernt. Oberkörper, Arme und Hüfte im Bild.',
    partialMsg: 'Ganz hochbeugen', checks: ['elbowStill'],
  },
  lunge: {
    joint: 'knee', side: 'min', rest: 160, active: 105, camera: 'side',
    hint: 'Seitlich, 2–3 m entfernt. Ganzer Körper im Bild.',
    partialMsg: 'Tiefer gehen', checks: ['torsoUpright'],
  },
  press: {
    joint: 'elbow', side: 'avg', rest: 95, active: 155, camera: 'front',
    hint: 'Frontal, ca. 2 m entfernt. Auch die Hände über dem Kopf müssen im Bild sein.',
    partialMsg: 'Arme ganz strecken', checks: [],
  },
  situp: {
    joint: 'hip', side: 'best', rest: 120, active: 70, camera: 'side',
    hint: 'Handy seitlich auf den Boden, 1,5–2 m entfernt. Ganzer Körper im Bild.',
    partialMsg: 'Weiter aufrichten', checks: [],
  },
  jumpingjack: {
    joint: 'shoulder', side: 'avg', rest: 35, active: 130, camera: 'front',
    hint: 'Frontal, 2–3 m entfernt. Arme über dem Kopf müssen im Bild sein.',
    partialMsg: 'Arme ganz nach oben', checks: [],
  },
};

export const GENERIC_PRESET = {
  joint: 'elbow', side: 'best', rest: 150, active: 80, camera: 'front',
  hint: 'Stell das Handy so auf, dass das gemessene Gelenk die ganze Zeit gut sichtbar ist.',
  partialMsg: 'Bewegung vollständig ausführen', checks: [],
};

/** Wirksame Regel einer Übung (Standardregel + eigene Anpassungen) oder null. */
export function poseConfigFor(ex) {
  if (!ex) return null;
  const preset = ex.poseRuleId ? POSE_PRESETS[ex.poseRuleId] : null;
  const own = ex.pose || null;
  if (own?.enabled === false) return null;
  if (!preset && !own?.joint) return null;
  const cfg = { ...GENERIC_PRESET, ...(preset || {}), ...(own || {}), ruleId: ex.poseRuleId || null };
  // Gelenk soll erst per Kalibrierung bestimmt werden → zum Zählen noch nicht bereit
  if (cfg.joint === 'auto') return { ...cfg, joint: 'elbow', needsCalibration: true };
  return cfg;
}

/** Kann diese Übung im Training per Kamera gezählt werden? */
export function cameraReady(ex) {
  const cfg = poseConfigFor(ex);
  return !!cfg && !cfg.needsCalibration && (ex.trackingType === 'reps' || ex.trackingType === 'weight_reps');
}

export function presetFor(ex) {
  return (ex?.poseRuleId && POSE_PRESETS[ex.poseRuleId]) || null;
}
