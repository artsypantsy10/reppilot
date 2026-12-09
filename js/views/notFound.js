import { h, pageHead, emptyState } from '../ui.js';
import { back } from '../router.js';

export function notFoundView(title, fallback) {
  const el = h(
    'div',
    { class: 'page' },
    pageHead(title, { back: () => back(fallback) }),
    emptyState('info', title, 'Der Eintrag wurde gelöscht oder existiert nicht.', h('button', { class: 'btn btn-secondary', onclick: () => back(fallback) }, 'Zurück'))
  );
  return { el, tab: null, title };
}
