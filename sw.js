// Service Worker: macht die App offline-fähig.
// Bei jeder Änderung VERSION erhöhen (und APP_VERSION in js/version.js),
// damit iPhones die neuen Dateien laden.
const VERSION = '0.6.0';
const CACHE = `reppilot-${VERSION}`;

const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/icon-maskable-512.png',
  'js/app.js',
  'js/charts.js',
  'js/csv.js',
  'js/format.js',
  'js/stats.js',
  'js/device.js',
  'js/startTraining.js',
  'js/training.js',
  'js/db.js',
  'js/models.js',
  'js/muscleMap.js',
  'js/muscles.js',
  'js/pose/calibration.js',
  'js/pose/landmarker.js',
  'js/pose/metrics.js',
  'js/pose/presets.js',
  'js/pose/repCounter.js',
  'js/pose/tracker.js',
  'js/router.js',
  'js/seed.js',
  'js/sortable.js',
  'js/theme.js',
  'js/ui.js',
  'js/util.js',
  'js/version.js',
  'js/views/body.js',
  'js/views/cameraTest.js',
  'js/views/exerciseEdit.js',
  'js/views/exerciseStats.js',
  'js/views/exercises.js',
  'js/views/more.js',
  'js/views/muscleCard.js',
  'js/views/notFound.js',
  'js/views/pickers.js',
  'js/views/plan.js',
  'js/views/poseSettings.js',
  'js/views/sessionDetail.js',
  'js/views/statsView.js',
  'js/views/train.js',
  'js/views/workoutEdit.js',
  'js/views/workouts.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('reppilot-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fremde Dateien (z. B. später das Pose-Modell vom CDN): einmal laden, dann aus dem Cache.
  if (url.origin !== self.location.origin) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  // Eigene Dateien: sofort aus dem Cache, im Hintergrund aktualisieren.
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached || cache.match('index.html'));
      return cached || network;
    })
  );
});
