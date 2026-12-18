const CACHE_NAME = 'workout-helper-v28';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/reset.css',
  './css/variables.css',
  './css/layout.css',
  './css/components.css',
  './css/dashboard.css',
  './css/records.css',
  './css/workout.css',
  './css/body.css',
  './css/nutrition.css',
  './css/supplements.css',
  './css/sleep.css',
  './css/reports.css',
  './css/responsive.css',
  './js/app.js',
  './js/version.js',
  './js/theme.js',
  './js/sync.js',
  './js/state.js',
  './js/storage.js',
  './js/migration.js',
  './js/utils.js',
  './js/gamification/gamification-config.js',
  './js/gamification/gamification.js',
  './js/dashboard/dashboard.js',
  './js/dashboard/analytics.js',
  './js/reports/report-analytics.js',
  './js/reports/reports.js',
  './js/workout/exercise-library-data.js',
  './js/workout/exercise-library.js',
  './js/workout/routine-presets.js',
  './js/workout/cardio.js',
  './js/workout/workout.js',
  './js/workout/exercise-history.js',
  './js/workout/progressive-overload.js',
  './js/workout/volume-analysis.js',
  './js/body/body-photos-db.js',
  './js/body/body-records.js',
  './js/body/inbody.js',
  './js/body/body-analysis.js',
  './js/nutrition/nutrition.js',
  './js/nutrition/nutrition-analysis.js',
  './js/supplements/supplements.js',
  './js/supplements/supplement-analytics.js',
  './js/sleep/sleep.js',
  './js/sleep/sleep-analytics.js',
  './js/records/records.js',
  './js/plan/plan.js',
  './js/settings/settings.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => {})))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.pathname.endsWith('/version.json') || reqUrl.pathname === '/version.json') {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
