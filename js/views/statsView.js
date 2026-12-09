// Statistik-Startseite: Woche/Monat, Streak, Trainings-Diagramm, neue Rekorde, Übungen, Verlauf, Körperdaten.
import { h, icon, pageHead, emptyState, cls } from '../ui.js';
import * as db from '../db.js';
import { navigate } from '../router.js';
import { addDays, startOfWeek, isoWeek, formatDate } from '../util.js';
import { doneSessions, computeRecords, summarize, sessionsBetween, buckets, weekStreak, startOfMonth, addMonths, RECORD_TYPES } from '../stats.js';
import { barChart } from '../charts.js';
import { fmtInt, fmtKg, fmtHours, fmtDay } from '../format.js';
import { formatRecordValue } from './exerciseStats.js';
import { muscleCard } from './muscleCard.js';

/** Von außen (z. B. Plan) die aktuelle Woche öffnen */
export function showCurrentWeek() {
  mode = 'week';
  offset = 0;
}

let mode = 'week';
let offset = 0;
let showAll = false;

export async function statsView() {
  const sessions = await doneSessions();
  const body = (await db.getAll('bodyMetrics')).sort((a, b) => b.date.localeCompare(a.date));
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  const now = new Date();

  const periodEl = h('div');
  const toggle = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Zeitraum' });

  function range() {
    if (mode === 'week') {
      const from = addDays(startOfWeek(now), 7 * offset);
      const to = addDays(from, 7);
      return { from, to, label: `KW ${isoWeek(from)} · ${formatDate(from)} – ${formatDate(addDays(to, -1))}`, prevLabel: 'Vorwoche' };
    }
    const from = addMonths(startOfMonth(now), offset);
    const to = addMonths(from, 1);
    return { from, to, label: from.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }), prevLabel: 'Vormonat' };
  }

  function delta(cur, prev, fmt) {
    const d = cur - prev;
    if (!prev && !cur) return null;
    if (d === 0) return h('span', { class: 'delta' }, `wie ${range().prevLabel}`);
    return h('span', { class: cls('delta', d > 0 ? 'up' : 'down') }, `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} ggü. ${range().prevLabel}`);
  }

  function renderPeriod() {
    toggle.replaceChildren(...[['week', 'Woche'], ['month', 'Monat']].map(([v, l]) =>
      h('button', { class: cls('seg', mode === v && 'active'), role: 'radio', 'aria-checked': String(mode === v), onclick: () => { mode = v; offset = 0; renderPeriod(); } }, l)));
    const r = range();
    const prevFrom = mode === 'week' ? addDays(r.from, -7) : addMonths(r.from, -1);
    const cur = summarize(sessionsBetween(sessions, r.from, r.to));
    const prev = summarize(sessionsBetween(sessions, prevFrom, r.from));
    const tile = (label, value, d) => h('div', { class: 'stat' }, h('strong', null, value), h('span', null, label), d);
    const series = buckets(sessions, mode, 12, addDays(r.to, -1)).map((b) => ({
      label: mode === 'week' ? `${isoWeek(b.from)}` : b.from.toLocaleDateString('de-DE', { month: 'short' }).replace('.', ''),
      value: b.count,
      current: b.from.getTime() === r.from.getTime(),
      tipTitle: `${b.count} ${b.count === 1 ? 'Training' : 'Trainings'}`,
      tip: `${mode === 'week' ? `KW ${isoWeek(b.from)}` : b.from.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })} · ${fmtKg(b.volume)}`,
    }));
    periodEl.replaceChildren(
      h('div', { class: 'week-nav' },
        h('button', { class: 'icon-btn big', 'aria-label': 'Früher', onclick: () => { offset--; renderPeriod(); } }, icon('chevronLeft', 28)),
        h('div', { class: 'week-label' }, h('strong', null, offset === 0 ? (mode === 'week' ? 'Diese Woche' : 'Dieser Monat') : r.label.split(' · ')[0]), h('span', null, offset === 0 || mode === 'month' ? r.label.split(' · ').pop() : r.label.split(' · ')[1])),
        h('button', { class: 'icon-btn big', 'aria-label': 'Später', disabled: offset >= 0, onclick: () => { offset++; renderPeriod(); } }, icon('chevronRight', 28))),
      h('div', { class: 'stats' },
        tile('Trainings', fmtInt(cur.count), delta(cur.count, prev.count, fmtInt)),
        tile('Volumen', fmtKg(cur.volume), delta(cur.volume, prev.volume, fmtKg)),
        tile('Trainingszeit', fmtHours(cur.seconds)),
        tile('Sätze', fmtInt(cur.sets))),
      muscleCard({
        sessions: sessionsBetween(sessions, r.from, r.to),
        exMap,
        weeks: mode === 'week' ? 1 : (r.to - r.from) / (7 * 86400000),
        title: mode === 'week' ? (offset === 0 ? 'Muskeln diese Woche' : 'Muskeln in dieser Woche') : 'Muskeln (Ø pro Woche)',
      }),
      h('section', { class: 'card chart-card' },
        h('h2', null, `Trainings pro ${mode === 'week' ? 'Woche (KW)' : 'Monat'}`),
        barChart(series, { ariaLabel: 'Trainings pro Zeitraum', format: fmtInt }))
    );
  }

  if (!sessions.length) {
    const el = h('div', { class: 'page' }, pageHead('Statistik'),
      emptyState('chart', 'Noch keine Trainings', 'Sobald du ein Training gespeichert hast, siehst du hier Verlauf, Diagramme und persönliche Rekorde.'),
      bodyCard(body));
    return { el, tab: 'stats', title: 'Statistik' };
  }

  renderPeriod();
  const streak = weekStreak(sessions, now);
  const { events } = computeRecords(sessions);
  const recent = events.slice(-6).reverse();

  // Übungen mit Daten
  const exInfo = new Map();
  for (const s of sessions) {
    for (const it of s.items) {
      if (!it.sets.some((x) => x.done)) continue;
      const e = exInfo.get(it.exerciseId) || { id: it.exerciseId, name: it.exerciseName, count: 0, last: null };
      e.count++;
      e.last = s.startedAt;
      e.name = it.exerciseName;
      exInfo.set(it.exerciseId, e);
    }
  }
  const exList = [...exInfo.values()].sort((a, b) => b.last.localeCompare(a.last));

  const historyEl = h('div', { class: 'list' });
  function renderHistory() {
    const list = [...sessions].reverse();
    const shown = showAll ? list : list.slice(0, 10);
    historyEl.replaceChildren(
      ...shown.map((s) => {
        const sum = summarize([s]);
        return h('button', { class: 'row', onclick: () => navigate(`/history/${s.id}`) },
          h('div', { class: 'row-main' },
            h('div', { class: 'row-title' }, s.workoutName),
            h('div', { class: 'row-sub' }, `${fmtDay(s.startedAt)} · ${fmtHours(sum.seconds)} · ${sum.sets} Sätze${sum.volume ? ` · ${fmtKg(sum.volume)}` : ''}`)),
          icon('chevronRight'));
      }),
      list.length > 10 ? h('button', { class: 'btn btn-ghost btn-block', onclick: () => { showAll = !showAll; renderHistory(); } }, showAll ? 'Weniger anzeigen' : `Alle ${list.length} Trainings anzeigen`) : null
    );
  }
  renderHistory();

  const el = h(
    'div',
    { class: 'page' },
    pageHead('Statistik'),
    h('div', { class: 'stats-toggle' }, toggle),
    periodEl,
    h('div', { class: 'card streak' },
      h('div', { class: 'streak-icon' }, icon('flame', 30)),
      h('div', null, h('strong', null, streak === 1 ? '1 Woche in Folge' : `${streak} Wochen in Folge`),
        h('span', { class: 'muted small' }, streak ? 'mit mindestens einem Training' : 'Trainiere diese Woche, um eine Serie zu starten'))),
    recent.length
      ? h('section', { class: 'card' },
          h('h2', null, icon('trophy'), 'Neueste Rekorde'),
          h('div', { class: 'pr-list' }, recent.map((e) =>
            h('button', { class: 'pr-row', onclick: () => navigate(`/stats/exercise/${e.exerciseId}`) },
              h('div', null, h('strong', null, e.exerciseName), h('span', { class: 'muted small' }, `${RECORD_TYPES[e.type].label} · ${fmtDay(e.date)}`)),
              h('div', { class: 'pr-val' }, h('strong', null, formatRecordValue(e.type, e.value)), h('span', { class: 'muted small' }, `vorher ${formatRecordValue(e.type, e.prev)}`))))))
      : null,
    h('h2', { class: 'section-title' }, 'Übungen'),
    h('div', { class: 'list' }, exList.map((e) =>
      h('button', { class: 'row', onclick: () => navigate(`/stats/exercise/${e.id}`) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, e.name), h('div', { class: 'row-sub' }, `${e.count} ${e.count === 1 ? 'Einheit' : 'Einheiten'} · zuletzt ${fmtDay(e.last)}`)),
        icon('chevronRight')))),
    h('h2', { class: 'section-title' }, 'Trainingsverlauf'),
    historyEl,
    bodyCard(body)
  );
  return { el, tab: 'stats', title: 'Statistik' };
}

function bodyCard(body) {
  const last = body.find((b) => b.weight != null);
  return h('button', { class: 'card body-card', onclick: () => navigate('/body') },
    h('div', { class: 'streak-icon' }, icon('scale', 28)),
    h('div', { class: 'row-main' }, h('strong', null, 'Körperdaten'),
      h('span', { class: 'muted small' }, last ? `${String(last.weight).replace('.', ',')} kg am ${fmtDay(last.date)}` : 'Körpergewicht und Maße erfassen')),
    icon('chevronRight'));
}
