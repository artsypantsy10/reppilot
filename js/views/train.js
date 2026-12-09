// Workout-Modus: geführter Ablauf mit Satz-Anzeige, Werte-Steppern, Pausentimer und Zusammenfassung.
import { h, icon, choose, confirmDialog, openSheet, toast, cls, trackedURL, autoGrow } from '../ui.js';
import * as db from '../db.js';
import { SET_FIELDS, fieldsFor } from '../models.js';
import { navigate } from '../router.js';
import { parseNum, formatNum, nowISO } from '../util.js';
import {
  buildSteps, setOf, isClosed, currentIndex, nextOpenAfter, valuesOf, formatValues, cleanValues,
  sessionStats, formatClock, lastPerformance, applyToTemplate, getTrainingSettings,
} from '../training.js';
import { unlockAudio, countdownTick, endSignal, speak, keepScreenOn } from '../device.js';
import { notFoundView } from './notFound.js';
import { cameraReady, poseConfigFor } from '../pose/presets.js';
import { createTracker } from '../pose/tracker.js';
import { bestValues, e1rm, rebuildRecords, doneSessions, computeRecords, RECORD_TYPES } from '../stats.js';
import { formatRecordValue } from './exerciseStats.js';

const FIELD_LABELS = { weight: 'Gewicht (kg)', reps: 'Wiederholungen', duration: 'Zeit (Sek.)', distance: 'Distanz (m)' };
const REST_ADJUST = 15;
const RING_R = 108;
const RING_C = 2 * Math.PI * RING_R;

function stepSize(f, value) {
  if (f === 'weight') return (value ?? 0) >= 20 ? 2.5 : 1;
  if (f === 'reps') return 1;
  if (f === 'duration') return 5;
  return 100;
}
const round2 = (n) => Math.round(n * 100) / 100;

