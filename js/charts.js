// Kleine SVG-Diagramme ohne Bibliothek: Linie (Verlauf) und Balken (Wochen/Monate).
// Gestaltung: 2-px-Linie, Fläche als 10-%-Schleier, Punkte mit Ring in Hintergrundfarbe,
// Haarlinien-Raster, nur Endwert und Maximum beschriftet; Antippen zeigt einen Tooltip.
import { h } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  el.append(...children.filter(Boolean));
  return el;
}

/** „Schöne“ Achsenwerte (1, 2, 2,5, 5 × 10^n) */
export function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((st) => span / st <= count) || 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return { lo, hi, ticks };
}

function shortNum(v) {
  if (Math.abs(v) >= 10000) return `${Math.round(v / 1000)}K`;
  return String(Math.round(v * 10) / 10).replace('.', ',');
}

/** Container, der bei Größenänderung neu zeichnet. */
function responsive(className, height, draw) {
  const svg = s('svg', { class: 'chart-svg', role: 'img' });
  const tip = h('div', { class: 'chart-tip', hidden: true });
  const box = h('div', { class: className, style: { height: `${height}px` } }, svg, tip);
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    const W = box.clientWidth;
    if (!W || W === lastW) return;
    lastW = W;
    svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
    svg.setAttribute('width', W);
    svg.setAttribute('height', height);
    svg.replaceChildren();
    draw(svg, tip, W, height);
  });
  ro.observe(box);
  return box;
}

function showTip(tip, x, W, html) {
  tip.hidden = false;
  tip.replaceChildren(...html);
  const tw = tip.offsetWidth;
  tip.style.left = `${Math.max(4, Math.min(W - tw - 4, x - tw / 2))}px`;
}

/**
 * Liniendiagramm.
 * points: [{ x: Datum (ISO/Date), y: Zahl, highlight?: bool }]
 * opts: { height, format(y) → Text, dateFormat(Date) → Text, ariaLabel }
 */
export function lineChart(points, { height = 220, format = shortNum, dateFormat, ariaLabel = 'Verlauf' } = {}) {
  const pts = points.filter((p) => p.y != null).map((p) => ({ ...p, t: new Date(p.x).getTime() }));
  const fmtDate = dateFormat || ((d) => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }));
  if (!pts.length) return h('div', { class: 'chart-empty' }, 'Noch keine Daten');

  return responsive('chart', height, (svg, tip, W, H) => {
    svg.setAttribute('aria-label', `${ariaLabel}: ${pts.length} Werte, zuletzt ${format(pts[pts.length - 1].y)}`);
    const pad = { l: 44, r: 18, t: 22, b: 26 };
    const ys = pts.map((p) => p.y);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    const spread = maxY - minY || Math.max(1, Math.abs(maxY) * 0.1);
    minY = Math.max(0, minY - spread * 0.15);
    maxY += spread * 0.15;
    const { lo, hi, ticks } = niceTicks(minY, maxY, 4);
    const t0 = pts[0].t;
    const t1 = pts[pts.length - 1].t;
    const X = (t) => (t1 === t0 ? (pad.l + W - pad.r) / 2 : pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r));
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (H - pad.t - pad.b);

    // Raster + y-Achse
    for (const v of ticks) {
      svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: Y(v), y2: Y(v), class: 'chart-grid' }));
      svg.append(s('text', { x: pad.l - 8, y: Y(v) + 4, class: 'chart-axis', 'text-anchor': 'end' }, document.createTextNode(shortNum(v))));
    }
    // x-Achse: erstes und letztes Datum
    svg.append(s('text', { x: X(t0), y: H - 6, class: 'chart-axis', 'text-anchor': pts.length === 1 ? 'middle' : 'start' }, document.createTextNode(fmtDate(new Date(t0)))));
    if (pts.length > 1) svg.append(s('text', { x: X(t1), y: H - 6, class: 'chart-axis', 'text-anchor': 'end' }, document.createTextNode(fmtDate(new Date(t1)))));

    // Fläche + Linie
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    if (pts.length > 1) {
      svg.append(s('path', { d: `${line}L${X(t1)},${Y(lo)}L${X(t0)},${Y(lo)}Z`, class: 'chart-area' }));
      svg.append(s('path', { d: line, class: 'chart-line' }));
    }
    // Punkte (bei vielen Werten nur Rekorde und letzter)
    const many = pts.length > 24;
    pts.forEach((p, i) => {
      const last = i === pts.length - 1;
      if (many && !p.highlight && !last) return;
      svg.append(s('circle', { cx: X(p.t), cy: Y(p.y), r: p.highlight ? 5.5 : 4, class: p.highlight ? 'chart-dot pr' : 'chart-dot' }));
    });
    // Beschriftung: letzter Wert und Maximum
    const lastP = pts[pts.length - 1];
    const maxP = pts.reduce((a, b) => (b.y > a.y ? b : a));
    const label = (p, txt) => {
      const x = X(p.t);
      const anchor = x > W - 60 ? 'end' : x < pad.l + 30 ? 'start' : 'middle';
      svg.append(s('text', { x, y: Y(p.y) - 10, class: 'chart-label', 'text-anchor': anchor }, document.createTextNode(txt)));
    };
    label(lastP, format(lastP.y));
    if (maxP !== lastP && Math.abs(X(maxP.t) - X(lastP.t)) > 50) label(maxP, format(maxP.y));

    // Interaktion: Fadenkreuz + Tooltip
    const cross = s('line', { y1: pad.t, y2: H - pad.b, class: 'chart-cross', visibility: 'hidden' });
    const focus = s('circle', { r: 6, class: 'chart-dot focus', visibility: 'hidden' });
    svg.append(cross, focus);
    const hit = s('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' });
    svg.append(hit);
    const move = (e) => {
      const r = svg.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const p = pts.reduce((a, b) => (Math.abs(X(b.t) - mx) < Math.abs(X(a.t) - mx) ? b : a));
      cross.setAttribute('x1', X(p.t));
      cross.setAttribute('x2', X(p.t));
      cross.setAttribute('visibility', 'visible');
      focus.setAttribute('cx', X(p.t));
      focus.setAttribute('cy', Y(p.y));
      focus.setAttribute('visibility', 'visible');
      showTip(tip, X(p.t), W, [h('strong', null, format(p.y)), h('span', null, p.tip || fmtDate(new Date(p.t)))]);
    };
    const leave = () => { cross.setAttribute('visibility', 'hidden'); focus.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerleave', leave);
  });
}

