// Kamera testen & kalibrieren für eine Übung.
import { h, icon, pageHead, toast, cls } from '../ui.js';
import * as db from '../db.js';
import { back } from '../router.js';
import { poseConfigFor, JOINT_LABELS, CAMERA_LABELS, SIDE_LABELS } from '../pose/presets.js';
import { createTracker } from '../pose/tracker.js';
import { TARGET_REPS } from '../pose/calibration.js';
import { getTrainingSettings } from '../training.js';
import { notFoundView } from './notFound.js';

export async function cameraTestView({ id }) {
  const ex = await db.get('exercises', id);
  if (!ex || ex.deletedAt) return notFoundView('Übung nicht gefunden', '/exercises');
  let cfg = poseConfigFor(ex);
  if (!cfg) return notFoundView('Kamera-Zählung ist für diese Übung aus', `/exercises/${id}`);
  const autoJoint = !!cfg.needsCalibration;
  const settings = await getTrainingSettings();
  const granted = await db.getSetting('cameraGranted', false);

  const tracker = createTracker({ config: cfg, settings, autoStart: granted });
  const infoEl = h('div', { class: 'card cam-info' });
  const panel = h('div', { class: 'calib-panel' });
  let calibrating = false;
  let calibTimer = null;

  function renderInfo() {
    infoEl.replaceChildren(...[
      h('div', { class: 'cam-info-row' }, h('span', null, 'Gelenk'), h('strong', null, autoJoint && cfg.needsCalibration ? 'noch nicht festgelegt' : JOINT_LABELS[cfg.joint])),
      h('div', { class: 'cam-info-row' }, h('span', null, 'Seite'), h('strong', null, SIDE_LABELS[cfg.side] || cfg.side)),
      h('div', { class: 'cam-info-row' }, h('span', null, 'Kamera'), h('strong', null, CAMERA_LABELS[cfg.camera])),
      cfg.needsCalibration ? null : h('div', { class: 'cam-info-row' }, h('span', null, 'Ausgangsposition → Umkehrpunkt'), h('strong', null, `${cfg.rest}° → ${cfg.active}°`)),
    ].filter(Boolean));
  }

  function renderIdle() {
    panel.replaceChildren(
      h('p', { class: 'muted small' }, cfg.needsCalibration
        ? 'Diese Übung muss zuerst kalibriert werden.'
        : 'Mach ein paar Wiederholungen. Zählt die App falsch, kalibriere sie: Du machst 3 Wiederholungen vor, sie passt die Schwellwerte an.'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn btn-primary btn-lg', onclick: startCalibration }, icon('target'), 'Kalibrieren'),
        cfg.needsCalibration ? null : h('button', { class: 'btn btn-secondary btn-lg', onclick: () => tracker.reset() }, icon('repeat'), 'Zähler auf 0'))
    );
  }

  async function startCalibration() {
    if (!tracker.running) {
      await tracker.start();
      if (!tracker.running) return;
    }
    calibrating = true;
    const progress = h('div', { class: 'calib-dots' }, [...Array(TARGET_REPS)].map(() => h('span')));
    const status = h('p', { class: 'calib-status' }, autoJoint
      ? 'Stell dich in die Ausgangsposition und halte kurz still. Danach 3 langsame, vollständige Wiederholungen.'
      : 'Mach 3 langsame, vollständige Wiederholungen.');
    panel.replaceChildren(
      h('h3', null, 'Kalibrierung läuft'),
      status,
      progress,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn btn-primary btn-lg', onclick: finishCalibration }, icon('check'), 'Fertig'),
        h('button', { class: 'btn btn-ghost', onclick: () => { tracker.stopCalibration(); calibrating = false; renderIdle(); } }, 'Abbrechen'))
    );
    tracker.startCalibration({
      autoJoint,
      onProgress: (n, phase) => {
        [...progress.children].forEach((d, i) => d.classList.toggle('on', i < n));
        if (phase === 'record' && autoJoint && !n) status.textContent = 'Ausgangsposition erkannt – jetzt 3 Wiederholungen.';
        if (n) status.textContent = `${Math.min(n, TARGET_REPS)} von ${TARGET_REPS} Wiederholungen erkannt …`;
        if (n >= TARGET_REPS && !calibTimer) calibTimer = setTimeout(finishCalibration, 1200); // letzte Rückkehr abwarten
      },
    });
  }

  function finishCalibration() {
    clearTimeout(calibTimer);
    calibTimer = null;
    if (!calibrating) return;
    calibrating = false;
    const r = tracker.stopCalibration();
    if (r.error) {
      panel.replaceChildren(
        h('h3', null, 'Kalibrierung fehlgeschlagen'),
        h('p', { class: 'cam-error' }, r.error),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn btn-primary btn-lg', onclick: startCalibration }, 'Nochmal'),
          h('button', { class: 'btn btn-ghost', onclick: renderIdle }, 'Abbrechen'))
      );
      return;
    }
    const joint = autoJoint ? r.joint : cfg.joint;
    panel.replaceChildren(
      h('h3', null, 'Ergebnis'),
      h('p', null, `Gemessen: ${Math.round(r.hi)}° bis ${Math.round(r.lo)}° (${JOINT_LABELS[joint]}).`),
      h('div', { class: 'calib-result' },
        h('div', null, h('span', { class: 'muted small' }, 'Ausgangsposition'), h('strong', null, `${r.rest}°`), cfg.needsCalibration ? null : h('span', { class: 'muted small' }, `bisher ${cfg.rest}°`)),
        h('div', null, h('span', { class: 'muted small' }, 'Umkehrpunkt'), h('strong', null, `${r.active}°`), cfg.needsCalibration ? null : h('span', { class: 'muted small' }, `bisher ${cfg.active}°`))),
      h('p', { class: 'muted small' }, `Mit diesen Werten hätte die App ${r.reps} ${r.reps === 1 ? 'Wiederholung' : 'Wiederholungen'} gezählt.`),
      h('div', { class: 'btn-row' },
        h('button', {
          class: 'btn btn-primary btn-lg',
          onclick: async () => {
            const fresh = await db.get('exercises', ex.id);
            const pose = { ...(fresh.pose || {}), enabled: true, joint, rest: r.rest, active: r.active };
            const saved = await db.put('exercises', { ...fresh, pose });
            Object.assign(ex, saved);
            cfg = poseConfigFor(ex);
            tracker.setConfig(cfg);
            tracker.reset();
            renderInfo();
            renderIdle();
            toast('Neue Schwellwerte gespeichert');
          },
        }, icon('check'), 'Übernehmen'),
        h('button', { class: 'btn btn-ghost', onclick: renderIdle }, 'Verwerfen'))
    );
  }

  renderInfo();
  renderIdle();

  const el = h('div', { class: cls('page', 'cam-page') },
    pageHead(ex.name, { back: () => back(`/exercises/${id}`), sub: 'Kamera testen & kalibrieren' }),
    tracker.el,
    panel,
    infoEl,
    h('p', { class: 'muted small pad-top' }, cfg.hint || ''));

  return { el, tab: 'exercises', title: `Kamera: ${ex.name}`, fullscreen: true, cleanup: () => { clearTimeout(calibTimer); tracker.destroy(); } };
}
