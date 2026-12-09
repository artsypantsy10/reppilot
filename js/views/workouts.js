// Workout-Liste (Vorlagen): anlegen, duplizieren, löschen.
import { h, icon, pageHead, fab, emptyState, choose, confirmDialog, toast } from '../ui.js';
import * as db from '../db.js';
import { newWorkout, workoutSummary, duplicateWorkout } from '../models.js';
import { navigate } from '../router.js';
import { startTraining } from '../startTraining.js';

export async function createWorkout(partial = {}) {
  const existing = await db.getAll('workouts');
  let name = partial.name || 'Neues Workout';
  if (!partial.name) {
    let n = 2;
    while (existing.some((w) => w.name === name)) name = `Neues Workout ${n++}`;
  }
  return db.put('workouts', newWorkout({ ...partial, name }));
}

export async function deleteWorkoutWithPlan(id) {
  await db.softDelete('workouts', id);
  const plan = await db.getAll('plan');
  for (const p of plan.filter((p) => p.workoutId === id)) await db.softDelete('plan', p.id);
}

export async function workoutsView() {
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  const listEl = h('div', { class: 'list' });

  async function renderList() {
    const workouts = (await db.getAll('workouts')).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    listEl.replaceChildren(
      ...(workouts.length
        ? workouts.map((w) =>
            h(
              'div',
              { class: 'card workout-card' },
              h(
                'button',
                { class: 'workout-card-main', onclick: () => navigate(`/workouts/${w.id}`) },
                h('div', { class: 'row-title' }, w.name),
                h('div', { class: 'row-sub' }, workoutSummary(w, exMap)),
                h('div', { class: 'tags' }, [...new Set((w.items || []).map((it) => exMap.get(it.exerciseId)?.muscleGroup).filter(Boolean))].slice(0, 5).map((m) => h('span', { class: 'tag' }, m)))
              ),
              h('div', { class: 'workout-card-actions' },
                h('button', { class: 'icon-btn', 'aria-label': `Aktionen für ${w.name}`, onclick: () => actions(w) }, icon('more')),
                (w.items || []).length ? h('button', { class: 'icon-btn play-btn big-play', 'aria-label': `${w.name} starten`, onclick: () => startTraining(w.id) }, icon('play', 26)) : null)
            )
          )
        : [
            emptyState(
              'list',
              'Noch keine Workouts',
              'Ein Workout ist eine Vorlage aus Übungen mit Sätzen, Wiederholungen, Gewicht und Pausen. Du kannst es beliebig oft einplanen und duplizieren.',
              h('button', { class: 'btn btn-primary', onclick: add }, icon('plus'), 'Erstes Workout erstellen')
            ),
          ])
    );
  }

  async function actions(w) {
    const r = await choose(w.name, null, [
      { label: 'Training starten', value: 'start', icon: 'play', primary: true },
      { label: 'Bearbeiten', value: 'edit', icon: 'edit' },
      { label: 'Duplizieren', value: 'dup', icon: 'copy' },
      { label: 'Löschen', value: 'del', icon: 'trash', danger: true },
    ]);
    if (r === 'start') startTraining(w.id);
    if (r === 'edit') navigate(`/workouts/${w.id}`);
    if (r === 'dup') {
      await db.put('workouts', duplicateWorkout(w));
      toast('Workout dupliziert');
      renderList();
    }
    if (r === 'del') {
      if (!(await confirmDialog(`„${w.name}“ löschen?`, 'Das Workout wird auch aus deinem Wochenplan entfernt.', { confirm: 'Löschen', danger: true }))) return;
      await deleteWorkoutWithPlan(w.id);
      toast('Workout gelöscht');
      renderList();
    }
  }

  async function add() {
    const w = await createWorkout();
    navigate(`/workouts/${w.id}?new=1`);
  }

  await renderList();
  const el = h('div', { class: 'page' }, pageHead('Workouts', { sub: 'Deine Vorlagen' }), listEl, fab('Workout', add));
  return { el, tab: 'workouts', title: 'Workouts' };
}
