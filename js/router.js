// Hash-Router (#/pfad?param=wert). Funktioniert ohne Server-Konfiguration,
// z. B. auf GitHub Pages.

const routes = [];
const stack = []; // eigener Verlauf, um "Zurück" zuverlässig zu machen
let listener = () => {};

export function route(pattern, handler) {
  const keys = [];
  const re = new RegExp(
    '^' + pattern.replace(/\/:([^/]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }) + '/?$'
  );
  routes.push({ re, keys, handler });
}

export function current() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs = ''] = raw.split('?');
  return { raw, path, query: new URLSearchParams(qs) };
}

export function match(path) {
  for (const r of routes) {
    const m = path.match(r.re);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { handler: r.handler, params };
    }
  }
  return null;
}

function track(raw, isReplace) {
  if (isReplace || !stack.length) {
    if (stack.length) stack[stack.length - 1] = raw;
    else stack.push(raw);
  } else if (stack.length > 1 && stack[stack.length - 2] === raw) {
    stack.pop();
  } else if (stack[stack.length - 1] !== raw) {
    stack.push(raw);
  }
}

export function navigate(to, { replace = false } = {}) {
  if (replace) {
    history.replaceState(null, '', '#' + to);
    track(to, true);
    listener();
  } else {
    location.hash = to; // löst hashchange aus
  }
}

export function back(fallback = '/') {
  if (stack.length > 1) history.back();
  else navigate(fallback, { replace: true });
}

export function start(onChange) {
  listener = onChange;
  window.addEventListener('hashchange', () => {
    track(current().raw, false);
    listener();
  });
  track(current().raw, true);
  listener();
}
