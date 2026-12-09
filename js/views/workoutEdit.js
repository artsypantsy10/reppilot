// Workout-Editor: Übungen, Sätze, Wdh., Gewicht, Pausen, Reihenfolge (Drag & Drop), Supersätze.
// Änderungen werden automatisch gespeichert.
import { h, icon, pageHead, autoGrow, choose, confirmDialog, toast, cls } from '../ui.js';
import * as db from '../db.js';
import {
  newWorkoutItem, defaultSet, fieldsFor, SET_FIELDS, normalizeSupersets, supersetInfo,
  workoutSummary, duplicateWorkout,
} from '../models.js';
import { navigate, back } from '../router.js';
import { parseNum, formatNum, formatDuration, debounce, moveItem, takeHandoff, uuid } from '../util.js';
import { makeSortable } from '../sortable.js';
import { pickExercises } from './pickers.js';
import { deleteWorkoutWithPlan } from './workouts.js';
import { notFoundView } from './notFound.js';
import { startTraining } from '../startTraining.js';

const REST_STEP = 15;
const REST_MAX = 600;

export async function workoutEditView({ id }, query) {
  const w = await db.get('workouts', id);
  if (!w || w.deletedAt) return notFoundView('Workout nicht gefunden', '/workouts');
  const workout = w; // wird direkt verändert und automatisch gespeichert
  workout.items = workout.items || [];
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  let compact = false;

  // ---------- Speichern ----------
  const status = h('span', { class: 'save-status', 'aria-live': 'polite' });
  let chain = Promise.resolve();
  const save = debounce(() => {
    status.textContent = 'Speichert …';
    chain = chain.then(async () => {
      const saved = await db.put('workouts', workout);
      workout.rev = saved.rev;
      workout.updatedAt = saved.updatedAt;
      workout.createdAt = saved.createdAt;
      status.textContent = 'Gespeichert';
    }).catch((err) => { status.textContent = 'Fehler beim Speichern'; console.error(err); });
    return chain;
  }, 400);

  // ---------- Kopf ----------
  const nameInput = h('input', {
    type: 'text', class: 'title-input', value: workout.name, maxlength: '80', 'aria-label': 'Name des Workouts',
    oninput: (e) => { workout.name = e.target.value; save(); },
    onblur: (e) => { if (!e.target.value.trim()) { workout.name = 'Unbenanntes Workout'; e.target.value = workout.name; save(); } },
  });
  const notesInput = autoGrow(h('textarea', { rows: '1', placeholder: 'Notizen zum Workout (optional)', 'aria-label': 'Notizen', oninput: (e) => { workout.notes = e.target.value; save(); } }));
  notesInput.value = workout.notes || '';
  const summaryEl = h('p', { class: 'muted summary' });

  // ---------- Übungen ----------
  const listEl = h('div', { class: 'items' });
  makeSortable(listEl, {
    handle: '.grip',
    onReorder: (from, to) => {
      moveItem(workout.items, from, to);
      normalizeSupersets(workout.items);
      save();
      renderItems();
    },
  });

  function addExercises(ids) {
    for (const exId of ids) {
      const ex = exMap.get(exId);
      if (ex) workout.items.push(newWorkoutItem(ex));
    }
    save();
    renderItems();
  }

  function renderItems() {
    const ss = supersetInfo(workout.items);
    listEl.classList.toggle('compact', compact);
    listEl.replaceChildren(...workout.items.map((it, idx) => itemCard(it, idx, ss)));
    emptyEl.hidden = workout.items.length > 0;
    summaryEl.textContent = workoutSummary(workout, exMap);
    sortBtn.hidden = workout.items.length < 2;
    startBtn.disabled = !workout.items.length;
  }

  function itemCard(item, idx, ss) {
    const ex = exMap.get(item.exerciseId);
    const tt = ex?.trackingType || 'reps';
    const fields = fieldsFor(tt);
    const g = item.supersetGroup ? ss.get(item.supersetGroup) : null;
    const isFirst = g && g.first === idx;
    const isLast = g && g.last === idx;
    const exName = ex ? ex.name : 'Unbekannte Übung';

    const head = h(
      'div',
      { class: 'item-head' },
      h('button', { class: 'grip', type: 'button', 'aria-label': `${exName} verschieben (ziehen)` }, icon('grip')),
      h(
        'div',
        { class: 'item-title' },
        g ? h('span', { class: 'ss-badge' }, `Supersatz ${g.letter}`) : null,
        h('strong', null, exName, ex?.deletedAt ? h('span', { class: 'tag-deleted' }, ' (gelöscht)') : null),
        h('small', null, `${item.sets.length} ${item.sets.length === 1 ? 'Satz' : 'Sätze'}${ex ? ` · ${ex.muscleGroup}` : ''}`)
      ),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Aktionen für ${exName}`, onclick: () => itemActions(item, idx) }, icon('more'))
    );

    const setHeader = h('div', { class: 'set-row set-header', 'aria-hidden': 'true', style: { '--cols': fields.length } },
      h('span', null, 'Satz'), ...fields.map((f) => h('span', null, f === 'duration' && tt === 'distance' ? 'Sek. (opt.)' : SET_FIELDS[f].label)), h('span'));

    const setRows = item.sets.map((set, si) =>
      h(
        'div',
        { class: 'set-row', style: { '--cols': fields.length } },
        h('span', { class: 'set-no' }, si + 1),
        ...fields.map((f) => numInput(set, f, `Satz ${si + 1} ${SET_FIELDS[f].label}`)),
        h('button', {
          class: 'icon-btn small', type: 'button', 'aria-label': `Satz ${si + 1} entfernen`,
          disabled: item.sets.length <= 1,
          onclick: () => { item.sets.splice(si, 1); save(); renderItems(); },
        }, icon('x', 20))
      )
    );

    const addSet = h('button', {
      class: 'btn btn-secondary btn-sm', type: 'button',
      onclick: () => {
        const last = item.sets[item.sets.length - 1];
        item.sets.push(last ? { ...last } : defaultSet(tt));
        save();
        renderItems();
      },
    }, icon('plus', 20), 'Satz');

    const restLabel = g && !isLast ? 'Pause danach (Supersatz)' : 'Pause';
    const restVal = h('span', { class: 'stepper-val' }, formatDuration(item.restSec));
    const rest = h(
      'div',
      { class: 'stepper' },
      h('span', { class: 'stepper-label' }, icon('clock', 20), restLabel),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Pause verkürzen', onclick: () => { item.restSec = Math.max(0, (item.restSec || 0) - REST_STEP); restVal.textContent = formatDuration(item.restSec); summaryEl.textContent = workoutSummary(workout, exMap); save(); } }, icon('minus')),
      restVal,
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Pause verlängern', onclick: () => { item.restSec = Math.min(REST_MAX, (item.restSec || 0) + REST_STEP); restVal.textContent = formatDuration(item.restSec); summaryEl.textContent = workoutSummary(workout, exMap); save(); } }, icon('plus'))
    );

    return h(
      'div',
      {
        class: cls('card item', g && 'ss', isFirst && 'ss-first', isLast && 'ss-last'),
        'data-sortable': '',
        style: g ? { '--ss': g.color } : null,
      },
      head,
      h('div', { class: 'item-body' }, h('div', { class: 'sets' }, setHeader, setRows), h('div', { class: 'item-foot' }, addSet, rest))
    );
  }

  function numInput(set, f, label) {
    const meta = SET_FIELDS[f];
    return h('input', {
      type: 'text',
      inputmode: meta.inputmode,
      class: 'num',
      value: formatNum(set[f]),
      'aria-label': label,
      enterkeyhint: 'next',
      onfocus: (e) => setTimeout(() => e.target.select(), 0),
      oninput: (e) => {
        set[f] = parseNum(e.target.value);
        summaryEl.textContent = workoutSummary(workout, exMap);
        save();
      },
      onblur: (e) => { e.target.value = formatNum(set[f]); },
    });
  }

  async function itemActions(item, idx) {
    const items = workout.items;
    const next = items[idx + 1];
    const linkedToNext = next && item.supersetGroup && next.supersetGroup === item.supersetGroup;
    const choices = [];
    if (next && !linkedToNext) choices.push({ label: 'Mit nächster Übung zum Supersatz verbinden', value: 'link', icon: 'link' });
    if (item.supersetGroup) choices.push({ label: 'Aus Supersatz lösen', value: 'unlink', icon: 'unlink' });
    if (idx > 0) choices.push({ label: 'Nach oben', value: 'up', icon: 'arrowUp' });
    if (idx < items.length - 1) choices.push({ label: 'Nach unten', value: 'down', icon: 'arrowDown' });
    choices.push({ label: 'Übung entfernen', value: 'remove', icon: 'trash', danger: true });
    const ex = exMap.get(item.exerciseId);
    const r = await choose(ex?.name || 'Übung', null, choices);
    if (!r) return;
    if (r === 'link') {
      const g = item.supersetGroup || uuid();
      const old = next.supersetGroup;
      item.supersetGroup = g;
      for (const it of items) if (old && it.supersetGroup === old) it.supersetGroup = g;
      next.supersetGroup = g;
      normalizeSupersets(items);
      // Innerhalb eines Supersatzes wird ohne Pause gewechselt
      const members = items.filter((it) => it.supersetGroup === item.supersetGroup);
      members.slice(0, -1).forEach((it) => (it.restSec = 0));
      if (!members[members.length - 1].restSec) members[members.length - 1].restSec = 90;
      toast('Supersatz erstellt');
    }
    if (r === 'unlink') {
      item.supersetGroup = null;
      normalizeSupersets(items);
      if (!item.restSec) item.restSec = 90;
    }
    if (r === 'up') moveItem(items, idx, idx - 1);
    if (r === 'down') moveItem(items, idx, idx + 1);
    if (r === 'up' || r === 'down') normalizeSupersets(items);
    if (r === 'remove') {
      if (!(await confirmDialog('Übung entfernen?', `„${ex?.name || 'Übung'}“ mit allen Sätzen aus diesem Workout entfernen?`, { confirm: 'Entfernen', danger: true }))) return;
      items.splice(idx, 1);
      normalizeSupersets(items);
    }
    save();
    renderItems();
  }

  async function openPicker() {
    const r = await pickExercises();
    if (r === 'create') {
      await save.flush();
      navigate(`/exercises/new?for=${workout.id}`);
    } else if (Array.isArray(r) && r.length) {
      addExercises(r);
      toast(r.length === 1 ? 'Übung hinzugefügt' : `${r.length} Übungen hinzugefügt`);
    }
  }

  const sortBtn = h('button', {
    class: 'btn btn-ghost btn-sm', type: 'button', 'aria-pressed': 'false',
    onclick: () => {
      compact = !compact;
      sortBtn.setAttribute('aria-pressed', String(compact));
      sortBtn.replaceChildren(icon(compact ? 'check' : 'sort', 20), compact ? 'Fertig' : 'Sortieren');
      renderItems();
    },
  }, icon('sort', 20), 'Sortieren');

  const startBtn = h('button', {
    class: 'btn btn-primary btn-block btn-lg',
    onclick: async () => {
      save.flush();
      await chain;
      startTraining(workout.id);
    },
  }, icon('play'), 'Training starten');

  const emptyEl = h('div', { class: 'empty small' }, h('p', null, 'Füge Übungen hinzu. Halte danach den Griff ', icon('grip', 18), ' gedrückt, um die Reihenfolge zu ändern.'));

  async function moreActions() {
    const r = await choose(workout.name, null, [
      { label: 'Duplizieren', value: 'dup', icon: 'copy' },
      { label: 'Workout löschen', value: 'del', icon: 'trash', danger: true },
    ]);
    if (r === 'dup') {
      await save.flush();
      await chain;
      const copy = await db.put('workouts', duplicateWorkout(workout));
      toast('Kopie erstellt');
      navigate(`/workouts/${copy.id}`, { replace: true });
    }
    if (r === 'del') {
      if (!(await confirmDialog(`„${workout.name}“ löschen?`, 'Das Workout wird auch aus deinem Wochenplan entfernt.', { confirm: 'Löschen', danger: true }))) return;
      save.flush();
      await chain;
      await deleteWorkoutWithPlan(workout.id);
      toast('Workout gelöscht');
      back('/workouts');
    }
  }

  // Übung, die gerade im Übungs-Editor neu angelegt wurde, direkt hinzufügen
  const pending = takeHandoff('addExercise');
  if (pending && pending.workoutId === workout.id) {
    const ex = await db.get('exercises', pending.exerciseId);
    if (ex) {
      exMap.set(ex.id, ex);
      addExercises([ex.id]);
    }
  }

  renderItems();
  if (query.get('new')) requestAnimationFrame(() => { nameInput.focus(); nameInput.select(); });

  const el = h(
    'div',
    { class: 'page' },
    pageHead('Workout', {
      back: () => back('/workouts'),
      sub: status,
      actions: [h('button', { class: 'icon-btn', 'aria-label': 'Weitere Aktionen', onclick: moreActions }, icon('more'))],
    }),
    h('div', { class: 'workout-meta' }, nameInput, notesInput, h('div', { class: 'summary-row' }, summaryEl, sortBtn)),
    emptyEl,
    listEl,
    h('div', { class: 'start-row' },
      h('button', { class: 'btn btn-secondary btn-block btn-lg add-ex', onclick: openPicker }, icon('plus'), 'Übung hinzufügen'),
      startBtn)
  );

  return {
    el,
    tab: 'workouts',
    title: workout.name,
    cleanup: () => save.flush(),
  };
}
