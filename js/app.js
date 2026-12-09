// Einstiegspunkt: Datenbank öffnen, Standardübungen anlegen, Router starten.
import * as db from './db.js';
import { seedIfNeeded } from './seed.js';
import { route, start, current, match, navigate } from './router.js';
import { h, icon, revokeTrackedURLs, closeAllOverlays } from './ui.js';
import { applyTheme } from './theme.js';
import { planView } from './views/plan.js';
import { workoutsView } from './views/workouts.js';
import { workoutEditView } from './views/workoutEdit.js';
import { exercisesView } from './views/exercises.js';
import { exerciseEditView } from './views/exerciseEdit.js';
import { moreView } from './views/more.js';
import { trainView } from './views/train.js';
import { cameraTestView } from './views/cameraTest.js';
import { statsView } from './views/statsView.js';
import { exerciseStatsView } from './views/exerciseStats.js';
import { sessionDetailView } from './views/sessionDetail.js';
import { bodyView } from './views/body.js';
import { findActiveSession } from './training.js';

const TABS = [
  { id: 'plan', path: '/plan', label: 'Plan', icon: 'calendar' },
  { id: 'workouts', path: '/workouts', label: 'Workouts', icon: 'list' },
  { id: 'stats', path: '/stats', label: 'Statistik', icon: 'chart' },
  { id: 'exercises', path: '/exercises', label: 'Übungen', icon: 'dumbbell' },
  { id: 'more', path: '/more', label: 'Mehr', icon: 'more' },
];

route('/plan', planView);
route('/workouts', workoutsView);
route('/workouts/:id', workoutEditView);
route('/exercises', exercisesView);
route('/exercises/:id', exerciseEditView);
route('/more', moreView);
route('/train/:id', trainView);
route('/camera/:id', cameraTestView);
route('/stats', statsView);
route('/stats/exercise/:id', exerciseStatsView);
route('/history/:id', sessionDetailView);
route('/body', bodyView);

const viewEl = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
const scrollMemory = new Map();
let currentView = null;
let currentRaw = null;
let renderToken = 0;

function buildTabbar() {
  tabbar.replaceChildren(
    ...TABS.map((t) =>
      h('a', { href: `#${t.path}`, class: 'tab', dataset: { tab: t.id } }, icon(t.icon, 26), h('span', null, t.label))
    )
  );
}

function setActiveTab(id) {
  for (const a of tabbar.children) {
    const on = a.dataset.tab === id;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

async function render() {
  const { raw, path, query } = current();
  const m = match(path);
  if (!m) return navigate('/plan', { replace: true });

  const token = ++renderToken;
  if (currentRaw) scrollMemory.set(currentRaw, window.scrollY);
  closeAllOverlays();
  try {
    await currentView?.cleanup?.();
  } catch (err) {
    console.error(err);
  }
  currentView = null;

  let view;
  try {
    view = await m.handler(m.params, query);
  } catch (err) {
    console.error(err);
    view = { el: h('div', { class: 'page' }, h('div', { class: 'empty' }, h('h3', null, 'Da ist etwas schiefgelaufen'), h('p', null, err.message))), tab: null };
  }
  if (token !== renderToken) {
    view.cleanup?.();
    return;
  }
  revokeTrackedURLsExcept(view.el);
  viewEl.replaceChildren(view.el);
  currentView = view;
  currentRaw = raw;
  setActiveTab(view.tab);
  document.body.classList.toggle('fullscreen', !!view.fullscreen);
  updateResumeBanner(!!view.fullscreen);
  document.title = view.title ? `${view.title} · RepPilot` : 'RepPilot';
  window.scrollTo(0, scrollMemory.get(raw) ?? 0);
}

// Bilder der alten Ansicht freigeben (die neue Ansicht hat ihre URLs gerade erst erzeugt)
let lastViewEl = null;
function revokeTrackedURLsExcept(newEl) {
  if (lastViewEl && lastViewEl !== newEl) {
    const keep = new Set([...newEl.querySelectorAll('img')].map((i) => i.src));
    revokeTrackedURLs(keep);
  }
  lastViewEl = newEl;
}

// Banner „Training läuft – fortsetzen“, solange eine Trainingseinheit offen ist
const resumeEl = document.getElementById('resume');
async function updateResumeBanner(hide) {
  const active = hide ? null : await findActiveSession().catch(() => null);
  resumeEl.hidden = !active;
  document.body.classList.toggle('has-resume', !!active);
  if (!active) return;
  resumeEl.replaceChildren(
    icon('play', 26),
    h('span', { class: 'resume-text' }, 'Training fortsetzen', h('small', null, active.workoutName)),
    icon('chevronRight', 26)
  );
  resumeEl.onclick = () => navigate(`/train/${active.id}`);
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
  try {
    await navigator.serviceWorker.register('sw.js');
  } catch (err) {
    console.warn('Service Worker nicht registriert:', err);
  }
}

async function boot() {
  buildTabbar();
  try {
    await db.openDB();
    applyTheme(await db.getSetting('theme', 'dark'));
    await seedIfNeeded();
  } catch (err) {
    viewEl.replaceChildren(
      h('div', { class: 'page' }, h('div', { class: 'empty' }, h('h3', null, 'Datenbank nicht verfügbar'), h('p', null, err.message),
        h('p', { class: 'muted small' }, 'Tipp: Im privaten Surfmodus kann Safari den Speicher einschränken.')))
    );
    return;
  }
  navigator.storage?.persist?.().catch(() => {});
  registerServiceWorker();
  if (!location.hash) history.replaceState(null, '', '#/plan');
  start(render);
}

document.body.classList.toggle('standalone', !!(navigator.standalone || matchMedia('(display-mode: standalone)').matches));
boot();