export async function trainView({ id }) {
  const loaded = await db.get('sessions', id);
  if (!loaded || loaded.deletedAt) return notFoundView('Training nicht gefunden', '/plan');
  if (loaded.status !== 'active') return notFoundView('Training ist bereits abgeschlossen', '/plan');
  const session = loaded;
  const exMap = new Map((await db.getAll('exercises', { includeDeleted: true })).map((e) => [e.id, e]));
  const settings = await getTrainingSettings();
  const last = await lastPerformance(session.items.map((i) => i.exerciseId), session.id);

  let mode = 'set'; // 'set' | 'rest' | 'summary'
  let draft = null; // Werte des aktuellen Satzes (noch nicht gespeichert)
  let draftKey = null;
  let workTimer = null; // { endsAt, total } für Zeit-Übungen
  let lastBeep = null;
  let audioReady = false;
  // Kamera-Tracking
  let tracker = null;
  let trackerExId = null;
  let camPhase = 'tracking'; // 'tracking' (zählt) | 'confirm' (gezählte Reps prüfen/korrigieren)
  let cameraGranted = await db.getSetting('cameraGranted', false);
  // Bisherige Bestwerte für die Rekord-Erkennung während des Trainings
  const bests = await bestValues();
  const sessionBest = new Map();
  for (const it of session.items) for (const st of it.sets) if (st.done && st.actual) setRecordCandidates(it, st.actual, false);

  // ---------- Speichern ----------
  let chain = Promise.resolve();
  function persist() {
    chain = chain
      .then(async () => {
        const saved = await db.put('sessions', session);
        session.rev = saved.rev;
        session.updatedAt = saved.updatedAt;
        session.createdAt = saved.createdAt;
      })
      .catch((err) => { console.error(err); toast('Speichern fehlgeschlagen'); });
    return chain;
  }

  const steps = () => buildSteps(session.items);

  // Ausgangszustand bestimmen (z. B. nach Neustart der App)
  if (session.rest) {
    if (session.rest.endsAt > Date.now()) mode = 'rest';
    else session.rest = null;
  }
  if (currentIndex(session, steps()) < 0) mode = 'summary';

  // ---------- Grundgerüst ----------
  const elapsedEl = h('span', { class: 'train-clock' });
  const progressText = h('span', { class: 'train-progress-text' });
  const progressFill = h('div', { class: 'train-progress-fill' });
  const body = h('div', { class: 'train-body' });
  const foot = h('div', { class: 'train-foot' });
  const root = h(
    'div',
    {
      class: 'train',
      onpointerdown: () => {
        if (!audioReady) {
          unlockAudio({ speech: settings.speech });
          audioReady = true;
        }
      },
    },
    h(
      'header',
      { class: 'train-top' },
      h('button', { class: 'icon-btn', 'aria-label': 'Training beenden', onclick: exitMenu }, icon('x', 28)),
      h('div', { class: 'train-top-mid' }, elapsedEl, progressText),
      h('button', { class: 'icon-btn', 'aria-label': 'Übersicht aller Sätze', onclick: openOverview }, icon('list', 26))
    ),
    h('div', { class: 'train-progress', 'aria-hidden': 'true' }, progressFill),
    body,
    foot
  );

  function updateHeader() {
    const st = sessionStats(session);
    elapsedEl.textContent = formatClock(st.seconds);
    progressText.textContent = `${st.doneSets} / ${st.totalSets} Sätze`;
    progressFill.style.width = `${st.totalSets ? (st.doneSets / st.totalSets) * 100 : 0}%`;
  }

  // ---------- Darstellung ----------
  function render() {
    updateHeader();
    if (mode === 'summary') return renderSummary();
    if (mode === 'rest') return renderRest();
    return renderSet();
  }

  function stepLabel(st, idx) {
    const step = st[idx];
    const item = session.items[step.itemIdx];
    return { item, set: setOf(session, step), text: `Satz ${step.setIdx + 1} von ${item.sets.length}` };
  }

  // ----- Satz -----
  let refs = {};
  function renderSet() {
    const st = steps();
    const idx = currentIndex(session, st);
    if (idx < 0) { mode = 'summary'; return render(); }
    const step = st[idx];
    session.current = step.key;
    const { item, set, text } = stepLabel(st, idx);
    const ex = exMap.get(item.exerciseId);
    const tt = item.trackingType;
    if (draftKey !== step.key) {
      draft = { ...valuesOf(set) };
      draftKey = step.key;
      workTimer = null;
      camPhase = 'tracking';
      if (tracker && trackerExId === item.exerciseId) tracker.reset(draft.reps);
    }
    const camOK = cameraReady(ex);
    if (!camOK && item.mode === 'camera') item.mode = 'manual';
    const camMode = camOK && item.mode === 'camera';
    if (!camMode) destroyTracker();
    const prev = last.get(item.exerciseId);
    const prevSet = prev?.sets[Math.min(step.setIdx, prev.sets.length - 1)];
    const groupLetter = supersetLetter(item);
    const next = (() => {
      const n = nextOpenAfter(session, st, idx);
      return n >= 0 && n !== idx ? stepLabel(st, n) : null;
    })();

    const fields = fieldsFor(tt);
    const adjusters = fields.map((f) => adjuster(f, tt));
    const modeToggle = camOK
      ? h('div', { class: 'segmented mode-toggle', role: 'radiogroup', 'aria-label': 'Zählweise' },
          [['manual', 'Manuell', 'edit'], ['camera', 'Kamera', 'camera']].map(([m, label, ic]) =>
            h('button', { class: cls('seg', item.mode === m && 'active'), role: 'radio', 'aria-checked': String(item.mode === m), onclick: () => setMode(item, m) }, icon(ic, 20), label)))
      : null;

    const showInfo = h('details', { class: 'ex-info' },
      h('summary', null, icon('info', 20), 'Ausführung'),
      ex?.image instanceof Blob ? h('img', { src: trackedURL(ex.image), alt: '' }) : null,
      ex?.description ? h('p', null, ex.description) : null,
      ex?.notes ? h('p', { class: 'muted' }, ex.notes) : null,
      !ex?.description && !ex?.notes ? h('p', { class: 'muted' }, 'Keine Beschreibung hinterlegt.') : null);

    refs = {};
    if (camMode && camPhase === 'tracking') {
      ensureTracker(ex, draft.reps);
      tracker.resume();
      const others = fields.filter((f) => f !== 'reps');
      body.replaceChildren(
        h('div', { class: 'set-screen cam-set' },
          h('div', { class: 'ex-head compact' },
            groupLetter ? h('span', { class: 'ss-pill', style: { '--ss': groupLetter.color } }, `Supersatz ${groupLetter.letter}`) : null,
            h('h1', { class: 'ex-name' }, item.exerciseName),
            h('div', { class: 'set-counter' }, text, others.length ? h('span', { class: 'redo' }, ` · ${others.map((f) => `${formatNum(draft[f])} ${SET_FIELDS[f].label}`).join(' · ')}`) : null)),
          modeToggle,
          tracker.el)
      );
      foot.replaceChildren(
        h('button', { class: 'btn btn-secondary train-skip', onclick: () => tracker.reset(draft.reps) }, 'Auf 0'),
        h('button', {
          class: 'btn btn-primary train-done',
          onclick: () => {
            draft.reps = tracker.count;
            camPhase = 'confirm';
            tracker.pause();
            renderSet();
          },
        }, icon('check', 30), 'Satz beenden')
      );
      return;
    }
    const confirmNote = camMode && camPhase === 'confirm'
      ? h('div', { class: 'cam-confirm' }, icon('camera', 20), h('span', null, 'Von der Kamera gezählt. Stimmt die Zahl nicht, korrigiere sie hier.'))
      : null;
    body.replaceChildren(
      h('div', { class: 'set-screen' },
        h('div', { class: 'ex-head' },
          groupLetter ? h('span', { class: 'ss-pill', style: { '--ss': groupLetter.color } }, `Supersatz ${groupLetter.letter}`) : null,
          h('h1', { class: 'ex-name' }, item.exerciseName),
          h('div', { class: 'set-counter' }, text, set.done ? h('span', { class: 'redo' }, ' · wird überschrieben') : null),
          prevSet ? h('div', { class: 'last-time' }, `Letztes Mal: ${formatValues(prevSet, tt)}`) : null
        ),
        modeToggle,
        confirmNote,
        tt === 'time' ? workTimerBlock() : null,
        h('div', { class: 'adjusters' }, adjusters),
        next ? h('p', { class: 'up-next muted' }, 'Danach: ', h('strong', null, next.item.exerciseName), ` · ${next.text}`) : h('p', { class: 'up-next muted' }, 'Letzter Satz des Trainings'),
        showInfo
      )
    );

    foot.replaceChildren(
      camMode
        ? h('button', { class: 'btn btn-secondary train-skip', onclick: () => { camPhase = 'tracking'; renderSet(); } }, 'Weiter­zählen')
        : h('button', { class: 'btn btn-secondary train-skip', onclick: () => skipSet(idx) }, 'Überspringen'),
      h('button', { class: 'btn btn-primary train-done', onclick: () => completeSet(idx) }, icon('check', 30), 'Satz erledigt')
    );
  }

  function ensureTracker(ex, target) {
    const cfg = poseConfigFor(ex);
    if (!tracker) {
      tracker = createTracker({
        config: cfg, settings, target, autoStart: cameraGranted,
        onStatus: (st) => { if (st === 'running') cameraGranted = true; },
      });
      trackerExId = ex.id;
    } else if (trackerExId !== ex.id) {
      tracker.setConfig(cfg);
      tracker.reset(target);
      trackerExId = ex.id;
    }
  }

  function destroyTracker() {
    tracker?.destroy();
    tracker = null;
    trackerExId = null;
  }

  async function setMode(item, m) {
    if (item.mode === m) return;
    item.mode = m;
    camPhase = 'tracking';
    persist();
    const prefs = { ...(await db.getSetting('cameraPrefs', {})), [item.exerciseId]: m };
    db.setSetting('cameraPrefs', prefs);
    renderSet();
  }

  /** Prüft einen Satz auf neue Rekorde. Rückgabe: Liste der übertroffenen Rekordarten. */
  function setRecordCandidates(item, v, report = true) {
    const cands = {};
    if (item.trackingType === 'weight_reps') {
      if (v.reps > 0 && v.weight) cands.maxWeight = v.weight;
      const est = e1rm(v.weight, v.reps);
      if (est) cands.e1rm = est;
    } else if (item.trackingType === 'reps') cands.maxReps = v.reps;
    else if (item.trackingType === 'time') cands.maxDuration = v.duration;
    else if (item.trackingType === 'distance') cands.maxDistance = v.distance;
    const out = [];
    for (const [type, val] of Object.entries(cands)) {
      if (!val) continue;
      const key = `${item.exerciseId}:${type}`;
      const prev = Math.max(bests.get(key) ?? -Infinity, sessionBest.get(key) ?? -Infinity);
      // Nur ein Rekord, wenn es schon einen Vergleichswert gab (erstes Training ist kein Rekord)
      if (report && bests.has(key) && val > prev) out.push(type);
      if (val > (sessionBest.get(key) ?? -Infinity)) sessionBest.set(key, val);
    }
    return out;
  }

  function supersetLetter(item) {
    if (!item.supersetGroup) return null;
    const groups = [];
    for (const it of session.items) if (it.supersetGroup && !groups.includes(it.supersetGroup)) groups.push(it.supersetGroup);
    const n = groups.indexOf(item.supersetGroup);
    const colors = ['#5cc8ff', '#ff9f5c', '#c08bff', '#ff6fae', '#5cffb1'];
    return { letter: String.fromCharCode(65 + (n % 26)), color: colors[n % colors.length] };
  }

  function adjuster(f, tt) {
    const label = tt === 'distance' && f === 'duration' ? 'Zeit (Sek., optional)' : FIELD_LABELS[f];
    const input = h('input', {
      class: 'big-num',
      type: 'text',
      inputmode: SET_FIELDS[f].inputmode,
      value: formatNum(draft[f]),
      'aria-label': label,
      onfocus: (e) => setTimeout(() => e.target.select(), 0),
      oninput: (e) => { draft[f] = parseNum(e.target.value); if (f === 'duration') resetWorkTimer(); },
      onblur: (e) => { e.target.value = formatNum(draft[f]); },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });
    const change = (dir) => {
      const cur = draft[f] ?? 0;
      draft[f] = Math.max(0, round2(cur + dir * stepSize(f, dir < 0 ? cur - 0.01 : cur)));
      input.value = formatNum(draft[f]);
      if (f === 'duration') resetWorkTimer();
    };
    return h('div', { class: 'adjuster' },
      h('div', { class: 'adj-label' }, label),
      h('div', { class: 'adj-row' },
        h('button', { class: 'adj-btn', 'aria-label': `${label} verringern`, onclick: () => change(-1) }, icon('minus', 34)),
        input,
        h('button', { class: 'adj-btn', 'aria-label': `${label} erhöhen`, onclick: () => change(1) }, icon('plus', 34))
      ));
  }

  // Countdown für Zeit-Übungen (z. B. Plank)
  function workTimerBlock() {
    refs.workTime = h('div', { class: 'work-time' }, formatClock(draft.duration || 0));
    refs.workBtn = h('button', { class: 'btn btn-secondary btn-lg', onclick: toggleWorkTimer }, icon(workTimer ? 'x' : 'clock'), workTimer ? 'Timer stoppen' : 'Timer starten');
    return h('div', { class: 'work-timer' }, refs.workTime, refs.workBtn);
  }
  function resetWorkTimer() {
    workTimer = null;
    if (refs.workTime) refs.workTime.textContent = formatClock(draft.duration || 0);
  }
  function toggleWorkTimer() {
    if (workTimer) {
      workTimer = null;
    } else {
      const total = draft.duration || 0;
      if (!total) return toast('Bitte zuerst eine Zeit einstellen');
      workTimer = { endsAt: Date.now() + total * 1000, total };
      lastBeep = null;
    }
    renderSet();
  }

  // ----- Pause -----
  function renderRest() {
    tracker?.pause();
    const st = steps();
    const idx = currentIndex(session, st);
    const next = idx >= 0 ? stepLabel(st, idx) : null;
    const lastStep = st.find((s) => s.key === session.rest.lastKey);
    const lastItem = lastStep ? session.items[lastStep.itemIdx] : null;
    const lastSet = lastStep ? setOf(session, lastStep) : null;

    refs = {};
    refs.ringFg = svgEl('circle', { class: 'ring-fg', cx: 120, cy: 120, r: RING_R, 'stroke-dasharray': RING_C });
    refs.restTime = h('div', { class: 'rest-time', role: 'timer', 'aria-live': 'off' });
    const ring = svgEl('svg', { viewBox: '0 0 240 240', class: 'ring', 'aria-hidden': 'true' },
      svgEl('circle', { class: 'ring-bg', cx: 120, cy: 120, r: RING_R }), refs.ringFg);

    body.replaceChildren(
      h('div', { class: 'rest-screen' },
        h('div', { class: 'rest-title' }, 'Pause'),
        h('div', { class: 'ring-wrap' }, ring, refs.restTime),
        h('div', { class: 'rest-adjust' },
          h('button', { class: 'btn btn-secondary', onclick: () => adjustRest(-REST_ADJUST) }, `−${REST_ADJUST} s`),
          h('button', { class: 'btn btn-secondary', onclick: () => adjustRest(REST_ADJUST) }, `+${REST_ADJUST} s`)
        ),
        next
          ? h('div', { class: 'card up-next-card' },
              h('div', { class: 'muted small' }, 'Als Nächstes'),
              h('strong', null, next.item.exerciseName),
              h('div', null, `${next.text} · ${formatValues(valuesOf(next.set), next.item.trackingType)}`))
          : null,
        lastSet?.pr?.length
          ? h('div', { class: 'pr-banner' }, icon('trophy', 26), h('div', null, h('strong', null, 'Neuer Rekord!'), h('span', null, lastSet.pr.map((t) => RECORD_TYPES[t].label).join(' · '))))
          : null,
        lastSet
          ? h('button', { class: 'last-set-edit', onclick: () => editDoneSet(lastStep) },
              h('span', { class: 'muted' }, `Gerade: ${lastItem.exerciseName}`),
              h('strong', null, formatValues(lastSet.actual, lastItem.trackingType)),
              h('span', { class: 'link' }, icon('edit', 18), 'Ändern'))
          : null
      )
    );
    foot.replaceChildren(h('button', { class: 'btn btn-primary train-done', onclick: endRest }, icon('chevronRight', 30), 'Pause überspringen'));
    tickRest();
  }

  function svgEl(tag, attrs, ...children) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    el.append(...children);
    return el;
  }

  function adjustRest(delta) {
    if (!session.rest) return;
    const remaining = Math.max(0, session.rest.endsAt - Date.now()) / 1000 + delta;
    if (remaining <= 0) return endRest();
    session.rest.endsAt = Date.now() + remaining * 1000;
    session.rest.total = Math.max(session.rest.total, remaining);
    lastBeep = null;
    persist();
    tickRest();
  }

  function endRest(auto = false) {
    session.rest = null;
    mode = 'set';
    persist();
    render();
    if (auto) {
      if (settings.sound) endSignal();
      if (settings.speech) {
        const st = steps();
        const idx = currentIndex(session, st);
        if (idx >= 0) {
          const { item, text } = stepLabel(st, idx);
          speak(`Weiter geht's. ${item.exerciseName}, ${text}.`);
        }
      }
    }
  }

  function tickRest() {
    if (mode !== 'rest' || !session.rest || !refs.restTime) return;
    const remaining = (session.rest.endsAt - Date.now()) / 1000;
    if (remaining <= 0) return endRest(true);
    const secs = Math.ceil(remaining);
    refs.restTime.textContent = formatClock(secs);
    refs.ringFg.setAttribute('stroke-dashoffset', String(RING_C * (1 - remaining / session.rest.total)));
    if (settings.sound && settings.countdown && secs <= 3 && lastBeep !== secs) {
      lastBeep = secs;
      countdownTick();
    }
  }

  function tickWork() {
    if (!workTimer || !refs.workTime) return;
    const remaining = (workTimer.endsAt - Date.now()) / 1000;
    if (remaining <= 0) {
      workTimer = null;
      if (settings.sound) endSignal();
      if (settings.speech) speak('Zeit um.');
      renderSet();
      refs.workTime?.classList.add('finished');
      return;
    }
    const secs = Math.ceil(remaining);
    refs.workTime.textContent = formatClock(secs);
    if (settings.sound && settings.countdown && secs <= 3 && lastBeep !== secs) {
      lastBeep = secs;
      countdownTick();
    }
  }

  // ---------- Aktionen ----------
  function completeSet(idx) {
    const st = steps();
    const step = st[idx];
    const item = session.items[step.itemIdx];
    const set = setOf(session, step);
    const before = { ...valuesOf(set) };
    const values = cleanValues(draft, item.trackingType);
    set.actual = values;
    set.done = true;
    set.skipped = false;
    set.completedAt = nowISO();
    set.source = item.mode === 'camera' && camPhase === 'confirm' ? 'camera' : 'manual';
    set.pr = setRecordCandidates(item, values);
    if (set.pr.length) {
      const main = set.pr.includes('maxWeight') ? 'maxWeight' : set.pr[0];
      toast(`Neuer Rekord! ${RECORD_TYPES[main].label}: ${formatRecordValue(main, values[{ maxWeight: 'weight', maxReps: 'reps', maxDuration: 'duration', maxDistance: 'distance' }[main]] ?? e1rm(values.weight, values.reps))}`);
      if (settings.speech) setTimeout(() => speak('Neuer Rekord!'), 300);
    }
    // Geänderte Werte für die folgenden offenen Sätze dieser Übung übernehmen
    for (const f of fieldsFor(item.trackingType)) {
      if (values[f] === before[f]) continue;
      for (let k = step.setIdx + 1; k < item.sets.length; k++) {
        if (!item.sets[k].done) item.sets[k].target[f] = values[f];
      }
    }
    workTimer = null;
    draftKey = null;
    advance(st, idx, step.rest);
  }

  function skipSet(idx) {
    const st = steps();
    const set = setOf(session, st[idx]);
    if (!set.done) set.skipped = true;
    draftKey = null;
    workTimer = null;
    advance(st, idx, 0);
  }

  function advance(st, idx, rest) {
    const n = nextOpenAfter(session, st, idx);
    if (n < 0) {
      session.current = null;
      session.rest = null;
      mode = 'summary';
      if (settings.sound) endSignal();
    } else {
      session.current = st[n].key;
      if (rest > 0) {
        session.rest = { endsAt: Date.now() + rest * 1000, total: rest, lastKey: st[idx].key };
        lastBeep = null;
        mode = 'rest';
      } else {
        session.rest = null;
        mode = 'set';
        if (settings.speech) {
          const { item, text } = stepLabel(st, n);
          speak(`${item.exerciseName}, ${text}.`);
        }
      }
    }
    persist();
    render();
    window.scrollTo(0, 0);
  }

  function jumpTo(key) {
    session.current = key;
    session.rest = null;
    draftKey = null;
    mode = 'set';
    persist();
    render();
  }

  /** Werte eines erledigten Satzes nachträglich korrigieren */
  function editDoneSet(step) {
    const item = session.items[step.itemIdx];
    const set = setOf(session, step);
    const vals = { ...set.actual };
    const inputs = fieldsFor(item.trackingType).map((f) =>
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, FIELD_LABELS[f]),
        h('input', { type: 'text', class: 'num', inputmode: SET_FIELDS[f].inputmode, value: formatNum(vals[f]), oninput: (e) => (vals[f] = parseNum(e.target.value)) })));
    const sheet = openSheet({
      title: `${item.exerciseName} · Satz ${step.setIdx + 1}`,
      className: 'sheet-small',
      body: h('div', { class: 'form' }, inputs),
      footer: h('button', {
        class: 'btn btn-primary btn-block btn-lg',
        onclick: () => {
          set.actual = cleanValues(vals, item.trackingType);
          persist();
          sheet.close();
          render();
          toast('Satz korrigiert');
        },
      }, icon('check'), 'Übernehmen'),
    });
  }

  function openOverview() {
    const st = steps();
    const curIdx = currentIndex(session, st);
    const curKey = curIdx >= 0 ? st[curIdx].key : null;
    const list = h('div', { class: 'overview' },
      session.items.map((item, ii) => {
        const g = supersetLetter(item);
        return h('div', { class: cls('card overview-item', g && 'ss'), style: g ? { '--ss': g.color } : null },
          h('div', { class: 'overview-head' },
            h('div', null, g ? h('span', { class: 'ss-badge' }, `Supersatz ${g.letter}`) : null, h('strong', null, item.exerciseName)),
            h('button', {
              class: 'btn btn-ghost btn-sm',
              onclick: () => {
                const lastS = item.sets[item.sets.length - 1];
                item.sets.push({ target: { ...valuesOf(lastS) }, actual: null, done: false, skipped: false, completedAt: null, source: null });
                persist();
                sheet.close();
                if (mode === 'summary') mode = 'set';
                render();
                toast('Satz hinzugefügt');
              },
            }, icon('plus', 20), 'Satz')),
          h('div', { class: 'chips' },
            item.sets.map((s, si) => {
              const key = `${item.id}:${si}`;
              const step = st.find((x) => x.key === key);
              const state = s.done ? 'done' : s.skipped ? 'skipped' : key === curKey ? 'current' : 'open';
              return h('button', {
                class: cls('chip', state, s.pr?.length && 'pr'),
                'aria-label': `Satz ${si + 1}, ${state === 'done' ? 'erledigt' : state === 'skipped' ? 'übersprungen' : state === 'current' ? 'aktuell' : 'offen'}`,
                onclick: async () => {
                  if (s.done) {
                    const r = await choose(`${item.exerciseName} · Satz ${si + 1}`, formatValues(s.actual, item.trackingType), [
                      { label: 'Werte korrigieren', value: 'edit', icon: 'edit' },
                      { label: 'Satz wiederholen', value: 'redo', icon: 'repeat' },
                    ]);
                    if (r === 'edit') editDoneSet(step);
                    if (r === 'redo') jumpTo(key);
                  } else {
                    sheet.close();
                    jumpTo(key);
                  }
                },
              }, h('span', { class: 'chip-no' }, si + 1), h('span', null, formatValues(valuesOf(s), item.trackingType)), s.done ? icon('check', 16) : null);
            }))
        );
      }));
    const sheet = openSheet({ title: 'Übersicht', body: list, className: 'sheet-tall' });
  }

  async function exitMenu() {
    if (mode === 'summary') return discard();
    const r = await choose('Training beenden?', null, [
      { label: 'Beenden und speichern', value: 'finish', primary: true, icon: 'check' },
      { label: 'Training verwerfen', value: 'discard', danger: true, icon: 'trash' },
      { label: 'Weiter trainieren', value: null },
    ]);
    if (r === 'finish') { mode = 'summary'; session.rest = null; persist(); render(); }
    if (r === 'discard') discard();
  }

  async function discard() {
    if (!(await confirmDialog('Training verwerfen?', 'Alle Sätze dieses Trainings werden gelöscht.', { confirm: 'Verwerfen', danger: true }))) return;
    await chain;
    await db.softDelete('sessions', session.id);
    toast('Training verworfen');
    navigate('/plan', { replace: true });
  }

  // ----- Zusammenfassung -----
  function renderSummary() {
    const st = sessionStats(session);
    const open = st.totalSets - st.doneSets;
    const notes = autoGrow(h('textarea', { rows: '2', placeholder: 'Wie lief es? (optional)', 'aria-label': 'Notizen zum Training' }));
    notes.value = session.notes || '';
    const apply = h('input', { type: 'checkbox', class: 'switch' });
    const stat = (label, value) => h('div', { class: 'stat' }, h('strong', null, value), h('span', null, label));
    // Neue Rekorde dieses Trainings (inkl. Volumen und Wdh. gesamt) berechnen
    const prCard = h('div');
    doneSessions().then((all) => {
      const { events } = computeRecords([...all, { ...session, status: 'done' }]);
      const mine = events.filter((e) => e.sessionId === session.id);
      if (!mine.length) return;
      prCard.replaceChildren(h('section', { class: 'card pr-card' },
        h('h2', null, icon('trophy'), mine.length === 1 ? 'Neuer Rekord' : `${mine.length} neue Rekorde`),
        h('div', { class: 'pr-list' }, mine.map((e) => h('div', { class: 'pr-row' },
          h('div', null, h('strong', null, e.exerciseName), h('span', { class: 'muted small' }, RECORD_TYPES[e.type].label)),
          h('div', { class: 'pr-val' }, h('strong', null, formatRecordValue(e.type, e.value)), h('span', { class: 'muted small' }, `vorher ${formatRecordValue(e.type, e.prev)}`)))))));
    });

    body.replaceChildren(
      h('div', { class: 'summary-screen' },
        h('h1', { class: 'ex-name' }, open ? 'Training beenden' : 'Geschafft!'),
        h('p', { class: 'muted' }, session.workoutName),
        h('div', { class: 'stats' },
          stat('Dauer', formatClock(st.seconds)),
          stat('Sätze', `${st.doneSets}/${st.totalSets}`),
          stat('Volumen', `${Math.round(st.volume).toLocaleString('de-DE')} kg`),
          stat('Wiederholungen', String(st.reps))),
        open ? h('button', { class: 'btn btn-secondary btn-block', onclick: () => { mode = 'set'; render(); } }, icon('chevronLeft'), `Zurück zum Training (${open} offen)`) : null,
        prCard,
        h('div', { class: 'summary-list' },
          session.items.map((it) =>
            h('div', { class: 'summary-item' },
              h('strong', null, it.exerciseName),
              h('div', { class: 'chips' },
                it.sets.map((s, si) => h('span', { class: cls('chip', s.done ? 'done' : 'skipped') }, h('span', { class: 'chip-no' }, si + 1), s.done ? formatValues(s.actual, it.trackingType) : 'ausgelassen')))))),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Notizen'), notes),
        h('label', { class: 'switch-row' }, h('span', null, 'Gewichte & Wdh. als neue Vorgaben ins Workout übernehmen'), apply)
      )
    );
    foot.replaceChildren(
      h('button', { class: 'btn btn-danger-ghost train-skip', onclick: discard }, 'Verwerfen'),
      h('button', {
        class: 'btn btn-primary train-done',
        onclick: async () => {
          session.status = 'done';
          session.endedAt = nowISO();
          session.rest = null;
          session.current = null;
          session.notes = notes.value.trim();
          await persist();
          await rebuildRecords();
          if (apply.checked && (await applyToTemplate(session))) toast('Training gespeichert, Vorgaben aktualisiert');
          else toast('Training gespeichert');
          navigate('/plan', { replace: true });
        },
      }, icon('check', 30), 'Speichern')
    );
  }

  // ---------- Takt ----------
  const timer = setInterval(() => {
    updateHeader();
    tickRest();
    tickWork();
  }, 250);
  const onVisible = () => { if (document.visibilityState === 'visible') { updateHeader(); tickRest(); tickWork(); } else persist(); };
  document.addEventListener('visibilitychange', onVisible);
  if (settings.keepAwake) keepScreenOn(true);

  render();

  return {
    el: root,
    tab: null,
    fullscreen: true,
    title: session.workoutName,
    cleanup: async () => {
      clearInterval(timer);
      destroyTracker();
      document.removeEventListener('visibilitychange', onVisible);
      keepScreenOn(false);
      await chain;
    },
  };
}
