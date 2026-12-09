// CSV-Export im Format für deutsches Excel/Numbers: Semikolon als Trenner, Komma als Dezimalzeichen, UTF-8 mit BOM.
import * as db from './db.js';
import { doneSessions, e1rm } from './stats.js';
import { BODY_FIELDS } from './views/body.js';

const num = (v) => (v == null || v === '' ? '' : String(Math.round(v * 100) / 100).replace('.', ','));
const cell = (v) => {
  const s = v == null ? '' : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows) => '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
const TYPE_LABELS = { reps: 'Wiederholungen', weight_reps: 'Gewicht + Wdh.', time: 'Zeit', distance: 'Distanz' };

/** Eine Zeile pro Satz */
export async function trainingCsv() {
  const rows = [['Datum', 'Uhrzeit', 'Workout', 'Übung', 'Messart', 'Satz', 'Status', 'Gewicht (kg)', 'Wiederholungen', 'Zeit (s)', 'Distanz (m)', 'Volumen (kg)', 'Geschätztes 1RM (kg)', 'Erfasst per', 'Rekord', 'Notiz zum Training']];
  for (const s of await doneSessions()) {
    const d = new Date(s.startedAt);
    const date = d.toLocaleDateString('de-DE', { year: 'numeric', month: '2-digit', day: '2-digit' });
    const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    for (const it of s.items) {
      it.sets.forEach((set, i) => {
        const v = set.actual || {};
        const isW = it.trackingType === 'weight_reps';
        rows.push([
          date, time, s.workoutName, it.exerciseName, TYPE_LABELS[it.trackingType] || it.trackingType, i + 1,
          set.done ? 'erledigt' : 'ausgelassen',
          num(set.done && isW ? v.weight : null), set.done ? (v.reps ?? '') : '', num(set.done ? v.duration : null), num(set.done ? v.distance : null),
          num(set.done && isW ? (v.weight || 0) * (v.reps || 0) : null), num(set.done && isW ? e1rm(v.weight, v.reps) : null),
          set.done ? (set.source === 'camera' ? 'Kamera' : 'manuell') : '', set.pr?.length ? 'ja' : '', i === 0 && it === s.items[0] ? s.notes || '' : '',
        ]);
      });
    }
  }
  return toCsv(rows);
}

export async function bodyCsv() {
  const rows = [['Datum', ...BODY_FIELDS.map(([, l, u]) => `${l} (${u})`)]];
  const all = (await db.getAll('bodyMetrics')).sort((a, b) => a.date.localeCompare(b.date));
  for (const e of all) {
    const [y, m, d] = e.date.split('-');
    rows.push([`${d}.${m}.${y}`, ...BODY_FIELDS.map(([k]) => num(e[k]))]);
  }
  return toCsv(rows);
}
