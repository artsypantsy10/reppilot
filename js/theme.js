// Dunkel / Hell / System
const mq = matchMedia('(prefers-color-scheme: light)');
let mode = 'dark';

function resolve() {
  return mode === 'system' ? (mq.matches ? 'light' : 'dark') : mode;
}

export function applyTheme(m) {
  mode = m || 'dark';
  const t = resolve();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f4f5f7' : '#0b0d10');
}

mq.addEventListener?.('change', () => { if (mode === 'system') applyTheme('system'); });
