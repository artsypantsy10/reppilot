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
import { muscleCard } from './muscleCard.js';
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
  const daysEl = h('div', { class: 'days' });
  const weekLabel = h('div', { class: 'week-label' });
  const todayIso = toISODate(new Date());

  async function render() {
    const [entries, workouts, doneKeys] = await Promise.all([db.getAll('plan'), db.getAll('workouts'), donePlanKeys()]);
    const wMap = new Map(workouts.map((w) => [w.id, w]));
    const end = addDays(weekStart, 6);
    weekLabel.replaceChildren(
      h('strong', null, `KW ${isoWeek(weekStart)}`),
      h('span', null, `${formatDate(weekStart)} – ${formatDate(end, { day: 'numeric', month: 'short', year: 'numeric' })}`)
    );
    todayBtn.hidden = toISODate(weekStart) === toISODate(startOfWeek(new Date()));

    renderHero(entries, wMap, doneKeys);
    renderStrip(entries, wMap, doneKeys);
    daysEl.replaceChildren(
      ...WEEKDAYS.map((wdName, i) => {
        const d = addDays(weekStart, i);
        const iso = toISODate(d);
        const dayEntries = entriesForDay(entries, iso).filter((e) => wMap.has(e.workoutId));
        const isToday = iso === todayIso;
        const isPast = iso < todayIso;
        return h(
          'section',
          { class: cls('card day', isToday && 'today', isPast && 'past'), id: `day-${iso}`, 'aria-label': `${wdName}, ${formatDate(d, { day: 'numeric', month: 'long' })}` },
          h(
            'div',
            { class: 'day-head' },
            h('div', null, h('strong', null, wdName), h('span', { class: 'muted' }, ` ${formatDate(d)}`), isToday ? h('span', { class: 'today-badge' }, 'Heute') : null),
            h('button', { class: 'icon-btn', 'aria-label': `Workout am ${wdName} einplanen`, onclick: () => addEntry(iso, wdName) }, icon('plus'))
          ),
          dayEntries.length
            ? dayEntries.map((e) => {
                const w = wMap.get(e.workoutId);
                const done = doneKeys.has(`${e.id}|${iso}`);
                return h(
                  'div',
                  { class: 'plan-entry' },
                  h(
                    'button',
                    { class: 'plan-entry-main', onclick: () => navigate(`/workouts/${w.id}`) },
                    h('strong', null, w.name, done ? h('span', { class: 'done-badge' }, ' ', icon('check', 18), 'Erledigt') : null),
                    h('small', null, e.repeatWeekly ? h('span', { class: 'repeat' }, icon('repeat', 16), 'wöchentlich · ') : null, workoutSummary(w, exMap))
                  ),
                  h('button', { class: 'icon-btn play-btn', 'aria-label': `${w.name} starten`, onclick: () => startTraining(w.id, { entryId: e.id, date: iso }) }, icon('play')),
                  h('button', { class: 'icon-btn', 'aria-label': `${w.name} am ${wdName} entfernen`, onclick: () => removeEntry(e, iso, w) }, icon('x'))
                );
              })
            : h('p', { class: 'muted small rest-day' }, 'Kein Training geplant')
        );
      })
    );
  }

  // ---------- „Heute“-Karte ----------
  const heroEl = h('div');
  function renderHero(entries, wMap, doneKeys) {
    const today = entriesForDay(entries, todayIso).filter((e) => wMap.has(e.workoutId));
    const wd = WEEKDAYS[weekdayIndex(new Date())];
    heroEl.replaceChildren(h('section', { class: 'hero' },
      h('div', { class: 'hero-label' }, 'Heute'),
      today.length
        ? today.map((e) => {
            const w = wMap.get(e.workoutId);
            const done = doneKeys.has(`${e.id}|${todayIso}`);
            return h('div', { class: 'hero-workout' },
              h('div', { class: 'hero-text' }, h('h2', null, w.name), h('p', null, done ? h('span', { class: 'done-badge' }, icon('check', 18), 'Erledigt · ') : null, workoutSummary(w, exMap))),
              h('button', { class: cls('btn btn-lg hero-start', done ? 'btn-secondary' : 'btn-primary'), onclick: () => startTraining(w.id, { entryId: e.id, date: todayIso }) }, icon('play', 22), done ? 'Nochmal' : 'Starten'));
          })
        : [
            h('div', { class: 'hero-text' }, h('h2', null, 'Ruhetag'), h('p', null, `Für ${wd} ist nichts geplant. Erholung gehört dazu – oder du trainierst spontan.`)),
            h('div', { class: 'hero-actions' },
              h('button', { class: 'btn btn-primary', onclick: quickStart }, icon('play', 20), 'Training starten'),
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

  // ---------- Wochenleiste ----------
  const stripEl = h('div', { class: 'week-strip', role: 'list' });
  function renderStrip(entries, wMap, doneKeys) {
    stripEl.replaceChildren(...WEEKDAYS_SHORT.map((wd, i) => {
      const d = addDays(weekStart, i);
      const iso = toISODate(d);
      const es = entriesForDay(entries, iso).filter((e) => wMap.has(e.workoutId));
      const done = es.length && es.every((e) => doneKeys.has(`${e.id}|${iso}`));
      return h('button', {
        class: cls('strip-day', iso === todayIso && 'today', es.length && 'planned', done && 'done'),
        role: 'listitem',
        'aria-label': `${WEEKDAYS[i]} ${formatDate(d, { day: 'numeric', month: 'long' })}${es.length ? `, ${es.length} geplant` : ''}${done ? ', erledigt' : ''}`,
        onclick: () => document.getElementById(`day-${iso}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      }, h('span', { class: 'strip-wd' }, wd), h('span', { class: 'strip-num' }, done ? icon('check', 16) : d.getDate()), h('i', { class: 'strip-dot' }));
    }));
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

  const todayBtn = h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { weekStart = startOfWeek(new Date()); render(); } }, 'Heute');
  const nav = h(
    'div',
    { class: 'week-nav' },
    h('button', { class: 'icon-btn big', 'aria-label': 'Vorherige Woche', onclick: () => { weekStart = addDays(weekStart, -7); render(); } }, icon('chevronLeft', 28)),
    weekLabel,
    h('button', { class: 'icon-btn big', 'aria-label': 'Nächste Woche', onclick: () => { weekStart = addDays(weekStart, 7); render(); } }, icon('chevronRight', 28))
  );

  await render();
  // Muskeln dieser Woche (kompakt) → Details in der Statistik
  const exAll = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  const weekFrom = startOfWeek(new Date());
  const thisWeek = sessionsBetween(await doneSessions(), weekFrom, addDays(weekFrom, 7));
  const muscles = muscleCard({ sessions: thisWeek, exMap: exAll, compact: true, onOpen: () => { showCurrentWeek(); navigate('/stats'); } });

  const el = h('div', { class: 'page' },
    pageHead('Training', { sub: fmtDayLong(new Date()) }),
    heroEl,
    muscles,
    h('div', { class: 'plan-head' }, h('h2', { class: 'section-title' }, 'Wochenplan'), todayBtn),
    nav,
    stripEl,
    daysEl);
  return { el, tab: 'plan', title: 'Wochenplan' };
}
