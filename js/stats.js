// Statistik-Logik (ohne UI): Kennzahlen pro Übung, persönliche Rekorde, Wochen/Monate, Streak.
import * as db from './db.js';
import { startOfWeek, addDays, toISODate } from './util.js';

/**
 * Geschätztes 1RM (Maximalkraft für 1 Wiederholung) nach Epley: Gewicht × (1 + Wdh. / 30).
 * Über 12 Wiederholungen wird die Schätzung ungenau → dann kein Wert.
 */
export function e1rm(weight, reps) {
  if (!weight || !reps || reps < 1 || reps > 12) return null;
  if (reps === 1) return weight;
  return Math.round(weight * (1 + reps / 30) * 10) / 10;
}

/** Rekordarten je Messart. better: größer ist besser. */
export const RECORD_TYPES = {
  maxWeight: { label: 'Höchstes Gewicht', unit: 'kg', types: ['weight_reps'] },
  e1rm: { label: 'Geschätztes 1RM', unit: 'kg', types: ['weight_reps'] },
  volume: { label: 'Bestes Volumen (Einheit)', unit: 'kg', types: ['weight_reps'] },
  maxReps: { label: 'Meiste Wdh. (Satz)', unit: 'Wdh.', types: ['reps'] },
  totalReps: { label: 'Meiste Wdh. (Einheit)', unit: 'Wdh.', types: ['reps'] },
  maxDuration: { label: 'Längste Zeit', unit: 's', types: ['time'] },
  maxDistance: { label: 'Weiteste Distanz', unit: 'm', types: ['distance'] },
};

export function recordTypesFor(trackingType) {
  return Object.entries(RECORD_TYPES).filter(([, r]) => r.types.includes(trackingType)).map(([k]) => k);
}

