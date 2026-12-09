// UI-Bausteine: DOM-Helfer, Icons, Dialoge, Toasts.

/** h('div', { class: 'x', onclick }, kind1, kind2 …) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let value;
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith('--')) el.style.setProperty(sk, sv);
          else el.style[sk] = sv;
        }
      } else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden' || k === 'multiple') el[k] = !!v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  if (value !== undefined) el.value = value; // nach den <option>s setzen
  return el;
}

export const cls = (...names) => names.filter(Boolean).join(' ');

const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
  grip: '<path stroke-width="3" d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  more: '<path stroke-width="3" d="M5 12h.01M12 12h.01M19 12h.01"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  unlink: '<path d="M9 15l-1 1a3 3 0 0 1-4.24-4.24l2-2M15 9l1-1a3 3 0 0 1 4.24 4.24l-2 2M4 4l16 16"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  dumbbell: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><path stroke-width="3" d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  repeat: '<path d="m17 2 3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="m7 22-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
  sort: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  arrowDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor"/>',
  volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M10 17h4"/>',
  flame: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 1.5 1 2 2.5 2 4 1-1 1-4 1-7z"/>',
  scale: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 9a5 5 0 0 1 8 0M12 9l1.5-2"/>',
  share: '<path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 12v8h14v-8"/>',
};

export function icon(name, size = 24) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return span;
}

// ---------- Objekt-URLs für Bilder (werden beim Ansichtswechsel freigegeben) ----------
const urls = new Set();
export function trackedURL(blob) {
  const u = URL.createObjectURL(blob);
  urls.add(u);
  return u;
}
export function revokeTrackedURLs(keep = new Set()) {
  for (const u of [...urls]) {
    if (keep.has(u)) continue;
    URL.revokeObjectURL(u);
    urls.delete(u);
  }
}

// ---------- Seitenbausteine ----------
export function pageHead(title, { back, actions = [], sub } = {}) {
  return h(
    'header',
    { class: 'page-head' },
    back
      ? h('button', { class: 'icon-btn back', 'aria-label': 'Zurück', onclick: back }, icon('chevronLeft', 28))
      : null,
    h('div', { class: 'page-head-text' }, h('h1', null, title), sub ? h('div', { class: 'page-sub' }, sub) : null),
    h('div', { class: 'page-actions' }, actions)
  );
}

export function fab(label, onclick) {
  return h('button', { class: 'fab', onclick }, icon('plus', 26), h('span', null, label));
}

export function selectEl(options, value, placeholder, onChange, attrs = {}) {
  return h(
    'select',
    { value: value ?? '', onchange: (e) => onChange(e.target.value), ...attrs },
    placeholder != null ? h('option', { value: '' }, placeholder) : null,
    options.map((o) => (typeof o === 'string' ? h('option', { value: o }, o) : h('option', { value: o.value }, o.label)))
  );
}

export function emptyState(iconName, title, text, action) {
  return h(
    'div',
    { class: 'empty' },
    h('div', { class: 'empty-icon' }, icon(iconName, 40)),
    h('h3', null, title),
    text ? h('p', null, text) : null,
    action || null
  );
}

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'field-hint' }, hint) : null);
}

/** Textarea, die mit dem Inhalt mitwächst. */
export function autoGrow(textarea) {
  const fit = () => {
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight + 2}px`;
  };
  textarea.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return textarea;
}

// ---------- Overlays ----------
function overlayRoot() {
  return document.getElementById('overlay-root');
}

export function openSheet({ title, body, footer, onClose, className }) {
  let closed = false;
  const panel = h(
    'div',
    { class: cls('sheet', className), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h(
      'div',
      { class: 'sheet-head' },
      h('h2', null, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Schließen', onclick: () => close(null) }, icon('x'))
    ),
    h('div', { class: 'sheet-body' }, body),
    footer ? h('div', { class: 'sheet-foot' }, footer) : null
  );
  const backdrop = h('div', { class: 'backdrop', onclick: () => close(null) });
  const wrap = h('div', { class: 'overlay' }, backdrop, panel);
  overlayRoot().append(wrap);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => wrap.classList.add('open'));

  function close(result) {
    if (closed) return;
    closed = true;
    wrap.classList.remove('open');
    setTimeout(() => {
      wrap.remove();
      if (!overlayRoot().children.length) document.body.classList.remove('no-scroll');
    }, 220);
    onClose?.(result);
  }
  wrap.closeOverlay = () => close(null);
  return { close, panel };
}

export function closeAllOverlays() {
  for (const w of [...overlayRoot().children]) w.closeOverlay?.();
}

/**
 * Auswahl-Dialog. choices: [{ label, value, danger, icon }]
 * Gibt den gewählten value zurück oder null.
 */
export function choose(title, message, choices) {
  return new Promise((resolve) => {
    let picked = null;
    const sheet = openSheet({
      title,
      className: 'sheet-small',
      body: h(
        'div',
        { class: 'choices' },
        message ? h('p', { class: 'muted' }, message) : null,
        choices.map((c) =>
          h(
            'button',
            {
              class: cls('btn btn-block', c.danger ? 'btn-danger' : c.primary ? 'btn-primary' : 'btn-secondary'),
              onclick: () => {
                picked = c.value;
                sheet.close();
              },
            },
            c.icon ? icon(c.icon) : null,
            h('span', null, c.label)
          )
        )
      ),
      onClose: () => resolve(picked),
    });
  });
}

export async function confirmDialog(title, message, { confirm = 'OK', danger = false } = {}) {
  const r = await choose(title, message, [
    { label: confirm, value: true, danger, primary: !danger },
    { label: 'Abbrechen', value: false },
  ]);
  return r === true;
}

let toastTimer = null;
export function toast(message) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/[\s-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
}
