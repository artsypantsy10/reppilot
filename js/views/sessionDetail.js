// Einzelnes abgeschlossenes Training: Kennzahlen, Sätze, Rekorde, Notiz, löschen.
import { h, icon, pageHead, autoGrow, confirmDialog, toast, cls } from '../ui.js';
import * as db from '../db.js';
import { navigate, back } from '../router.js';
import { debounce } from '../util.js';
import { formatValues, sessionStats, formatClock } from '../training.js';
import { doneSessions, computeRecords, rebuildRecords, RECORD_TYPES } from '../stats.js';
import { fmtKg, fmtDayLong, fmtTime, fmtInt } from '../format.js';
import { formatRecordValue } from './exerciseStats.js';
import { notFoundView } from './notFound.js';

export async function sessionDetailView({ id }) {
  const s = await db.get('sessions', id);
  if (!s || s.deletedAt || s.status !== 'done') return notFoundView('Training nicht gefunden', '/stats');
  const { events } = computeRecords(await doneSessions());
  const prs = events.filter((e) => e.sessionId === id);
  const st = sessionStats(s);

  const notes = autoGrow(h('textarea', { rows: '2', placeholder: 'Notiz zum Training', 'aria-label': 'Notiz' }));
  notes.value = s.notes || '';
  const saveNotes = debounce(async () => {
    const fresh = await db.get('sessions', id);
    await db.put('sessions', { ...fresh, notes: notes.value.trim() });
  }, 500);
  notes.addEventListener('input', saveNotes);

  async function remove() {
    if (!(await confirmDialog('Training löschen?', 'Das Training wird aus Verlauf und Statistik entfernt. Rekorde werden neu berechnet.', { confirm: 'Löschen', danger: true }))) return;
    saveNotes.flush();
    await db.softDelete('sessions', id);
    await rebuildRecords();
    toast('Training gelöscht');
    back('/stats');
  }

  const stat = (label, value) => h('div', { class: 'stat' }, h('strong', null, value), h('span', null, label));
  const el = h(
    'div',
    { class: 'page' },
    pageHead(s.workoutName, { back: () => back('/stats'), sub: `${fmtDayLong(s.startedAt)} · ${fmtTime(s.startedAt)} Uhr` }),
    h('div', { class: 'stats' },
      stat('Dauer', formatClock(st.seconds)),
      stat('Sätze', `${st.doneSets}/${st.totalSets}`),
      stat('Volumen', fmtKg(st.volume)),
      stat('Wiederholungen', fmtInt(st.reps))),
    prs.length
      ? h('section', { class: 'card pr-card' },
          h('h2', null, icon('trophy'), prs.length === 1 ? 'Neuer Rekord' : `${prs.length} neue Rekorde`),
          h('div', { class: 'pr-list' }, prs.map((e) =>
            h('div', { class: 'pr-row' },
              h('div', null, h('strong', null, e.exerciseName), h('span', { class: 'muted small' }, RECORD_TYPES[e.type].label)),
              h('div', { class: 'pr-val' }, h('strong', null, formatRecordValue(e.type, e.value)), h('span', { class: 'muted small' }, `vorher ${formatRecordValue(e.type, e.prev)}`))))))
      : null,
    h('div', { class: 'summary-list' },
      s.items.map((it) =>
        h('button', { class: 'card summary-item tap', onclick: () => navigate(`/stats/exercise/${it.exerciseId}`) },
          h('div', { class: 'summary-item-head' }, h('strong', null, it.exerciseName), icon('chart', 20)),
          h('div', { class: 'chips' },
            it.sets.map((x, i) => h('span', { class: cls('chip', x.done ? 'done' : 'skipped', x.pr?.length && 'pr') },
              h('span', { class: 'chip-no' }, i + 1),
              x.done ? formatValues(x.actual, it.trackingType) : 'ausgelassen',
              x.source === 'camera' ? icon('camera', 15) : null,
              x.pr?.length ? icon('trophy', 15) : null)))))),
    h('label', { class: 'field pad-top' }, h('span', { class: 'field-label' }, 'Notiz'), notes),
    h('button', { class: 'btn btn-danger-ghost btn-block pad-top-btn', onclick: remove }, icon('trash'), 'Training löschen')
  );
  return { el, tab: 'stats', title: s.workoutName, cleanup: () => saveNotes.flush() };
}
