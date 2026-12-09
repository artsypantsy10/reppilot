// Körperdaten: Körpergewicht und optionale Maße erfassen, Verlauf als Diagramm.
import { h, icon, pageHead, field, toast, cls, confirmDialog } from '../ui.js';
import * as db from '../db.js';
import { back } from '../router.js';
import { uuid, toISODate, parseNum, formatNum, fromISODate } from '../util.js';
import { lineChart } from '../charts.js';
import { fmtDay } from '../format.js';

export const BODY_FIELDS = [
  ['weight', 'Gewicht', 'kg'],
  ['chest', 'Brust', 'cm'],
  ['waist', 'Taille', 'cm'],
  ['hips', 'Hüfte', 'cm'],
  ['arm', 'Oberarm', 'cm'],
  ['thigh', 'Oberschenkel', 'cm'],
];

let chartField = 'weight';

export async function bodyView() {
  const listEl = h('div', { class: 'list' });
  const chartWrap = h('div');
  const seg = h('div', { class: 'segmented metric-seg', role: 'radiogroup', 'aria-label': 'Messwert' });

  const date = h('input', { type: 'date', value: toISODate(new Date()), max: toISODate(new Date()), 'aria-label': 'Datum' });
  const inputs = Object.fromEntries(BODY_FIELDS.map(([k, label, unit]) => [k, h('input', { type: 'text', inputmode: 'decimal', class: 'num', placeholder: unit, 'aria-label': `${label} in ${unit}` })]));

  async function load() {
    return (await db.getAll('bodyMetrics')).sort((a, b) => a.date.localeCompare(b.date));
  }

  async function prefill() {
    const all = await load();
    const same = all.find((e) => e.date === date.value);
    for (const [k] of BODY_FIELDS) inputs[k].value = same ? formatNum(same[k]) : '';
  }
  date.addEventListener('change', prefill);

  async function save() {
    const values = Object.fromEntries(BODY_FIELDS.map(([k]) => [k, parseNum(inputs[k].value)]));
    if (BODY_FIELDS.every(([k]) => values[k] == null)) return toast('Bitte mindestens einen Wert eintragen');
    if (!date.value) return toast('Bitte ein Datum wählen');
    const all = await load();
    const same = all.find((e) => e.date === date.value);
    await db.put('bodyMetrics', { ...(same || { id: uuid(), deletedAt: null }), date: date.value, ...values });
    toast(same ? 'Eintrag aktualisiert' : 'Gespeichert');
    render();
  }

  async function render() {
    const all = await load();
    const available = BODY_FIELDS.filter(([k]) => all.some((e) => e[k] != null));
    if (!available.some(([k]) => k === chartField)) chartField = available[0]?.[0] || 'weight';
    seg.hidden = available.length < 2;
    seg.replaceChildren(...available.map(([k, l]) =>
      h('button', { class: cls('seg', chartField === k && 'active'), role: 'radio', 'aria-checked': String(chartField === k), onclick: () => { chartField = k; render(); } }, l)));
    const [, label, unit] = BODY_FIELDS.find(([k]) => k === chartField);
    const pts = all.filter((e) => e[chartField] != null).map((e) => ({ x: fromISODate(e.date), y: e[chartField], tip: fmtDay(fromISODate(e.date)) }));
    chartWrap.replaceChildren(pts.length ? lineChart(pts, { format: (v) => `${formatNum(v)} ${unit}`, ariaLabel: label }) : h('div', { class: 'chart-empty' }, 'Trag oben deinen ersten Wert ein.'));

    listEl.replaceChildren(...[...all].reverse().map((e) =>
      h('div', { class: 'row row-split' },
        h('button', { class: 'row-main row-tap', onclick: () => { date.value = e.date; prefill(); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
          h('div', { class: 'row-title' }, fmtDay(fromISODate(e.date))),
          h('div', { class: 'row-sub' }, BODY_FIELDS.filter(([k]) => e[k] != null).map(([k, l, u]) => `${l} ${formatNum(e[k])} ${u}`).join(' · '))),
        h('button', {
          class: 'icon-btn', 'aria-label': 'Eintrag löschen',
          onclick: async () => {
            if (!(await confirmDialog('Eintrag löschen?', fmtDay(fromISODate(e.date)), { confirm: 'Löschen', danger: true }))) return;
            await db.softDelete('bodyMetrics', e.id);
            render();
          },
        }, icon('trash')))));
  }

  await prefill();
  await render();

  const el = h('div', { class: 'page' },
    pageHead('Körperdaten', { back: () => back('/stats') }),
    h('section', { class: 'card form body-form' },
      field('Datum', date),
      field('Körpergewicht (kg)', inputs.weight),
      h('details', { class: 'more-measures' },
        h('summary', null, 'Körpermaße (optional)'),
        h('div', { class: 'measure-grid' }, BODY_FIELDS.slice(1).map(([k, l]) => field(`${l} (cm)`, inputs[k])))),
      h('button', { class: 'btn btn-primary btn-block btn-lg', onclick: save }, icon('check'), 'Speichern')),
    seg,
    h('section', { class: 'card chart-card' }, chartWrap),
    h('h2', { class: 'section-title' }, 'Einträge'),
    listEl);
  return { el, tab: 'stats', title: 'Körperdaten' };
}
