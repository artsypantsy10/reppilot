// Wochenplan: Workouts bestimmten Tagen zuordnen (einmalig oder wöchentlich wiederholt).
import { h, icon, pageHead, choose, toast, cls } from '../ui.js';
import * as db from '../db.js';
import { newPlanEntry, workoutSummary } from '../models.js';
import { navigate } from '../router.js';
import { toISODate, fromISODate, addDays, startOfWeek, weekdayIndex, isoWeek, WEEKDAYS, WEEKDAYS_SHORT, formatDate } from '../util.js';
import { pickWorkout } from './pickers.js';
import { createWorkout } from './workouts.js';
import { startTraining } from '../startTraining.js';
import { donePlanKeys } from '../training.js';
import { doneSessions, sessionsBetween } from '../stats.js';
import { muscleMini } from './muscleCard.js';
import { showCurrentWeek } from './statsView.js';
import { fmtDayLong } from '../format.js';

let weekStart = startOfWeek(new Date()); // bleibt beim Tab-Wechsel erhalten

/** Alle Plan-Einträge, die an einem bestimmten Tag (YYYY-MM-DD) gelten. */
export function entriesForDay(entries, iso) {
  const wd = weekdayIndex(fromISODate(iso));
  return entries.filter((e) => {
    if (!e.repeatWeekly) return e.date === iso;
    if (e.date > iso) return false;
    if (e.untilDate && iso > e.untilDate) return false;
    if ((e.skipDates || []).includes(iso)) return false;
    return weekdayIndex(fromISODate(e.date)) === wd;
  });
}

