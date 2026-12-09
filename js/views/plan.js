// Wochenplan: Workouts bestimmten Tagen zuordnen (einmalig oder wöchentlich wiederholt).
import { h, icon, pageHead, choose, toast, cls } from '../ui.js';
import * as db from '../db.js';
import { newPlanEntry, workoutSummary } from '../models.js';
import { navigate } from '../router.js';
import { toISODate, fromISODate, addDays, startOfWeek, weekdayIndex, isoWeek, WEEKDAYS, formatDate } from '../util.js';
import { pickWorkout } from './pickers.js';
import { createWorkout } from './workouts.js';
import { startTraining } from '../startTraining.js';
import { donePlanKeys } from '../training.js';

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

    daysEl.replaceChildren(
      ...WEEKDAYS.map((wdName, i) => {
        const d = addDays(weekStart, i);
        const iso = toISODate(d);
        const dayEntries = entriesForDay(entries, iso).filter((e) => wMap.has(e.workoutId));
        const isToday = iso === todayIso;
        const isPast = iso < todayIso;
        return h(
          'section',
          { class: cls('card day', isToday && 'today', isPast && 'past'), 'aria-label': `${wdName}, ${formatDate(d, { day: 'numeric', month: 'long' })}` },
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
  const el = h('div', { class: 'page' }, pageHead('Wochenplan', { actions: [todayBtn] }), nav, daysEl);
  return { el, tab: 'plan', title: 'Wochenplan' };
}
