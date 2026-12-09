// Drag & Drop zum Sortieren – mit Pointer Events, damit es auch per Finger
// auf dem iPhone funktioniert (HTML5-Drag-and-Drop ist auf iOS unzuverlässig).
//
// Nutzung: makeSortable(liste, { handle: '.grip', onReorder: (von, nach) => … })
// Elemente der Liste brauchen das Attribut data-sortable.

export function makeSortable(list, { handle = '.grip', item = '[data-sortable]', onReorder }) {
  let st = null;

  list.addEventListener('pointerdown', (e) => {
    if (st || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const hd = e.target.closest(handle);
    if (!hd || !list.contains(hd)) return;
    const el = hd.closest(item);
    if (!el || el.parentElement !== list) return;
    e.preventDefault();

    const items = [...list.children].filter((c) => c.matches(item));
    const from = items.indexOf(el);
    const rects = items.map((c) => {
      const r = c.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    });
    let gap = 0;
    if (items.length > 1) {
      const a = from < items.length - 1 ? from : from - 1;
      gap = rects[a + 1].top - (rects[a].top + rects[a].height);
    }

    st = { el, hd, items, from, to: from, rects, gap, startY: e.clientY + window.scrollY, clientY: e.clientY, pointerId: e.pointerId, raf: 0 };
    try { hd.setPointerCapture(e.pointerId); } catch { /* ältere Browser */ }
    el.classList.add('dragging');
    list.classList.add('sorting');
    items.forEach((c) => { if (c !== el) c.style.transition = 'transform 160ms ease'; });
    hd.addEventListener('pointermove', onMove);
    hd.addEventListener('pointerup', onUp);
    hd.addEventListener('pointercancel', onUp);
    st.raf = requestAnimationFrame(autoScroll);
    navigator.vibrate?.(8);
  });

  function update() {
    const { el, items, from, rects, gap } = st;
    const dy = st.clientY + window.scrollY - st.startY;
    el.style.transform = `translateY(${dy}px)`;
    const center = rects[from].top + rects[from].height / 2 + dy;
    let to = 0;
    items.forEach((c, i) => {
      if (i !== from && rects[i].top + rects[i].height / 2 < center) to++;
    });
    st.to = to;
    const shift = rects[from].height + gap;
    items.forEach((c, i) => {
      if (i === from) return;
      let t = 0;
      if (from < to && i > from && i <= to) t = -shift;
      else if (to < from && i >= to && i < from) t = shift;
      c.style.transform = t ? `translateY(${t}px)` : '';
    });
  }

  function onMove(e) {
    if (!st || e.pointerId !== st.pointerId) return;
    e.preventDefault();
    st.clientY = e.clientY;
    update();
  }

  function autoScroll() {
    if (!st) return;
    const top = 90;
    const bottom = window.innerHeight - 150; // Tab-Leiste berücksichtigen
    let v = 0;
    if (st.clientY < top) v = -Math.ceil((top - st.clientY) / 5);
    else if (st.clientY > bottom) v = Math.ceil((st.clientY - bottom) / 5);
    if (v) {
      window.scrollBy(0, v);
      update();
    }
    st.raf = requestAnimationFrame(autoScroll);
  }

  function onUp(e) {
    if (!st || e.pointerId !== st.pointerId) return;
    const { el, hd, items, from, to } = st;
    cancelAnimationFrame(st.raf);
    hd.removeEventListener('pointermove', onMove);
    hd.removeEventListener('pointerup', onUp);
    hd.removeEventListener('pointercancel', onUp);
    items.forEach((c) => { c.style.transform = ''; c.style.transition = ''; });
    el.classList.remove('dragging');
    list.classList.remove('sorting');
    st = null;
    if (to !== from) onReorder(from, to);
  }
}