export async function planView() {
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  const todayIso = toISODate(new Date());
  // Ausgewählter Tag in der Wochenleiste (Standard: heute bzw. Montag)
  let selectedIso = toISODate(weekStart) <= todayIso && todayIso <= toISODate(addDays(weekStart, 6)) ? todayIso : toISODate(weekStart);

  const heroEl = h('div');
  const weekLabel = h('div', { class: 'wk-label' });
  const stripEl = h('div', { class: 'week-strip', role: 'tablist', 'aria-label': 'Wochentage' });
  const dayEl = h('div', { class: 'day-panel' });
  let data = null;

  async function load() {
    const [entries, workouts, doneKeys] = await Promise.all([db.getAll('plan'), db.getAll('workouts'), donePlanKeys()]);
    data = { entries, wMap: new Map(workouts.map((w) => [w.id, w])), doneKeys };
  }
  const dayEntries = (iso) => entriesForDay(data.entries, iso).filter((e) => data.wMap.has(e.workoutId));

  async function render() {
    await load();
    renderHero();
    renderWeek();
  }

  // ---------- „Heute“-Karte ----------
  function renderHero() {
    const today = dayEntries(todayIso);
    const wd = WEEKDAYS[weekdayIndex(new Date())];
    heroEl.replaceChildren(h('section', { class: 'hero' },
      h('div', { class: 'hero-label' }, 'Heute'),
      today.length
        ? today.map((e) => {
            const w = data.wMap.get(e.workoutId);
            const done = data.doneKeys.has(`${e.id}|${todayIso}`);
            return h('div', { class: 'hero-workout' },
              h('div', { class: 'hero-text' }, h('h2', null, w.name), h('p', null, done ? h('span', { class: 'done-badge' }, icon('check', 18), 'Erledigt · ') : null, workoutSummary(w, exMap))),
              h('button', { class: cls('btn btn-lg hero-start', done ? 'btn-secondary' : 'btn-primary'), onclick: () => startTraining(w.id, { entryId: e.id, date: todayIso }) }, icon('play', 22), done ? 'Nochmal' : 'Starten'));
          })
        : [
            h('div', { class: 'hero-text' }, h('h2', null, 'Ruhetag'), h('p', null, 'Heute ist nichts geplant.')),
            h('div', { class: 'hero-actions' },
              h('button', { class: 'btn btn-primary', onclick: quickStart }, icon('play', 20), 'Trainieren'),
              h('button', { class: 'btn btn-secondary', onclick: () => addEntry(todayIso, wd) }, icon('plus', 20), 'Einplanen')),
          ]));
  }

  async function quickStart() {
    const r = await pickWorkout({ withRepeat: false });
    if (!r) return;
    if (r === 'create') {
      const w = await createWorkout();
      return navigate(`/workouts/${w.id}?new=1`);
    }
    startTraining(r.workoutId);
  }

  // ---------- Woche: Kopf, Tagesleiste, gewählter Tag ----------
  function renderWeek() {
    const end = addDays(weekStart, 6);
    const thisWeek = toISODate(weekStart) === toISODate(startOfWeek(new Date()));
    weekLabel.replaceChildren(
      h('strong', null, thisWeek ? 'Diese Woche' : `KW ${isoWeek(weekStart)}`),
      h('span', null, `${formatDate(weekStart)} – ${formatDate(end)}`));
    stripEl.replaceChildren(...WEEKDAYS_SHORT.map((wd, i) => {
      const d = addDays(weekStart, i);
      const iso = toISODate(d);
      const es = dayEntries(iso);
      const done = es.length > 0 && es.every((e) => data.doneKeys.has(`${e.id}|${iso}`));
      const sel = iso === selectedIso;
      return h('button', {
        class: cls('strip-day', iso === todayIso && 'today', es.length && 'planned', done && 'done', sel && 'selected'),
        role: 'tab', 'aria-selected': String(sel),
        'aria-label': `${WEEKDAYS[i]} ${formatDate(d, { day: 'numeric', month: 'long' })}${es.length ? `, ${es.length} geplant` : ''}${done ? ', erledigt' : ''}`,
        onclick: () => { selectedIso = iso; renderWeek(); },
      }, h('span', { class: 'strip-wd' }, wd), h('span', { class: 'strip-num' }, done ? icon('check', 16) : d.getDate()), h('i', { class: 'strip-dot' }));
    }));
    renderDay();
  }

  function renderDay() {
    const d = fromISODate(selectedIso);
    const wdName = WEEKDAYS[weekdayIndex(d)];
    const es = dayEntries(selectedIso);
    dayEl.replaceChildren(...[
      h('div', { class: 'day-title' },
        h('strong', null, selectedIso === todayIso ? 'Heute' : wdName),
        h('span', { class: 'muted' }, formatDate(d, { day: 'numeric', month: 'long' }))),
      es.length
        ? es.map((e) => {
            const w = data.wMap.get(e.workoutId);
            const done = data.doneKeys.has(`${e.id}|${selectedIso}`);
            return h('div', { class: 'plan-entry' },
              h('button', { class: 'plan-entry-main', onclick: () => navigate(`/workouts/${w.id}`) },
                h('strong', null, w.name, done ? h('span', { class: 'done-badge' }, ' ', icon('check', 16), 'Erledigt') : null),
                h('small', null, e.repeatWeekly ? h('span', { class: 'repeat' }, icon('repeat', 15), 'wöchentlich · ') : null, workoutSummary(w, exMap))),
              h('button', { class: 'icon-btn play-btn', 'aria-label': `${w.name} starten`, onclick: () => startTraining(w.id, { entryId: e.id, date: selectedIso }) }, icon('play')),
              h('button', { class: 'icon-btn', 'aria-label': `${w.name} am ${wdName} entfernen`, onclick: () => removeEntry(e, selectedIso, w) }, icon('x')));
          })
        : h('p', { class: 'muted small rest-day' }, 'Kein Training geplant'),
      h('button', { class: 'btn btn-ghost btn-sm add-day', onclick: () => addEntry(selectedIso, wdName) }, icon('plus', 20), 'Workout einplanen'),
    ].flat());
  }

  async function addEntry(iso, wdName) {
    const r = await pickWorkout({ withRepeat: true, dayLabel: `jeden ${wdName}` });
    if (!r) return;
    if (r === 'create') {
      const w = await createWorkout();
      await db.put('plan', newPlanEntry({ workoutId: w.id, date: iso }));
      navigate(`/workouts/${w.id}?new=1`);
      return;
    }
    await db.put('plan', newPlanEntry({ workoutId: r.workoutId, date: iso, repeatWeekly: r.repeatWeekly }));
    toast(r.repeatWeekly ? `Jeden ${wdName} eingeplant` : 'Eingeplant');
    render();
  }

  async function removeEntry(entry, iso, w) {
    if (!entry.repeatWeekly) {
      await db.softDelete('plan', entry.id);
      toast('Aus dem Plan entfernt');
      return render();
    }
    const r = await choose(`„${w.name}“ entfernen`, 'Dieses Workout wiederholt sich jede Woche.', [
      { label: `Nur am ${formatDate(fromISODate(iso), { day: 'numeric', month: 'long' })}`, value: 'one' },
      { label: 'Diesen und alle folgenden Termine', value: 'future' },
      { label: 'Alle Termine', value: 'all', danger: true },
    ]);
    if (!r) return;
    if (r === 'one') {
      await db.put('plan', { ...entry, skipDates: [...(entry.skipDates || []), iso] });
    } else if (r === 'all' || (r === 'future' && iso <= entry.date)) {
      await db.softDelete('plan', entry.id);
    } else {
      await db.put('plan', { ...entry, untilDate: toISODate(addDays(fromISODate(iso), -1)) });
    }
    toast('Plan aktualisiert');
    render();
  }

  function goWeek(delta) {
    weekStart = delta === 0 ? startOfWeek(new Date()) : addDays(weekStart, 7 * delta);
    const inWeek = toISODate(weekStart) <= todayIso && todayIso <= toISODate(addDays(weekStart, 6));
    selectedIso = inWeek ? todayIso : toISODate(weekStart);
    renderWeek();
  }

  await render();

  // Muskeln dieser Woche (kompakte Zeile) → Details in der Statistik
  const weekFrom = startOfWeek(new Date());
  const thisWeekSessions = sessionsBetween(await doneSessions(), weekFrom, addDays(weekFrom, 7));
  const muscles = muscleMini({ sessions: thisWeekSessions, exMap, onOpen: () => { showCurrentWeek(); navigate('/stats'); } });

  const el = h('div', { class: 'page' },
    pageHead('Training', { sub: fmtDayLong(new Date()) }),
    heroEl,
    h('section', { class: 'card week-card' },
      h('div', { class: 'wk-head' },
        h('button', { class: 'icon-btn', 'aria-label': 'Vorherige Woche', onclick: () => goWeek(-1) }, icon('chevronLeft', 26)),
        h('button', { class: 'wk-label-btn', 'aria-label': 'Zur aktuellen Woche', onclick: () => goWeek(0) }, weekLabel),
        h('button', { class: 'icon-btn', 'aria-label': 'Nächste Woche', onclick: () => goWeek(1) }, icon('chevronRight', 26))),
      stripEl,
      dayEl),
    muscles);
  return { el, tab: 'plan', title: 'Training' };
}