export async function doneSessions() {
  return (await db.getAll('sessions')).filter((s) => s.status === 'done').sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** Kennzahlen einer Übung in einer Einheit (nur erledigte Sätze). null, wenn nichts erledigt. */
export function itemMetrics(item) {
  const sets = item.sets.filter((s) => s.done && s.actual).map((s) => s.actual);
  if (!sets.length) return null;
  const m = { sets: sets.length, maxWeight: null, e1rm: null, volume: 0, maxReps: null, totalReps: 0, maxDuration: null, maxDistance: null, bestSet: null };
  for (const v of sets) {
    const w = v.weight || 0;
    const r = v.reps || 0;
    m.totalReps += r;
    if (r && (m.maxReps == null || r > m.maxReps)) m.maxReps = r;
    if (item.trackingType === 'weight_reps') {
      m.volume += w * r;
      if (r > 0 && (m.maxWeight == null || w > m.maxWeight)) m.maxWeight = w;
      const est = e1rm(w, r);
      if (est != null && (m.e1rm == null || est > m.e1rm)) { m.e1rm = est; m.bestSet = v; }
    }
    if (v.duration != null && (m.maxDuration == null || v.duration > m.maxDuration)) m.maxDuration = v.duration;
    if (v.distance != null && (m.maxDistance == null || v.distance > m.maxDistance)) m.maxDistance = v.distance;
  }
  m.volume = Math.round(m.volume * 10) / 10;
  if (!m.bestSet) m.bestSet = sets.reduce((a, b) => ((b.reps || 0) > (a.reps || 0) ? b : a));
  return m;
}

/** Verlauf einer Übung: ein Punkt pro Einheit (chronologisch). */
export function exerciseSeries(sessions, exerciseId) {
  const out = [];
  for (const s of sessions) {
    // Kommt eine Übung mehrfach im Workout vor, werden ihre Sätze zusammengefasst
    const items = s.items.filter((it) => it.exerciseId === exerciseId);
    if (!items.length) continue;
    const merged = { ...items[0], sets: items.flatMap((it) => it.sets) };
    const m = itemMetrics(merged);
    if (m) out.push({ date: s.startedAt, sessionId: s.id, workoutName: s.workoutName, trackingType: merged.trackingType, ...m });
  }
  return out;
}

/**
 * Alle Rekorde chronologisch neu berechnen.
 * current: Map 'exerciseId:typ' → { value, sessionId, date }
 * events:  jede Verbesserung (mit vorherigem Wert). Der allererste Wert einer Übung ist kein „Rekord-Ereignis“.
 */
export function computeRecords(sessions) {
  const current = new Map();
  const events = [];
  for (const s of sessions) {
    const perEx = new Map();
    for (const it of s.items) {
      const prev = perEx.get(it.exerciseId);
      perEx.set(it.exerciseId, prev ? { ...prev, sets: [...prev.sets, ...it.sets] } : { ...it });
    }
    for (const [exerciseId, item] of perEx) {
      const m = itemMetrics(item);
      if (!m) continue;
      for (const type of recordTypesFor(item.trackingType)) {
        const value = m[type];
        if (value == null || value === 0) continue;
        const key = `${exerciseId}:${type}`;
        const before = current.get(key);
        if (!before || value > before.value) {
          current.set(key, { exerciseId, type, value, sessionId: s.id, date: s.startedAt, exerciseName: item.exerciseName });
          if (before) events.push({ exerciseId, exerciseName: item.exerciseName, type, value, prev: before.value, sessionId: s.id, date: s.startedAt });
        }
      }
    }
  }
  return { current, events };
}

/** Rekorde neu berechnen und im Store `records` ablegen (feste IDs → sync-fähig). */
export async function rebuildRecords() {
  const sessions = await doneSessions();
  const { current, events } = computeRecords(sessions);
  const existing = await db.getAll('records', { includeDeleted: true });
  const keep = new Set();
  for (const [key, r] of current) {
    keep.add(key);
    const old = existing.find((e) => e.id === key);
    if (!old || old.deletedAt || old.value !== r.value || old.sessionId !== r.sessionId) {
      await db.put('records', { ...(old || {}), id: key, ...r, achievedAt: r.date, deletedAt: null });
    }
  }
  for (const e of existing) if (!keep.has(e.id) && !e.deletedAt) await db.softDelete('records', e.id);
  return { current, events };
}

/** Bestwerte für die Live-Erkennung im Training: Map 'exerciseId:typ' → Wert */
export async function bestValues() {
  const recs = await db.getAll('records');
  return new Map(recs.map((r) => [r.id, r.value]));
}

// ---------- Zeiträume ----------
export function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
export function addMonths(d, n) {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

export function summarize(sessions) {
  let volume = 0;
  let seconds = 0;
  let sets = 0;
  let reps = 0;
  for (const s of sessions) {
    if (s.endedAt) seconds += Math.max(0, (new Date(s.endedAt) - new Date(s.startedAt)) / 1000);
    for (const it of s.items) {
      for (const set of it.sets) {
        if (!set.done || !set.actual) continue;
        sets++;
        reps += set.actual.reps || 0;
        if (it.trackingType === 'weight_reps') volume += (set.actual.weight || 0) * (set.actual.reps || 0);
      }
    }
  }
  return { count: sessions.length, volume: Math.round(volume), seconds: Math.round(seconds), sets, reps };
}

export function sessionsBetween(sessions, from, to) {
  return sessions.filter((s) => {
    const d = new Date(s.startedAt);
    return d >= from && d < to;
  });
}

/** Buckets für Balkendiagramme: letzte n Wochen bzw. Monate bis einschließlich `end`. */
export function buckets(sessions, mode, n, end = new Date()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const from = mode === 'month' ? addMonths(startOfMonth(end), -i) : addDays(startOfWeek(end), -7 * i);
    const to = mode === 'month' ? addMonths(from, 1) : addDays(from, 7);
    out.push({ from, to, ...summarize(sessionsBetween(sessions, from, to)) });
  }
  return out;
}

/**
 * Streak = Wochen in Folge mit mindestens einem Training.
 * Die laufende Woche zählt mit, sobald trainiert wurde – sie bricht die Serie aber nicht, solange sie noch läuft.
 */
export function weekStreak(sessions, now = new Date()) {
  const weeks = new Set(sessions.map((s) => toISODate(startOfWeek(new Date(s.startedAt)))));
  let wk = startOfWeek(now);
  let streak = 0;
  if (weeks.has(toISODate(wk))) streak++;
  wk = addDays(wk, -7);
  while (weeks.has(toISODate(wk))) {
    streak++;
    wk = addDays(wk, -7);
  }
  return streak;
}

/** Trainingstage in Folge (heute zählt, bricht aber nicht, solange der Tag läuft). */
export function dayStreak(sessions, now = new Date()) {
  const days = new Set(sessions.map((s) => toISODate(new Date(s.startedAt))));
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let streak = days.has(toISODate(d)) ? 1 : 0;
  d = addDays(d, -1);
  while (days.has(toISODate(d))) { streak++; d = addDays(d, -1); }
  return streak;
}
