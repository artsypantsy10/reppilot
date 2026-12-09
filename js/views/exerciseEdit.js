// Übung anlegen / bearbeiten / löschen.
import { h, icon, pageHead, field, selectEl, autoGrow, confirmDialog, toast, trackedURL, cls } from '../ui.js';
import * as db from '../db.js';
import { MUSCLE_GROUPS, EQUIPMENT, TRACKING_TYPES, newExercise } from '../models.js';
import { back, navigate } from '../router.js';
import { poseSettings } from './poseSettings.js';
import { MAP_GROUPS, secondaryOf } from '../muscles.js';
import { resizeImage, setHandoff } from '../util.js';
import { notFoundView } from './notFound.js';

export async function exerciseEditView({ id }, query) {
  const isNew = id === 'new';
  const ex = isNew ? newExercise() : await db.get('exercises', id);
  if (!ex || ex.deletedAt) return notFoundView('Übung nicht gefunden', '/exercises');
  const forWorkout = query.get('for'); // Übung direkt einem Workout hinzufügen

  let image = ex.image instanceof Blob ? ex.image : null;
  let trackingType = ex.trackingType || 'reps';

  const name = h('input', { type: 'text', value: ex.name, placeholder: 'z. B. Klimmzüge', maxlength: '80', autocapitalize: 'sentences', required: true });
  const desc = autoGrow(h('textarea', { rows: '3', placeholder: 'Wie wird die Übung ausgeführt?' }));
  desc.value = ex.description || '';
  const notes = autoGrow(h('textarea', { rows: '2', placeholder: 'Eigene Hinweise, z. B. „Griff eng“' }));
  notes.value = ex.notes || '';
  const muscle = selectEl(MUSCLE_GROUPS, ex.muscleGroup, null, () => renderSecondary());

  // Mitbeanspruchte Muskeln (zählen in der Muskel-Figur als ½ Satz)
  let secondary = [...secondaryOf(ex)];
  const secWrap = h('div', { class: 'tags tags-select', role: 'group', 'aria-label': 'Mitbeanspruchte Muskeln' });
  function renderSecondary() {
    secWrap.replaceChildren(...MAP_GROUPS.filter((g) => g !== muscle.value).map((g) => {
      const on = secondary.includes(g);
      return h('button', {
        type: 'button', class: cls('tag tag-toggle', on && 'on'), 'aria-pressed': String(on),
        onclick: () => { secondary = on ? secondary.filter((x) => x !== g) : [...secondary, g]; renderSecondary(); },
      }, on ? icon('check', 16) : null, g);
    }));
  }
  renderSecondary();
  const equip = selectEl(EQUIPMENT, ex.equipment, null, () => {});

  // Art der Messung als große Auswahlkacheln
  const ttWrap = h('div', { class: 'segmented grid2', role: 'radiogroup', 'aria-label': 'Art der Messung' });
  function renderTT() {
    ttWrap.replaceChildren(
      ...Object.entries(TRACKING_TYPES).map(([key, t]) =>
        h(
          'button',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(key === trackingType),
            class: cls('seg', key === trackingType && 'active'),
            onclick: () => { trackingType = key; renderTT(); poseUI?.setTrackingType(key); },
          },
          h('strong', null, t.label),
          h('small', null, t.hint)
        )
      )
    );
  }
  let poseUI = null;
  renderTT();

  // Bild
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: onFile });
  const imgWrap = h('div', { class: 'image-field' });
  function renderImage() {
    imgWrap.replaceChildren(
      image
        ? h('img', { class: 'image-preview', src: trackedURL(image), alt: 'Bild zur Übung' })
        : h('div', { class: 'image-placeholder' }, icon('image', 36), h('span', null, 'Kein Bild')),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => fileInput.click() }, icon('image'), image ? 'Ändern' : 'Bild wählen'),
        image ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { image = null; renderImage(); } }, icon('trash'), 'Entfernen') : null
      ),
      fileInput
    );
  }
  async function onFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      image = await resizeImage(f);
      renderImage();
    } catch (err) {
      toast(err.message);
    }
  }
  renderImage();

  const errorEl = h('p', { class: 'error', role: 'alert' });

  poseUI = poseSettings(ex, {
    onTest: async () => {
      const saved = await persist();
      if (!saved) return;
      // Ab jetzt ist die Übung gespeichert: Editor durch die gespeicherte Version ersetzen
      if (isNew) navigate(`/exercises/${saved.id}`, { replace: true });
      navigate(`/camera/${saved.id}`);
    },
  });

  // Speichert das Formular; gibt den gespeicherten Datensatz zurück oder null bei Fehler
  async function persist() {
    const n = name.value.trim();
    if (!n) {
      errorEl.textContent = 'Bitte gib einen Namen ein.';
      name.focus();
      return null;
    }
    const saved = await db.put('exercises', {
      ...ex,
      name: n,
      description: desc.value.trim(),
      notes: notes.value.trim(),
      muscleGroup: muscle.value,
      secondaryMuscles: secondary.filter((g) => g !== muscle.value),
      equipment: equip.value,
      trackingType,
      image,
      pose: poseUI.value(),
    });
    Object.assign(ex, saved);
    return saved;
  }

  async function save() {
    const saved = await persist();
    if (!saved) return;
    toast(isNew ? 'Übung angelegt' : 'Gespeichert');
    if (forWorkout) setHandoff('addExercise', { workoutId: forWorkout, exerciseId: saved.id });
    back('/exercises');
  }

  async function remove() {
    const workouts = await db.getAll('workouts');
    const used = workouts.filter((w) => (w.items || []).some((it) => it.exerciseId === ex.id)).length;
    const msg = used
      ? `Die Übung ist in ${used} ${used === 1 ? 'Workout' : 'Workouts'} eingeplant und wird dort als „gelöscht“ angezeigt.`
      : 'Das kann nicht rückgängig gemacht werden.';
    if (!(await confirmDialog(`„${ex.name}“ löschen?`, msg, { confirm: 'Löschen', danger: true }))) return;
    await db.softDelete('exercises', ex.id);
    toast('Übung gelöscht');
    back('/exercises');
  }

  const form = h(
    'form',
    { class: 'form', onsubmit: (e) => { e.preventDefault(); save(); } },
    field('Name', name),
    field('Muskelgruppe', muscle),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Mitbeanspruchte Muskeln'), secWrap, h('span', { class: 'field-hint' }, 'Zählen in der Muskel-Figur als halber Satz.')),
    field('Equipment', equip),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Art der Messung'), ttWrap),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Kamera-Zählung'), poseUI.el),
    field('Beschreibung', desc),
    field('Notiz zur Ausführung', notes),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Bild (optional)'), imgWrap),
    errorEl,
    h('div', { class: 'form-actions' },
      h('button', { type: 'submit', class: 'btn btn-primary btn-block btn-lg' }, icon('check'), isNew ? 'Übung anlegen' : 'Speichern'),
      !isNew ? h('button', { type: 'button', class: 'btn btn-danger-ghost btn-block', onclick: remove }, icon('trash'), 'Übung löschen') : null
    )
  );

  if (isNew) requestAnimationFrame(() => name.focus());

  const el = h('div', { class: 'page' }, pageHead(isNew ? 'Neue Übung' : 'Übung bearbeiten', { back: () => back('/exercises') }), form);
  return { el, tab: 'exercises', title: isNew ? 'Neue Übung' : ex.name };
}
