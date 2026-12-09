// Trainings-Logik (ohne UI): Trainingseinheit (Session) anlegen, Ablauf berechnen, Statistik.
//
// Session
// { id, workoutId, workoutName, status: 'active'|'done', startedAt, endedAt, notes,
//   plan: { entryId, date } | null,
//   current: 'itemId:setIdx' | null,          // aktueller Satz
//   rest: { endsAt (ms), total (s), lastKey } | null,   // laufende Pause
//   items: [{ id, sourceItemId, exerciseId, exerciseName, trackingType, supersetGroup, restSec,
//             mode: 'manual'|'camera',
//             sets: [{ target: {reps, weight, duration, distance}, actual: {...}|null,
//                      done, skipped, completedAt, source: 'manual'|'camera'|null }] }] }

import * as db from './db.js';
import { uuid, nowISO, formatNum, formatDuration } from './util.js';
import { fieldsFor } from './models.js';

export function createSession(workout, exMap, plan = null) {
  return {
    id: uuid(),
    workoutId: workout.id,
    workoutName: workout.name,
    status: 'active',
    startedAt: nowISO(),
    endedAt: null,
    notes: '',
    plan,
    current: null,
    rest: null,
    deletedAt: null,
    items: (workout.items || [])
      .filter((it) => exMap.has(it.exerciseId) && (it.sets || []).length)
      .map((it) => {
        const ex = exMap.get(it.exerciseId);
        return {
          id: uuid(),
          sourceItemId: it.id,
          exerciseId: it.exerciseId,
          exerciseName: ex.name,
          trackingType: ex.trackingType || 'reps',
          supersetGroup: it.supersetGroup || null,
          restSec: it.restSec ?? 90,
          mode: 'manual',
          sets: it.sets.map((s) => ({ target: { ...s }, actual: null, done: false, skipped: false, completedAt: null, source: null })),
        };
      }),
  };
}

/**
 * Reihenfolge aller Sätze. Normale Übung: Satz 1, Pause, Satz 2 …
 * Supersatz (A+B): A1, B1, Pause, A2, B2, Pause … (Pause nach der letzten Übung der Runde)
 */
export function buildSteps(items) {
  const steps = [];
  let i = 0;
  while (i < items.length) {
    const g = items[i].supersetGroup;
    let j = i;
    if (g) while (j + 1 < items.length && items[j + 1].supersetGroup === g) j++;
    const group = items.slice(i, j + 1).map((it, k) => ({ it, idx: i + k }));
    const lastOfGroup = group[group.length - 1].it;
    const rounds = Math.max(...group.map((x) => x.it.sets.length));
    for (let r = 0; r < rounds; r++) {
      const members = group.filter((x) => x.it.sets.length > r);
      members.forEach((x, m) => {
        const lastInRound = m === members.length - 1;
        steps.push({
          itemIdx: x.idx,
          setIdx: r,
          key: `${x.it.id}:${r}`,
          rest: lastInRound ? lastOfGroup.restSec || 0 : x.it.restSec || 0,
          superset: group.length > 1,
        });
      });
    }
    i = j + 1;
  }
  if (steps.length) steps[steps.length - 1].rest = 0;
  return steps;
}

export const setOf = (session, step) => session.items[step.itemIdx].sets[step.setIdx];
export const isClosed = (session, step) => {
  const s = setOf(session, step);
  return s.done || s.skipped;
};

export function currentIndex(session, steps) {
  const i = steps.findIndex((s) => s.key === session.current);
  if (i >= 0) return i;
  return steps.findIndex((s) => !isClosed(session, s));
}

/** Nächster offener Satz nach idx (danach von vorne). -1 = alles erledigt. */
export function nextOpenAfter(session, steps, idx) {
  for (let k = idx + 1; k < steps.length; k++) if (!isClosed(session, steps[k])) return k;
  for (let k = 0; k < idx; k++) if (!isClosed(session, steps[k])) return k;
  return -1;
}

export function valuesOf(set) {
  return set.actual || set.target;
}

/** „20 kg × 10“, „10 Wdh.“, „45 s“, „1000 m · 5 min“ */
export function formatValues(v, tt) {
  if (!v) return '–';
  switch (tt) {
    case 'weight_reps': return `${formatNum(v.weight ?? 0)} kg × ${v.reps ?? 0}`;
    case 'time': return formatDuration(v.duration ?? 0);
    case 'distance': return `${formatNum(v.distance ?? 0)} m${v.duration ? ` · ${formatDuration(v.duration)}` : ''}`;
    default: return `${v.reps ?? 0} Wdh.`;
  }
}

export function cleanValues(values, tt) {
  const out = {};
  for (const f of fieldsFor(tt)) out[f] = values[f] ?? null;
  return out;
}

export function sessionStats(session) {
  let doneSets = 0;
  let totalSets = 0;
  let volume = 0;
  let reps = 0;
  for (const it of session.items) {
    for (const s of it.sets) {
      totalSets++;
      if (!s.done) continue;
      doneSets++;
      const v = s.actual || {};
      if (v.reps) reps += v.reps;
      if (it.trackingType === 'weight_reps') volume += (v.weight || 0) * (v.reps || 0);
    }
  }
  const end = session.endedAt ? new Date(session.endedAt) : new Date();
  const seconds = Math.max(0, Math.round((end - new Date(session.startedAt)) / 1000));
  return { doneSets, totalSets, volume, reps, seconds };
}

export function formatClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export async function findActiveSession() {
  const all = await db.getAll('sessions');
  return all.filter((s) => s.status === 'active').sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] || null;
}

/** Werte vom letzten abgeschlossenen Training pro Übung: Map exerciseId → [Werte je Satz] */
export async function lastPerformance(exerciseIds, excludeSessionId) {
  const ids = new Set(exerciseIds);
  const sessions = (await db.getAll('sessions'))
    .filter((s) => s.status === 'done' && s.id !== excludeSessionId)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const map = new Map();
  for (const s of sessions) {
    for (const it of s.items) {
      if (!ids.has(it.exerciseId) || map.has(it.exerciseId)) continue;
      const done = it.sets.filter((x) => x.done).map((x) => x.actual);
      if (done.length) map.set(it.exerciseId, { date: s.startedAt, sets: done });
    }
    if (map.size === ids.size) break;
  }
  return map;
}

/** Tatsächliche Werte als neue Vorgaben ins Workout übernehmen. */
export async function applyToTemplate(session) {
  const w = await db.get('workouts', session.workoutId);
  if (!w || w.deletedAt) return false;
  for (const sit of session.items) {
    const wit = w.items.find((x) => x.id === sit.sourceItemId);
    if (!wit) continue;
    wit.sets = sit.sets.map((s) => ({ ...(s.done ? { ...s.target, ...s.actual } : s.target) }));
  }
  await db.put('workouts', w);
  return true;
}

/** Erledigte Plan-Einträge: Set aus 'entryId|YYYY-MM-DD' */
export async function donePlanKeys() {
  const all = await db.getAll('sessions');
  return new Set(all.filter((s) => s.status === 'done' && s.plan).map((s) => `${s.plan.entryId}|${s.plan.date}`));
}

// ---------- Einstellungen ----------
export const TRAINING_DEFAULTS = { sound: true, countdown: true, speech: false, keepAwake: true, countAloud: true, modelQuality: 'lite' };

export async function getTrainingSettings() {
  return { ...TRAINING_DEFAULTS, ...((await db.getSetting('training', {})) || {}) };
}

export async function setTrainingSetting(key, value) {
  const s = await getTrainingSettings();
  s[key] = value;
  await db.setSetting('training', s);
}
