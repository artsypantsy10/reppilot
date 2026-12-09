// Muskelbelastung: Wie viele Sätze hat jede Muskelgruppe in einem Zeitraum bekommen?
//
// Zählweise:  Hauptmuskel der Übung  = 1 Satz pro erledigtem Satz
//             mitbeanspruchte Muskeln = ½ Satz
//             „Ganzkörper“            = ¼ Satz für jede Gruppe, „Cardio“ zählt nicht
// Farbstufen orientieren sich am verbreiteten Richtwert von ca. 10–20 Sätzen pro Muskel und Woche.

/** Gruppen, die auf der Figur dargestellt werden */
export const MAP_GROUPS = ['Brust', 'Schultern', 'Bizeps', 'Trizeps', 'Unterarme', 'Bauch', 'Rücken', 'Gesäß', 'Beine', 'Waden'];

/** Mitbeanspruchte Muskeln der Standardübungen (eigene Übungen: im Editor wählbar) */
export const DEFAULT_SECONDARY = {
  'builtin-squat': ['Gesäß', 'Rücken'],
  'builtin-pushup': ['Trizeps', 'Schultern', 'Bauch'],
  'builtin-curl': ['Unterarme'],
  'builtin-lunge': ['Gesäß', 'Waden'],
  'builtin-press': ['Trizeps'],
  'builtin-situp': [],
  'builtin-jumpingjack': ['Waden', 'Schultern', 'Beine'],
};

export function secondaryOf(ex) {
  if (!ex) return [];
  return ex.secondaryMuscles ?? DEFAULT_SECONDARY[ex.id] ?? [];
}

/** Stufen 0–4 je Wochen-Sätze */
export const LEVELS = [
  { min: 0, label: '0' },
  { min: 0.01, label: '1–3' },
  { min: 4, label: '4–7' },
  { min: 8, label: '8–11' },
  { min: 12, label: '12+' },
];

export function levelFor(setsPerWeek) {
  if (!(setsPerWeek > 0)) return 0;
  if (setsPerWeek < 4) return 1;
  if (setsPerWeek < 8) return 2;
  if (setsPerWeek < 12) return 3;
  return 4;
}

/**
 * Belastung je Gruppe für die übergebenen (abgeschlossenen) Trainings.
 * exMap: Map exerciseId → Übung (für Muskelgruppe und Mitbeteiligung)
 * Ergebnis: Map Gruppe → { sets, parts: Map Übungsname → Sätze }
 */
export function muscleLoad(sessions, exMap) {
  const load = new Map(MAP_GROUPS.map((g) => [g, { sets: 0, parts: new Map() }]));
  const add = (group, amount, name) => {
    const e = load.get(group);
    if (!e || !amount) return;
    e.sets += amount;
    e.parts.set(name, (e.parts.get(name) || 0) + amount);
  };
  for (const s of sessions) {
    for (const it of s.items) {
      const done = it.sets.filter((x) => x.done).length;
      if (!done) continue;
      const ex = exMap.get(it.exerciseId);
      const primary = ex?.muscleGroup;
      const name = it.exerciseName;
      if (primary === 'Ganzkörper') MAP_GROUPS.forEach((g) => add(g, done * 0.25, name));
      else add(primary, done, name);
      for (const g of secondaryOf(ex)) if (g !== primary) add(g, done * 0.5, name);
    }
  }
  for (const e of load.values()) e.sets = Math.round(e.sets * 10) / 10;
  return load;
}

export function fmtSets(n) {
  return String(Math.round(n * 10) / 10).replace('.', ',');
}
