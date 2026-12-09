// Karte „Muskeln“: Körperfigur, Legende, Details zur angetippten Gruppe, Rangliste.
import { h, cls, icon } from '../ui.js';
import { muscleFigure } from '../muscleMap.js';
import { muscleLoad, levelFor, LEVELS, MAP_GROUPS, fmtSets } from '../muscles.js';

/**
 * sessions: Trainings im Zeitraum · exMap: Übungen · weeks: Anzahl Wochen (für Ø pro Woche)
 * compact: kleine Variante ohne Rangliste (z. B. im Plan)
 */
export function muscleCard({ sessions, exMap, weeks = 1, title = 'Muskeln diese Woche', compact = false, onOpen }) {
  const load = muscleLoad(sessions, exMap);
  const perWeek = (g) => load.get(g).sets / weeks;
  const levels = new Map(MAP_GROUPS.map((g) => [g, levelFor(perWeek(g))]));
  const ranked = [...MAP_GROUPS].sort((a, b) => load.get(b).sets - load.get(a).sets);
  let selected = load.get(ranked[0]).sets > 0 ? ranked[0] : null;

  let list = null;
  const figWrap = h('div', { class: 'mf-wrap' });
  const detail = h('div', { class: 'mf-detail', 'aria-live': 'polite' });

  function render() {
    figWrap.replaceChildren(muscleFigure({ levels, selected: compact ? null : selected, onSelect: (g) => { if (compact) return onOpen?.(); selected = g; render(); } }));
    if (compact) return;
    list?.querySelectorAll('.mf-row').forEach((r) => r.classList.toggle('active', r.dataset.g === selected));
    if (!selected) {
      detail.replaceChildren(h('p', { class: 'muted small' }, 'Tippe auf einen Muskel, um zu sehen, welche Übungen ihn trainiert haben.'));
      return;
    }
    const e = load.get(selected);
    const parts = [...e.parts.entries()].sort((a, b) => b[1] - a[1]);
    detail.replaceChildren(
      h('div', { class: 'mf-detail-head' },
        h('strong', null, selected),
        h('span', null, `${fmtSets(perWeek(selected))} Sätze${weeks > 1 ? ' / Woche' : ''}`)),
      parts.length
        ? h('div', { class: 'mf-parts' }, parts.map(([name, n]) => h('span', { class: 'mf-part' }, `${name} ${fmtSets(n / weeks)}`)))
        : h('p', { class: 'muted small' }, weeks > 1 ? 'In diesem Zeitraum nicht trainiert.' : 'Diese Woche noch nicht trainiert.')
    );
  }
  render();

  const legend = h('div', { class: 'mf-legend', 'aria-label': 'Legende: Sätze pro Woche' },
    LEVELS.map((l, i) => h('span', { class: 'mf-legend-item' }, h('i', { class: `lvl${i}` }), l.label)),
    h('span', { class: 'mf-legend-unit' }, weeks > 1 ? 'Sätze Ø/Woche' : 'Sätze'));

  const max = Math.max(12, ...MAP_GROUPS.map(perWeek));
  list = compact ? null : h('div', { class: 'mf-list' },
    ranked.map((g) => h('button', { class: cls('mf-row', g === selected && 'active'), onclick: () => { selected = g; render(); }, dataset: { g } },
      h('span', { class: 'mf-row-name' }, g),
      h('span', { class: 'mf-bar' }, h('i', { class: `lvl${levels.get(g)}`, style: { width: `${Math.max(perWeek(g) > 0 ? 3 : 0, (perWeek(g) / max) * 100)}%` } })),
      h('span', { class: 'mf-row-val' }, fmtSets(perWeek(g))))));

  return h('section', { class: cls('card muscle-card', compact && 'compact'), onclick: compact ? onOpen : null },
    h('div', { class: 'card-head' }, h('h2', null, title), compact ? h('span', { class: 'link-more' }, 'Details') : null),
    figWrap,
    legend,
    compact ? null : detail,
    list ? h('details', { class: 'mf-more' }, h('summary', null, 'Alle Muskelgruppen'), list) : null,
    compact ? null : h('p', { class: 'muted tiny' }, 'Hauptmuskel = 1 Satz, mitbeanspruchte Muskeln = ½ Satz. Richtwert für Muskelaufbau: etwa 10–20 Sätze pro Muskel und Woche.'));
}

/** Kompakte Zeile: kleine Figur + wichtigste Infos. Antippen öffnet die Statistik. */
export function muscleMini({ sessions, exMap, onOpen }) {
  const load = muscleLoad(sessions, exMap);
  const levels = new Map(MAP_GROUPS.map((g) => [g, levelFor(load.get(g).sets)]));
  const ranked = [...MAP_GROUPS].sort((a, b) => load.get(b).sets - load.get(a).sets);
  const top = ranked.filter((g) => load.get(g).sets > 0).slice(0, 3);
  const open = MAP_GROUPS.filter((g) => !load.get(g).sets);
  return h('button', { class: 'card muscle-mini', onclick: onOpen, 'aria-label': 'Muskeln diese Woche – Details öffnen' },
    h('div', { class: 'mini-fig' }, muscleFigure({ levels, labels: false })),
    h('div', { class: 'mini-text' },
      h('strong', null, 'Muskeln diese Woche'),
      top.length
        ? [h('span', null, h('b', null, 'Meiste Sätze: '), top.join(', ')),
           open.length ? h('span', null, h('b', null, 'Noch offen: '), open.length > 4 ? `${open.slice(0, 4).join(', ')} …` : open.join(', ')) : h('span', null, 'Alle Gruppen trainiert')]
        : h('span', null, 'Noch kein Training diese Woche')),
    h('span', { class: 'mini-chev' }, icon('chevronRight')));
}
