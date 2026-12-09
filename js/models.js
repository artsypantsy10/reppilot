// Datenmodell: Aufzählungen, Beschriftungen und Fabrikfunktionen.
import { uuid } from './util.js';

export const MUSCLE_GROUPS = [
  'Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Unterarme',
  'Bauch', 'Beine', 'Gesäß', 'Waden', 'Ganzkörper', 'Cardio',
];

export const EQUIPMENT = [
  'Körpergewicht', 'Kurzhanteln', 'Langhantel', 'Kettlebell', 'Maschine',
  'Kabelzug', 'Widerstandsband', 'Klimmzugstange', 'Bank', 'Sonstiges',
];

/** Art der Messung einer Übung und welche Felder ein Satz dann hat. */
export const TRACKING_TYPES = {
  reps: { label: 'Wiederholungen', hint: 'z. B. Liegestütze', fields: ['reps'] },
  weight_reps: { label: 'Gewicht + Wdh.', hint: 'z. B. Bizeps-Curls', fields: ['weight', 'reps'] },
  time: { label: 'Zeit', hint: 'z. B. Plank', fields: ['duration'] },
  distance: { label: 'Distanz', hint: 'z. B. Laufen', fields: ['distance', 'duration'] },
};

export const SET_FIELDS = {
  reps: { label: 'Wdh.', inputmode: 'numeric', def: 10 },
  weight: { label: 'kg', inputmode: 'decimal', def: 20 },
  duration: { label: 'Sek.', inputmode: 'numeric', def: 30 },
  distance: { label: 'Meter', inputmode: 'numeric', def: 1000 },
};

export function fieldsFor(trackingType) {
  return (TRACKING_TYPES[trackingType] || TRACKING_TYPES.reps).fields;
}

export function defaultSet(trackingType) {
  const set = {};
  for (const f of fieldsFor(trackingType)) set[f] = SET_FIELDS[f].def;
  if (trackingType === 'distance') set.duration = null; // Zeit optional
  return set;
}

/**
 * Übung
 * { id, name, description, muscleGroup, equipment, trackingType,
 *   notes, image (Blob|null), builtIn (bool), poseRuleId (für Kamera-Tracking, Schritt 3),
 *   createdAt, updatedAt, rev, deletedAt }
 */
export function newExercise(partial = {}) {
  return {
    id: uuid(),
    name: '',
    description: '',
    muscleGroup: 'Ganzkörper',
    equipment: 'Körpergewicht',
    trackingType: 'reps',
    notes: '',
    image: null,
    builtIn: false,
    poseRuleId: null,
    deletedAt: null,
    ...partial,
  };
}

/**
 * Workout (= Vorlage)
 * { id, name, notes, items: WorkoutItem[], createdAt, updatedAt, rev, deletedAt }
 *
 * WorkoutItem
 * { id, exerciseId, supersetGroup (string|null), restSec, sets: [{ reps, weight, duration, distance }] }
 * Aufeinanderfolgende Items mit gleicher supersetGroup bilden einen Supersatz.
 */
export function newWorkout(partial = {}) {
  return { id: uuid(), name: 'Neues Workout', notes: '', items: [], deletedAt: null, ...partial };
}

export function newWorkoutItem(exercise) {
  const tt = exercise?.trackingType || 'reps';
  const set = defaultSet(tt);
  if (tt === 'reps' || tt === 'weight_reps') {
    return { id: uuid(), exerciseId: exercise.id, supersetGroup: null, restSec: 90, sets: [{ ...set }, { ...set }, { ...set }] };
  }
  return { id: uuid(), exerciseId: exercise.id, supersetGroup: null, restSec: 60, sets: [{ ...set }] };
}

/**
 * Plan-Eintrag (Kalender)
 * { id, workoutId, date: 'YYYY-MM-DD', repeatWeekly (bool), skipDates: string[], untilDate: string|null }
 */
export function newPlanEntry(partial = {}) {
  return { id: uuid(), workoutId: null, date: null, repeatWeekly: false, skipDates: [], untilDate: null, deletedAt: null, ...partial };
}

/**
 * Supersätze aufräumen: Eine Gruppe gilt nur für zusammenhängende Items (mind. 2).
 * Einzelne Items verlieren die Gruppe, getrennte Teile bekommen eine neue ID.
 */
export function normalizeSupersets(items) {
  const seen = new Set();
  let i = 0;
  while (i < items.length) {
    const g = items[i].supersetGroup;
    if (!g) { i++; continue; }
    let j = i;
    while (j + 1 < items.length && items[j + 1].supersetGroup === g) j++;
    if (j === i) {
      items[i].supersetGroup = null;
    } else if (seen.has(g)) {
      const ng = uuid();
      for (let k = i; k <= j; k++) items[k].supersetGroup = ng;
      seen.add(ng);
    } else {
      seen.add(g);
    }
    i = j + 1;
  }
  return items;
}

export const SUPERSET_COLORS = ['#5cc8ff', '#ff9f5c', '#c08bff', '#ff6fae', '#5cffb1'];

/** Liefert pro Supersatz-ID: Buchstabe, Farbe, erste/letzte Position. */
export function supersetInfo(items) {
  const info = new Map();
  items.forEach((it, idx) => {
    if (!it.supersetGroup) return;
    let g = info.get(it.supersetGroup);
    if (!g) {
      const n = info.size;
      g = { letter: String.fromCharCode(65 + (n % 26)), color: SUPERSET_COLORS[n % SUPERSET_COLORS.length], first: idx, last: idx };
      info.set(it.supersetGroup, g);
    }
    g.last = idx;
  });
  return info;
}

/** Grobe Dauer eines Workouts in Sekunden (Arbeitszeit + Pausen). */
export function estimateWorkoutSeconds(workout, exMap) {
  let total = 0;
  const items = workout.items || [];
  items.forEach((it, idx) => {
    const ex = exMap.get(it.exerciseId);
    const tt = ex?.trackingType || 'reps';
    const inSupersetNotLast = it.supersetGroup && items[idx + 1]?.supersetGroup === it.supersetGroup;
    for (const s of it.sets || []) {
      if (tt === 'time') total += s.duration || 30;
      else if (tt === 'distance') total += s.duration || ((s.distance || 0) / 1000) * 360;
      else total += Math.max(20, (s.reps || 10) * 3);
      if (!inSupersetNotLast) total += it.restSec || 0;
      total += 10; // Umbauen/Vorbereiten
    }
  });
  return total;
}

export function workoutSummary(workout, exMap) {
  const items = workout.items || [];
  const sets = items.reduce((n, it) => n + (it.sets?.length || 0), 0);
  const min = Math.max(1, Math.round(estimateWorkoutSeconds(workout, exMap) / 60));
  if (!items.length) return 'Noch keine Übungen';
  return `${items.length} ${items.length === 1 ? 'Übung' : 'Übungen'} · ${sets} Sätze · ca. ${min} Min`;
}

export function duplicateWorkout(w) {
  const groupMap = new Map();
  const items = (w.items || []).map((it) => {
    let g = null;
    if (it.supersetGroup) {
      if (!groupMap.has(it.supersetGroup)) groupMap.set(it.supersetGroup, uuid());
      g = groupMap.get(it.supersetGroup);
    }
    return { ...it, id: uuid(), supersetGroup: g, sets: (it.sets || []).map((s) => ({ ...s })) };
  });
  return newWorkout({ name: `${w.name} (Kopie)`, notes: w.notes || '', items });
}
