// Körperfigur (vorne/hinten) als SVG. Jede Muskelgruppe ist eine eigene Fläche,
// die je nach Belastungsstufe eingefärbt wird (eine Farbe, hell → kräftig).

const NS = 'http://www.w3.org/2000/svg';
const C = 100; // Mittelachse einer Ansicht

function el(tag, attrs = {}, ...children) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

// Pfade als Punktlisten: [Befehl, x, y, …]. mirror() spiegelt an der Mittelachse.
function path(cmds) {
  return cmds.map((c) => (typeof c === 'string' ? c : c.length === 3 ? `${c[0]}${c[1]},${c[2]}` : `${c[0]},${c[1]}`)).join(' ');
}
function mirror(cmds) {
  return cmds.map((c) => (typeof c === 'string' ? c : c.length === 3 ? [c[0], 2 * C - c[1], c[2]] : [2 * C - c[0], c[1]]));
}

// ---------- Silhouette ----------
const SILHOUETTE = {
  head: () => el('ellipse', { cx: C, cy: 30, rx: 16, ry: 20 }),
  neck: () => el('path', { d: 'M92,44 L108,44 L111,62 L89,62 Z' }),
  torso: () => el('path', { d: 'M74,62 C86,58 114,58 126,62 C140,66 147,78 147,94 L141,150 C139,168 135,180 133,190 L67,190 C65,180 61,168 59,150 L53,94 C53,78 60,66 74,62 Z' }),
  pelvis: () => el('path', { d: 'M67,184 L133,184 L130,210 L100,218 L70,210 Z' }),
};
function limbs(g) {
  for (const side of [1, -1]) {
    const x = (v) => (side === 1 ? v : 2 * C - v);
    g.append(
      el('line', { x1: x(57), y1: 80, x2: x(50), y2: 132, 'stroke-width': 19 }),
      el('line', { x1: x(50), y1: 134, x2: x(44), y2: 188, 'stroke-width': 15 }),
      el('ellipse', { cx: x(42), cy: 200, rx: 7, ry: 10, stroke: 'none' }),
      el('line', { x1: x(84), y1: 200, x2: x(82), y2: 282, 'stroke-width': 30 }),
      el('line', { x1: x(82), y1: 286, x2: x(81), y2: 360, 'stroke-width': 21 }),
      el('ellipse', { cx: x(80), cy: 372, rx: 10, ry: 7, stroke: 'none' })
    );
  }
}

// ---------- Muskeln (linke Bildhälfte; wird gespiegelt) ----------
const FRONT = {
  Schultern: [['M', 74, 64], 'C', [60, 64], [50, 72], [49, 90], 'C', [53, 94], [57, 96], [61, 96], 'C', [62, 84], [66, 74], [78, 68], 'Z'],
  Brust: [['M', 98, 70], 'L', [81, 70], 'C', [71, 74], [65, 84], [65, 96], 'C', [71, 105], [88, 107], [98, 101], 'Z'],
  Bizeps: [['M', 50, 98], 'C', [45, 108], [44, 120], [47, 130], 'L', [57, 130], 'C', [60, 120], [60, 108], [59, 99], 'Z'],
  Unterarme: [['M', 46, 137], 'C', [41, 151], [40, 168], [41, 184], 'L', [49, 184], 'C', [53, 168], [56, 152], [56, 137], 'Z'],
  BauchSeite: [['M', 84, 108], 'C', [76, 114], [72, 134], [74, 160], 'C', [77, 168], [81, 173], [85, 176], 'Z'],
  Beine: [['M', 75, 196], 'C', [69, 216], [69, 248], [73, 274], 'L', [91, 277], 'C', [95, 252], [97, 220], [95, 198], 'Z'],
  Waden: [['M', 74, 292], 'C', [70, 312], [72, 334], [76, 352], 'L', [85, 352], 'C', [89, 334], [89, 312], [87, 292], 'Z'],
};
const BACK = {
  Schultern: FRONT.Schultern,
  Ruecken: [['M', 79, 76], 'C', [68, 92], [66, 120], [74, 146], 'L', [95, 157], 'L', [97, 118], 'L', [92, 80], 'Z'],
  Trizeps: [['M', 48, 98], 'C', [44, 110], [44, 122], [48, 132], 'L', [58, 130], 'C', [60, 118], [59, 105], [57, 98], 'Z'],
  Unterarme: FRONT.Unterarme,
  Gesaess: [['M', 98, 188], 'C', [84, 186], [72, 194], [72, 209], 'C', [74, 223], [88, 227], [98, 221], 'Z'],
  Beine: [['M', 74, 229], 'C', [70, 248], [71, 264], [75, 279], 'L', [92, 279], 'C', [96, 262], [96, 245], [95, 229], 'Z'],
  Waden: [['M', 74, 290], 'C', [66, 306], [68, 330], [76, 350], 'L', [86, 350], 'C', [92, 330], [92, 306], [88, 290], 'Z'],
};
const KEY_TO_GROUP = { BauchSeite: 'Bauch', Ruecken: 'Rücken', Gesaess: 'Gesäß' };

function abs() {
  const d = [];
  for (const [y, hgt] of [[106, 17], [125, 17], [144, 17], [163, 15]]) {
    d.push(`M${C - 13},${y + 2} Q${C - 13},${y} ${C - 11},${y} H${C - 2} V${y + hgt} H${C - 12} Z`);
    d.push(`M${C + 13},${y + 2} Q${C + 13},${y} ${C + 11},${y} H${C + 2} V${y + hgt} H${C + 12} Z`);
  }
  return d.join(' ');
}
function traps() {
  return 'M100,48 L86,60 L74,67 L92,74 L100,114 L108,74 L126,67 L114,60 Z';
}
function lowerBack() {
  return 'M88,160 L112,160 L115,183 L85,183 Z';
}

/**
 * levels: Map Gruppe → Stufe 0–4; selected: Gruppe; onSelect(gruppe)
 */
export function muscleFigure({ levels, selected, onSelect, labels = true }) {
  const svg = el('svg', { viewBox: '0 0 440 404', class: 'muscle-figure', role: 'img', 'aria-label': 'Körperfigur mit Belastung der Muskelgruppen' });

  function view(offsetX, defs, extras, caption) {
    const g = el('g', { transform: `translate(${offsetX},0)` });
    const body = el('g', { class: 'mf-body' });
    Object.values(SILHOUETTE).forEach((f) => body.append(f()));
    limbs(body);
    g.append(body);
    const add = (group, d) => {
      const lvl = levels.get(group) ?? 0;
      const p = el('path', { d, class: `mf-muscle lvl${lvl}${selected === group ? ' sel' : ''}`, 'data-group': group, tabindex: '0', role: 'button', 'aria-label': `${group}, Stufe ${lvl} von 4` });
      p.addEventListener('click', () => onSelect?.(group));
      p.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(group); } });
      g.append(p);
    };
    for (const [key, cmds] of Object.entries(defs)) {
      const group = KEY_TO_GROUP[key] || key;
      add(group, `${path(cmds)} ${path(mirror(cmds))}`);
    }
    extras.forEach(([group, d]) => add(group, d));
    if (labels) g.append(el('text', { x: C, y: 400, class: 'mf-caption', 'text-anchor': 'middle' }, document.createTextNode(caption)));
    return g;
  }

  svg.append(
    view(10, FRONT, [['Bauch', abs()]], 'Vorne'),
    view(230, BACK, [['Rücken', traps()], ['Rücken', lowerBack()]], 'Hinten')
  );
  return svg;
}
