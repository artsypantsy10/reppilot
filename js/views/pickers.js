// Auswahl-Dialoge für Übungen und Workouts.
import { h, icon, openSheet, selectEl, cls, emptyState } from '../ui.js';
import * as db from '../db.js';
import { MUSCLE_GROUPS, workoutSummary } from '../models.js';
import { filterExercises, sortByName, exerciseThumb, exerciseSub } from './exercises.js';

/**
 * Übungen auswählen (Mehrfachauswahl).
 * Ergebnis: Array von IDs, 'create' (neue Übung anlegen) oder null (abgebrochen).
 */
export async function pickExercises() {
  const all = sortByName(await db.getAll('exercises'));
  const f = { q: '', muscle: '', equipment: '' };
  const selected = [];
  return new Promise((resolve) => {
    let result = null;
    const listEl = h('div', { class: 'list list-compact' });
    const addBtn = h('button', { class: 'btn btn-primary btn-block btn-lg', disabled: true, onclick: () => { result = [...selected]; sheet.close(); } });

    function renderAdd() {
      addBtn.disabled = !selected.length;
      addBtn.replaceChildren(icon('plus'), selected.length ? `${selected.length} hinzufügen` : 'Übungen antippen');
    }
    function renderList() {
      const items = filterExercises(all, f);
      listEl.replaceChildren(
        ...(items.length
          ? items.map((ex) => {
              const on = selected.includes(ex.id);
              return h(
                'button',
                {
                  class: cls('row', on && 'row-selected'),
                  'aria-pressed': String(on),
                  onclick: () => {
                    const i = selected.indexOf(ex.id);
                    if (i >= 0) selected.splice(i, 1);
                    else selected.push(ex.id);
                    renderList();
                    renderAdd();
                  },
                },
                exerciseThumb(ex),
                h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, ex.name), h('div', { class: 'row-sub' }, exerciseSub(ex))),
                h('span', { class: cls('check', on && 'on') }, on ? String(selected.indexOf(ex.id) + 1) : '')
              );
            })
          : [h('p', { class: 'muted center pad' }, 'Keine passende Übung gefunden.')])
      );
    }

    const search = h('input', { type: 'search', placeholder: 'Suchen …', autocomplete: 'off', 'aria-label': 'Übung suchen', oninput: (e) => { f.q = e.target.value; renderList(); } });
    const body = h(
      'div',
      null,
      h('div', { class: 'toolbar toolbar-sheet' },
        h('div', { class: 'search' }, icon('search'), search),
        selectEl(MUSCLE_GROUPS, '', 'Alle Muskeln', (v) => { f.muscle = v; renderList(); }, { 'aria-label': 'Muskelgruppe' })
      ),
      listEl,
      h('button', { class: 'btn btn-ghost btn-block', onclick: () => { result = 'create'; sheet.close(); } }, icon('plus'), 'Eigene Übung anlegen')
    );
    renderList();
    renderAdd();
    const sheet = openSheet({ title: 'Übungen hinzufügen', body, footer: addBtn, className: 'sheet-tall', onClose: () => resolve(result) });
  });
}

/** Workout auswählen. Ergebnis: { workoutId, repeatWeekly } | 'create' | null */
export async function pickWorkout({ withRepeat = false, dayLabel = '' } = {}) {
  const workouts = sortByName(await db.getAll('workouts'));
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  return new Promise((resolve) => {
    let result = null;
    const repeat = h('input', { type: 'checkbox', class: 'switch' });
    const body = h(
      'div',
      null,
      withRepeat
        ? h('label', { class: 'switch-row' }, h('span', null, icon('repeat'), `Jede Woche wiederholen${dayLabel ? ` (${dayLabel})` : ''}`), repeat)
        : null,
      workouts.length
        ? h(
            'div',
            { class: 'list list-compact' },
            workouts.map((w) =>
              h(
                'button',
                { class: 'row', onclick: () => { result = { workoutId: w.id, repeatWeekly: repeat.checked }; sheet.close(); } },
                h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, w.name), h('div', { class: 'row-sub' }, workoutSummary(w, exMap))),
                icon('plus')
              )
            )
          )
        : emptyState('list', 'Noch keine Workouts', 'Erstelle zuerst ein Workout, dann kannst du es einplanen.'),
      h('button', { class: 'btn btn-ghost btn-block', onclick: () => { result = 'create'; sheet.close(); } }, icon('plus'), 'Neues Workout erstellen')
    );
    const sheet = openSheet({ title: 'Workout einplanen', body, className: 'sheet-tall', onClose: () => resolve(result) });
  });
}
