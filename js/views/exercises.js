// Übungsbibliothek: Liste mit Suche und Filtern.
import { h, icon, pageHead, fab, selectEl, emptyState, trackedURL, initials } from '../ui.js';
import * as db from '../db.js';
import { MUSCLE_GROUPS, EQUIPMENT, TRACKING_TYPES } from '../models.js';
import { navigate } from '../router.js';
import { fold } from '../util.js';

// Filter bleiben erhalten, wenn man zurück zur Liste kommt.
const filter = { q: '', muscle: '', equipment: '' };

export function filterExercises(list, f) {
  const q = fold(f.q.trim());
  return list.filter(
    (e) =>
      (!q || fold(e.name).includes(q) || fold(e.description).includes(q)) &&
      (!f.muscle || e.muscleGroup === f.muscle) &&
      (!f.equipment || e.equipment === f.equipment)
  );
}

export function sortByName(list) {
  return list.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

export function exerciseThumb(ex) {
  if (ex.image instanceof Blob) return h('img', { class: 'thumb', src: trackedURL(ex.image), alt: '' });
  return h('div', { class: 'thumb thumb-initials', 'aria-hidden': 'true' }, initials(ex.name));
}

export function exerciseSub(ex) {
  return `${ex.muscleGroup} · ${ex.equipment} · ${TRACKING_TYPES[ex.trackingType]?.label || ''}`;
}

export async function exercisesView() {
  const all = sortByName(await db.getAll('exercises'));
  const listEl = h('div', { class: 'list' });
  const countEl = h('p', { class: 'muted small count' });

  function renderList() {
    const items = filterExercises(all, filter);
    const active = filter.q || filter.muscle || filter.equipment;
    listEl.replaceChildren(
      ...(items.length
        ? items.map((ex) =>
            h(
              'button',
              { class: 'row', onclick: () => navigate(`/exercises/${ex.id}`) },
              exerciseThumb(ex),
              h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, ex.name), h('div', { class: 'row-sub' }, exerciseSub(ex))),
              icon('chevronRight')
            )
          )
        : [
            emptyState(
              'search',
              active ? 'Keine Treffer' : 'Noch keine Übungen',
              active ? 'Passe Suche oder Filter an.' : 'Lege deine erste eigene Übung an.',
              active
                ? h('button', { class: 'btn btn-secondary', onclick: reset }, 'Filter zurücksetzen')
                : null
            ),
          ])
    );
    countEl.textContent = active ? `${items.length} von ${all.length} Übungen` : `${all.length} Übungen`;
  }

  const search = h('input', {
    type: 'search',
    placeholder: 'Übung suchen …',
    value: filter.q,
    enterkeyhint: 'search',
    autocomplete: 'off',
    'aria-label': 'Übung suchen',
    oninput: (e) => {
      filter.q = e.target.value;
      renderList();
    },
  });
  const muscleSel = selectEl(MUSCLE_GROUPS, filter.muscle, 'Alle Muskeln', (v) => { filter.muscle = v; renderList(); }, { 'aria-label': 'Muskelgruppe filtern' });
  const equipSel = selectEl(EQUIPMENT, filter.equipment, 'Alles Equipment', (v) => { filter.equipment = v; renderList(); }, { 'aria-label': 'Equipment filtern' });

  function reset() {
    filter.q = filter.muscle = filter.equipment = '';
    search.value = muscleSel.value = equipSel.value = '';
    renderList();
  }

  renderList();
  const el = h(
    'div',
    { class: 'page' },
    pageHead('Übungen'),
    h(
      'div',
      { class: 'toolbar' },
      h('div', { class: 'search' }, icon('search'), search),
      h('div', { class: 'filter-row' }, muscleSel, equipSel)
    ),
    countEl,
    listEl,
    fab('Übung', () => navigate('/exercises/new'))
  );
  return { el, tab: 'exercises', title: 'Übungen' };
}