/**
 * Säulendiagramm.
 * bars: [{ label, value, tip, current? }]
 */
export function barChart(bars, { height = 180, format = shortNum, ariaLabel = 'Balkendiagramm' } = {}) {
  return responsive('chart', height, (svg, tip, W, H) => {
    svg.setAttribute('aria-label', `${ariaLabel}: ${bars.map((b) => `${b.label} ${format(b.value)}`).join(', ')}`);
    const pad = { l: 8, r: 8, t: 22, b: 24 };
    const max = Math.max(1, ...bars.map((b) => b.value));
    const slot = (W - pad.l - pad.r) / bars.length;
    const bw = Math.min(24, slot * 0.62);
    const Y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
    const base = H - pad.b;
    svg.append(s('line', { x1: pad.l, x2: W - pad.r, y1: base, y2: base, class: 'chart-grid' }));
    const maxIdx = bars.reduce((mi, b, i) => (b.value > bars[mi].value ? i : mi), 0);
    bars.forEach((b, i) => {
      const cx = pad.l + slot * (i + 0.5);
      const x = cx - bw / 2;
      const y = Y(b.value);
      const hgt = base - y;
      if (b.value > 0) {
        const r = Math.min(4, hgt, bw / 2);
        // oben abgerundet, an der Grundlinie eckig
        const d = `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${base}Z`;
        svg.append(s('path', { d, class: b.current ? 'chart-bar current' : 'chart-bar' }));
      }
      // Beschriftung nur für aktuellen Zeitraum und Maximum
      if ((b.current || i === maxIdx) && b.value > 0) {
        svg.append(s('text', { x: cx, y: y - 6, class: 'chart-label', 'text-anchor': 'middle' }, document.createTextNode(format(b.value))));
      }
      const showAxis = bars.length <= 8 || i % Math.ceil(bars.length / 6) === (bars.length - 1) % Math.ceil(bars.length / 6);
      if (showAxis) svg.append(s('text', { x: cx, y: H - 6, class: 'chart-axis', 'text-anchor': 'middle' }, document.createTextNode(b.label)));
      // Trefferfläche größer als der Balken
      const hit = s('rect', { x: cx - slot / 2, y: pad.t, width: slot, height: H - pad.t, fill: 'transparent' });
      const show = () => showTip(tip, cx, W, [h('strong', null, b.tipTitle || format(b.value)), h('span', null, b.tip || b.label)]);
      hit.addEventListener('pointerdown', show);
      hit.addEventListener('pointerenter', show);
      hit.addEventListener('pointerleave', () => (tip.hidden = true));
      svg.append(hit);
    });
  });
}
