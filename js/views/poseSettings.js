// Formularteil „Kamera-Zählung“ im Übungs-Editor: Gelenk, Seite, Kameraposition, Schwellwerte.
import { h, icon, cls } from '../ui.js';
import { JOINT_LABELS, SIDE_LABELS, CAMERA_LABELS, GENERIC_PRESET, presetFor } from '../pose/presets.js';

function sel(options, value, onchange, label) {
  return h('select', { value, onchange: (e) => onchange(e.target.value), 'aria-label': label },
    Object.entries(options).map(([v, l]) => h('option', { value: v }, l)));
}

/**
 * ex: Übung. Gibt { el, value(), setTrackingType(tt) } zurück.
 * value() liefert das zu speichernde pose-Objekt (oder null).
 */
export function poseSettings(ex, { onTest } = {}) {
  const preset = presetFor(ex);
  const base = { ...GENERIC_PRESET, ...(preset || {}) };
  const own = ex.pose || {};
  const state = {
    enabled: preset ? own.enabled !== false : !!own.joint,
    joint: own.joint || (preset ? base.joint : 'auto'),
    side: own.side || base.side,
    camera: own.camera || base.camera,
    rest: own.rest ?? base.rest,
    active: own.active ?? base.active,
  };
  let trackingType = ex.trackingType || 'reps';

  const wrap = h('div', { class: 'pose-settings' });

  function slider(key, label, hint) {
    const out = h('output', { class: 'slider-val' }, `${state[key]}°`);
    const input = h('input', {
      type: 'range', min: '0', max: '180', step: '5', value: String(state[key]), class: 'slider', 'aria-label': label,
      oninput: (e) => { state[key] = Number(e.target.value); out.textContent = `${state[key]}°`; renderGap(); },
    });
    return h('div', { class: 'slider-field' }, h('div', { class: 'slider-head' }, h('span', null, label), out), input, h('span', { class: 'field-hint' }, hint));
  }

  const gapEl = h('p', { class: 'field-hint gap' });
  function renderGap() {
    const gap = Math.abs(state.rest - state.active);
    gapEl.textContent = gap < 20
      ? `Nur ${gap}° Abstand – zu wenig, Zittern könnte doppelt zählen. Mindestens 30° empfohlen.`
      : `Abstand ${gap}° (Hysterese): Bewegungen innerhalb dieses Bereichs zählen nicht doppelt.`;
    gapEl.classList.toggle('warn', gap < 20);
  }

  function render() {
    const repBased = trackingType === 'reps' || trackingType === 'weight_reps';
    if (!repBased) {
      wrap.replaceChildren(h('p', { class: 'muted small' }, 'Kamera-Zählung gibt es nur für Übungen mit Wiederholungen.'));
      return;
    }
    const toggle = h('label', { class: 'switch-row' },
      h('span', { class: 'switch-text' }, 'Wiederholungen per Kamera zählen', preset ? h('small', null, 'Vorgefertigte Erkennungsregel') : h('small', null, 'Eigene Regel: Gelenk wählen oder einlernen')),
      h('input', { type: 'checkbox', class: 'switch', checked: state.enabled, onchange: (e) => { state.enabled = e.target.checked; render(); } }));
    if (!state.enabled) { wrap.replaceChildren(toggle); return; }

    const jointOptions = preset ? JOINT_LABELS : { auto: 'Automatisch beim Kalibrieren erkennen', ...JOINT_LABELS };
    const nodes = [
      toggle,
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Gemessenes Gelenk'), sel(jointOptions, state.joint, (v) => { state.joint = v; render(); }, 'Gelenk')),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Körperseite'), sel(SIDE_LABELS, state.side, (v) => (state.side = v), 'Körperseite')),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Kameraposition'),
        h('div', { class: 'segmented' }, Object.entries(CAMERA_LABELS).map(([v, l]) =>
          h('button', { type: 'button', class: cls('seg', state.camera === v && 'active'), onclick: () => { state.camera = v; render(); } }, l)))),
      state.joint === 'auto'
        ? h('p', { class: 'muted small' }, 'Tippe auf „Testen & kalibrieren“ und mach 3 Wiederholungen vor. Die App findet das Gelenk mit der größten Bewegung und stellt die Schwellwerte ein.')
        : [
            slider('rest', 'Ausgangsposition', 'Winkel in der Startposition. Wird er wieder erreicht, zählt die Wiederholung.'),
            slider('active', 'Umkehrpunkt', 'Winkel, der mindestens erreicht werden muss (z. B. tiefster Punkt der Kniebeuge).'),
            gapEl,
          ],
      h('div', { class: 'btn-row' },
        onTest ? h('button', { type: 'button', class: 'btn btn-secondary', onclick: onTest }, icon('camera'), 'Testen & kalibrieren') : null,
        preset ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { Object.assign(state, { enabled: true, joint: preset.joint, side: preset.side, camera: preset.camera, rest: preset.rest, active: preset.active }); render(); } }, 'Standardwerte') : null),
    ];
    wrap.replaceChildren(...nodes.flat().filter(Boolean));
    renderGap();
  }
  render();

  return {
    el: wrap,
    setTrackingType(tt) { trackingType = tt; render(); },
    value() {
      if (!state.enabled) return preset ? { enabled: false } : null;
      const v = { enabled: true, joint: state.joint, side: state.side, camera: state.camera };
      if (state.joint !== 'auto') Object.assign(v, { rest: state.rest, active: state.active });
      return v;
    },
  };
}
