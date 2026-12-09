// Statistik einer Übung: Diagramm (Gewicht, Wdh., Volumen, 1RM …), Rekorde, Einheiten-Tabelle.
import { h, icon, pageHead, emptyState, cls } from '../ui.js';
import * as db from '../db.js';
import { navigate, back } from '../router.js';
import { formatDuration, formatNum } from '../util.js';
import { doneSessions, exerciseSeries, computeRecords, recordTypesFor, RECORD_TYPES } from '../stats.js';
import { lineChart } from '../charts.js';
import { formatValues } from '../training.js';
import { fmtKg, fmtDay } from '../format.js';

const METRICS = {
  weight_reps: [['e1rm', '1RM'], ['maxWeight', 'Gewicht'], ['volume', 'Volumen'], ['totalReps', 'Wdh.']],
  reps: [['maxReps', 'Bester Satz'], ['totalReps', 'Wdh. gesamt']],
  time: [['maxDuration', 'Zeit']],
  distance: [['maxDistance', 'Distanz']],
};

export function formatRecordValue(type, v) {
  if (v == null) return '–';
  switch (type) {
    case 'maxWeight': case 'e1rm': case 'volume': return fmtKg(v);
    case 'maxDuration': return formatDuration(v);
    case 'maxDistance': return `${formatNum(v)} m`;
    default: return `${v} Wdh.`;
  }
}

const metricState = new Map(); // gewählte Kennzahl pro Übung merken

export async function exerciseStatsView({ id }) {
  const ex = await db.get('exercises', id);
  const sessions = await doneSessions();
  const series = exerciseSeries(sessions, id);
  const name = ex?.name || sessions.flatMap((s) => s.items).find((i) => i.exerciseId === id)?.exerciseName || 'Übung';
  const tt = series[series.length - 1]?.trackingType || ex?.trackingType || 'reps';
  const metrics = METRICS[tt] || METRICS.reps;
  let metric = metricState.get(id) || metrics[0][0];
  if (!metrics.some(([k]) => k === metric)) metric = metrics[0][0];

  if (!series.length) {
    const el = h('div', { class: 'page' }, pageHead(name, { back: () => back('/stats') }),
      emptyState('chart', 'Noch keine Daten', 'Für diese Übung gibt es noch kein gespeichertes Training.'));
    return { el, tab: 'stats', title: name };
  }

  const { current, events } = computeRecords(sessions);
  const myEvents = events.filter((e) => e.exerciseId === id);

  const chartWrap = h('div');
  const seg = h('div', { class: 'segmented metric-seg', role: 'radiogroup', 'aria-label': 'Kennzahl' });
  const hint = h('p', { class: 'muted small' });
  function renderChart() {
    seg.replaceChildren(...metrics.map(([k, l]) =>
      h('button', { class: cls('seg', metric === k && 'active'), role: 'radio', 'aria-checked': String(metric === k), onclick: () => { metric = k; metricState.set(id, k); renderChart(); } }, l)));
    const prSessions = new Set(myEvents.filter((e) => e.type === metric).map((e) => e.sessionId));
    const pts = series.map((p) => ({ x: p.date, y: p[metric], highlight: prSessions.has(p.sessionId), tip: `${fmtDay(p.date)}${prSessions.has(p.sessionId) ? ' · Rekord' : ''}` }));
    chartWrap.replaceChildren(lineChart(pts, { format: (v) => formatRecordValue(metric, v), ariaLabel: metrics.find(([k]) => k === metric)[1] }));
    hint.textContent = {
      e1rm: 'Geschätztes 1RM: Gewicht, das du theoretisch 1× schaffen würdest – berechnet aus deinem besten Satz (Epley-Formel, nur Sätze bis 12 Wdh.).',
      maxWeight: 'Höchstes Gewicht pro Training (Sätze mit mindestens 1 Wiederholung).',
      volume: 'Volumen = Summe aus Gewicht × Wiederholungen aller Sätze eines Trainings.',
      totalReps: 'Alle Wiederholungen dieser Übung pro Training.',
      maxReps: 'Meiste Wiederholungen in einem Satz.',
      maxDuration: 'Längster Satz pro Training.',
      maxDistance: 'Weiteste Distanz pro Training.',
    }[metric] + ' Größere Punkte = neuer Rekord.';
  }
  renderChart();

  const recTiles = recordTypesFor(tt).map((type) => {
    const r = current.get(`${id}:${type}`);
    return h('div', { class: 'stat' }, h('strong', null, formatRecordValue(type, r?.value)), h('span', null, RECORD_TYPES[type].label), r ? h('span', { class: 'delta' }, fmtDay(r.date)) : null);
  });

  const rows = [...series].reverse().map((p) => {
    const s = sessions.find((x) => x.id === p.sessionId);
    const isPR = myEvents.some((e) => e.sessionId === p.sessionId);
    return h('button', { class: 'row', onclick: () => navigate(`/history/${p.sessionId}`) },
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, fmtDay(p.date), isPR ? h('span', { class: 'pr-badge' }, icon('trophy', 14), 'Rekord') : null),
        h('div', { class: 'row-sub' }, `${p.sets} Sätze · bester: ${formatValues(p.bestSet, tt)}${p.volume ? ` · ${fmtKg(p.volume)}` : ''} · ${s?.workoutName || ''}`)),
      icon('chevronRight'));
  });

  const el = h(
    'div',
    { class: 'page' },
    pageHead(name, { back: () => back('/stats'), sub: `${series.length} ${series.length === 1 ? 'Training' : 'Trainings'}` }),
    seg,
    h('section', { class: 'card chart-card' }, chartWrap, hint),
    h('h2', { class: 'section-title' }, icon('trophy'), 'Persönliche Rekorde'),
    h('div', { class: 'stats' }, recTiles),
    h('h2', { class: 'section-title' }, 'Alle Trainings'),
    h('div', { class: 'list' }, rows),
    ex && !ex.deletedAt ? h('button', { class: 'btn btn-ghost btn-block', onclick: () => navigate(`/exercises/${id}`) }, icon('edit'), 'Übung bearbeiten') : null
  );
  return { el, tab: 'stats', title: name };
}
