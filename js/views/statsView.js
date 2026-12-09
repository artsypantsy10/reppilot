// Statistik: drei Bereiche statt einer langen Seite –
//   Überblick (Woche/Monat, Muskeln, Diagramm) · Rekorde · Verlauf (Trainings, Übungen, Körperdaten)
import { h, icon, pageHead, emptyState, cls } from '../ui.js';
import * as db from '../db.js';
import { navigate } from '../router.js';
import { addDays, startOfWeek, isoWeek, formatDate } from '../util.js';
import { doneSessions, computeRecords, summarize, sessionsBetween, buckets, weekStreak, startOfMonth, addMonths, RECORD_TYPES } from '../stats.js';
import { barChart } from '../charts.js';
import { fmtInt, fmtKg, fmtHours, fmtDay } from '../format.js';
import { formatRecordValue } from './exerciseStats.js';
import { muscleCard } from './muscleCard.js';

let section = 'overview';
let mode = 'week';
let offset = 0;
let showAll = false;

/** Von außen (z. B. Plan) die aktuelle Woche öffnen */
export function showCurrentWeek() {
  section = 'overview';
  mode = 'week';
  offset = 0;
}

export async function statsView() {
  const sessions = await doneSessions();
  const body = (await db.getAll('bodyMetrics')).sort((a, b) => b.date.localeCompare(a.date));
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  const now = new Date();

  if (!sessions.length) {
    const el = h('div', { class: 'page' }, pageHead('Statistik'),
      emptyState('chart', 'Noch keine Trainings', 'Sobald du ein Training gespeichert hast, siehst du hier Muskeln, Verlauf, Diagramme und Rekorde.'),
      bodyCard(body));
    return { el, tab: 'stats', title: 'Statistik' };
  }

  const content = h('div', { class: 'stats-content' });
  const tabs = h('div', { class: 'segmented section-tabs', role: 'tablist' });
  function renderTabs() {
    tabs.replaceChildren(...[['overview', 'Überblick'], ['records', 'Rekorde'], ['history', 'Verlauf']].map(([v, l]) =>
      h('button', { class: cls('seg', section === v && 'active'), role: 'tab', 'aria-selected': String(section === v), onclick: () => { section = v; renderTabs(); renderSection(); window.scrollTo(0, 0); } }, l)));
  }
  function renderSection() {
    content.replaceChildren(section === 'records' ? recordsSection() : section === 'history' ? historySection() : overviewSection());
  }

  // ---------- Überblick ----------
  function overviewSection() {
    const wrap = h('div', { class: 'section' });
    const range = () => {
      if (mode === 'week') {
        const from = addDays(startOfWeek(now), 7 * offset);
        return { from, to: addDays(from, 7), title: offset === 0 ? 'Diese Woche' : `KW ${isoWeek(from)}`, sub: `${formatDate(from)} – ${formatDate(addDays(from, 6))}` };
      }
      const from = addMonths(startOfMonth(now), offset);
      return { from, to: addMonths(from, 1), title: offset === 0 ? 'Dieser Monat' : from.toLocaleDateString('de-DE', { month: 'long' }), sub: from.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) };
    };
    function render() {
      const r = range();
      const prevFrom = mode === 'week' ? addDays(r.from, -7) : addMonths(r.from, -1);
      const inRange = sessionsBetween(sessions, r.from, r.to);
      const cur = summarize(inRange);
      const prev = summarize(sessionsBetween(sessions, prevFrom, r.from));
      const d = cur.count - prev.count;
      const kpi = (label, value, extra) => h('div', { class: 'kpi' }, h('strong', null, value), h('span', null, label), extra || null);
      const series = buckets(sessions, mode, mode === 'week' ? 8 : 6, addDays(r.to, -1)).map((b) => ({
        label: mode === 'week' ? `KW${isoWeek(b.from)}` : b.from.toLocaleDateString('de-DE', { month: 'short' }).replace('.', ''),
        value: b.count,
        current: b.from.getTime() === r.from.getTime(),
        tipTitle: `${b.count} ${b.count === 1 ? 'Training' : 'Trainings'}`,
        tip: fmtKg(b.volume),
      }));
      wrap.replaceChildren(
        h('div', { class: 'period-bar' },
          h('div', { class: 'segmented small-seg' }, [['week', 'Woche'], ['month', 'Monat']].map(([v, l]) =>
            h('button', { class: cls('seg', mode === v && 'active'), onclick: () => { mode = v; offset = 0; render(); } }, l))),
          h('div', { class: 'period-nav' },
            h('button', { class: 'icon-btn', 'aria-label': 'Früher', onclick: () => { offset--; render(); } }, icon('chevronLeft', 24)),
            h('div', { class: 'period-label' }, h('strong', null, r.title), h('span', null, r.sub)),
            h('button', { class: 'icon-btn', 'aria-label': 'Später', disabled: offset >= 0, onclick: () => { offset++; render(); } }, icon('chevronRight', 24)))),
        h('div', { class: 'kpis' },
          kpi('Trainings', fmtInt(cur.count), d ? h('em', { class: cls('delta', d > 0 && 'up') }, `${d > 0 ? '+' : '−'}${Math.abs(d)}`) : null),
          kpi('Volumen', cur.volume >= 10000 ? `${(cur.volume / 1000).toFixed(1).replace('.', ',')} t` : fmtKg(cur.volume)),
          kpi('Zeit', fmtHours(cur.seconds)),
          kpi('Serie', `${weekStreak(sessions, now)} Wo.`)),
        muscleCard({
          sessions: inRange,
          exMap,
          weeks: mode === 'week' ? 1 : (r.to - r.from) / (7 * 86400000),
          title: mode === 'week' ? 'Muskeln' : 'Muskeln (Ø pro Woche)',
        }),
        h('section', { class: 'card chart-card' },
          h('h2', null, mode === 'week' ? 'Trainings pro Woche' : 'Trainings pro Monat'),
          barChart(series, { ariaLabel: 'Trainings pro Zeitraum', format: fmtInt, height: 150 }))
      );
    }
    render();
    return wrap;
  }

  // ---------- Rekorde ----------
  function recordsSection() {
    const { current, events } = computeRecords(sessions);
    const byEx = new Map();
    for (const r of current.values()) {
      if (!byEx.has(r.exerciseId)) byEx.set(r.exerciseId, { name: exMap.get(r.exerciseId)?.name || r.exerciseName, recs: [] });
      byEx.get(r.exerciseId).recs.push(r);
    }
    const order = ['maxWeight', 'e1rm', 'maxReps', 'maxDuration', 'maxDistance', 'volume', 'totalReps'];
    const short = { maxWeight: 'max. Gewicht', e1rm: '1RM', maxReps: 'Wdh. im Satz', maxDuration: 'längste Zeit', maxDistance: 'weiteste Distanz', volume: 'Volumen', totalReps: 'Wdh. gesamt' };
    const recent = events.slice(-8).reverse();
    return h('div', { class: 'section' },
      recent.length
        ? h('section', { class: 'card' },
            h('h2', { class: 'card-title' }, icon('trophy'), 'Zuletzt geknackt'),
            h('div', { class: 'pr-list' }, recent.map((e) =>
              h('button', { class: 'pr-row', onclick: () => navigate(`/stats/exercise/${e.exerciseId}`) },
                h('div', null, h('strong', null, e.exerciseName), h('span', { class: 'muted small' }, `${RECORD_TYPES[e.type].label} · ${fmtDay(e.date)}`)),
                h('div', { class: 'pr-val' }, h('strong', null, formatRecordValue(e.type, e.value)), h('span', { class: 'muted small' }, `vorher ${formatRecordValue(e.type, e.prev)}`))))))
        : h('p', { class: 'muted center pad' }, 'Noch keine Rekorde gebrochen – sie erscheinen ab deinem zweiten Training einer Übung.'),
      h('h2', { class: 'section-title' }, 'Bestwerte'),
      h('div', { class: 'list' }, [...byEx.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, 'de')).map(([id, x]) => {
        const recs = x.recs.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type)).slice(0, 2);
        return h('button', { class: 'row', onclick: () => navigate(`/stats/exercise/${id}`) },
          h('div', { class: 'row-main' },
            h('div', { class: 'row-title' }, x.name),
            h('div', { class: 'best-vals' }, recs.map((r) => h('span', null, h('b', null, formatRecordValue(r.type, r.value)), ` ${short[r.type]}`)))),
          icon('chevronRight'));
      })));
  }

  // ---------- Verlauf ----------
  function historySection() {
    const historyEl = h('div', { class: 'list' });
    function renderHistory() {
      const list = [...sessions].reverse();
      const shown = showAll ? list : list.slice(0, 8);
      historyEl.replaceChildren(
        ...shown.map((s) => {
          const sum = summarize([s]);
          return h('button', { class: 'row', onclick: () => navigate(`/history/${s.id}`) },
            h('div', { class: 'row-main' },
              h('div', { class: 'row-title' }, s.workoutName),
              h('div', { class: 'row-sub' }, `${fmtDay(s.startedAt)} · ${fmtHours(sum.seconds)} · ${sum.sets} Sätze`)),
            icon('chevronRight'));
        }),
        list.length > 8 ? h('button', { class: 'btn btn-ghost btn-block', onclick: () => { showAll = !showAll; renderHistory(); } }, showAll ? 'Weniger anzeigen' : `Alle ${list.length} Trainings`) : null
      );
    }
    renderHistory();

    const exInfo = new Map();
    for (const s of sessions) {
      for (const it of s.items) {
        if (!it.sets.some((x) => x.done)) continue;
        const e = exInfo.get(it.exerciseId) || { id: it.exerciseId, name: it.exerciseName, count: 0, last: null };
        e.count++;
        e.last = s.startedAt;
        exInfo.set(it.exerciseId, e);
      }
    }
    const exList = [...exInfo.values()].sort((a, b) => b.last.localeCompare(a.last));

    return h('div', { class: 'section' },
      h('h2', { class: 'section-title first' }, 'Trainings'),
      historyEl,
      h('h2', { class: 'section-title' }, 'Übungen'),
      h('div', { class: 'list' }, exList.map((e) =>
        h('button', { class: 'row', onclick: () => navigate(`/stats/exercise/${e.id}`) },
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, e.name), h('div', { class: 'row-sub' }, `${e.count}× trainiert · zuletzt ${fmtDay(e.last)}`)),
          icon('chevronRight')))),
      bodyCard(body));
  }

  renderTabs();
  renderSection();
  const el = h('div', { class: 'page' }, pageHead('Statistik'), tabs, content);
  return { el, tab: 'stats', title: 'Statistik' };
}

function bodyCard(body) {
  const last = body.find((b) => b.weight != null);
  return h('button', { class: 'card body-card', onclick: () => navigate('/body') },
    h('div', { class: 'streak-icon' }, icon('scale', 26)),
    h('div', { class: 'row-main' }, h('strong', null, 'Körperdaten'),
      h('span', { class: 'muted small' }, last ? `${String(last.weight).replace('.', ',')} kg am ${fmtDay(last.date)}` : 'Körpergewicht und Maße erfassen')),
    icon('chevronRight'));
}
