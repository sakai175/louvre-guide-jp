const SHELL = 'louvre-shell-v208';
const AUDIO = 'louvre-audio-v3';
const IMAGES = 'louvre-images-v4';
const NAVIGATE_TIMEOUT_MS = 2500;

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './src/app-config.js',
  './src/billing-config.js',
  './src/supabase-config.js',
  './src/i18n.js',
  './src/locales/en.js',
  './src/locales/fr.js',
  './src/locales/ja.js',
  './src/locales/works.en.json',
  './src/locales/works.fr.json',
  './src/my-plan.js',
  './src/main.js',
  './src/app/state.js',
  './src/app/billing.js',
  './src/app/billing-provider.js',
  './src/app/pass-backend.js',
  './src/app/cloud-sync.js',
  './src/app/plan-share.js',
  './src/app/ui-helpers.js',
  './src/app/typography.js',
  './src/app/sheet-swipe.js',
  './src/app/route-loader.js',
  './src/app/r2-audio.js',
  './src/app/audio-analytics.js',
  './src/app/audio-controller.js',
  './src/app/plan-actions.js',
  './src/curio/curio-animations.js',
  './src/curio/curio-fallback.js',
  './src/curio/curio-webgl.js',
  './src/curio/curio-controller.js',
  './src/views/auth-gate.js',
  './src/views/paywall.js',
  './src/views/course-select.js',
  './src/views/map-tab.js',
  './src/views/plan-tab.js',
  './src/views/plan-share-modal.js',
  './src/views/onboarding-tour.js',
  './src/views/plan-complete-popup.js',
  './src/views/audio-tab.js',
  './src/views/settings-tab.js',
  './src/views/work-detail-sheet.js',
  './src/views/mini-player.js',
  './src/catalog.js',
  './src/floor-map.js',
  './src/floor-map-geo.js',
  './src/navigation.js',
  './src/route-progress.js',
  './src/location-support.js',
  './src/navigation-graph.json',
  './src/artwork-images.json',
  './src/image-credits.json',
  './src/works.json',
  './src/r2-audio-manifest.json',
  './src/routes.json',
  './src/provenance.json',
  './src/style.css',
  './src/update.css',
  './src/selection.css',
  './images/mona.jpg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL)
      .then(cache => Promise.all(
        SHELL_ASSETS.map(asset =>
          fetch(new Request(asset, {cache: 'reload'}))
            .then(response => {
              if (!response.ok) throw new Error(`SW precache failed: ${asset}`);
              return cache.put(asset, response);
            })
        )
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key =>
            (key.startsWith('louvre-shell-') && key !== SHELL)
            || (key.startsWith('louvre-audio-') && key !== AUDIO)
            || (key.startsWith('louvre-images-') && key !== IMAGES)
          )
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function serveAudioWithRange(request, cachedResponse) {
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader) return cachedResponse;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) return cachedResponse;
  const buffer = await cachedResponse.clone().arrayBuffer();
  const total = buffer.byteLength;
  if (total === 0) return cachedResponse;
  let start;
  let end;
  if (match[1]) {
    start = Number(match[1]);
    end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
  } else {
    const suffixLen = Number(match[2]);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
    return new Response(null, {status: 416, headers: {'Content-Range': `bytes */${total}`}});
  }
  const chunk = buffer.slice(start, end + 1);
  return new Response(chunk, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': cachedResponse.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Length': String(chunk.byteLength),
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes'
    }
  });
}

function fetchWithTimeout(request, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, {...options, signal: controller.signal})
    .finally(() => clearTimeout(timer));
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  if (/(?:^|\/)audio\//.test(url.pathname)) {
    event.respondWith(
      caches.open(AUDIO).then(async cache => {
        const cached = await cache.match(event.request.url);
        if (cached) return serveAudioWithRange(event.request, cached);
        try {
          return await fetch(event.request);
        } catch {
          return new Response('', {status: 503, statusText: 'Offline'});
        }
      })
    );
    return;
  }
  if (/(?:^|\/)images\//.test(url.pathname)) {
    event.respondWith(
      caches.open(IMAGES).then(async cache => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        try {
          const response = await fetch(event.request);
          if (response.ok) cache.put(event.request, response.clone());
          return response;
        } catch {
          return new Response('', {status: 503, statusText: 'Offline'});
        }
      })
    );
    return;
  }
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(event.request, {cache: 'no-cache'}, NAVIGATE_TIMEOUT_MS)
        .then(response => {
          if (response.ok && !url.search) {
            const copy = response.clone();
            caches.open(SHELL).then(cache => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL);
          return (await cache.match('./index.html'))
            || (await cache.match('./'))
            || new Response('', {status: 503, statusText: 'Offline'});
        })
    );
    return;
  }
  // Atomic Cache-First for versioned SHELL assets so Lie-Fi never stalls or mixes module versions.
  event.respondWith(
    caches.open(SHELL).then(async cache => {
      const cached = await cache.match(event.request, {ignoreSearch: true});
      if (cached) return cached;
      try {
        const response = await fetch(event.request, {cache: 'no-cache'});
        if (response.ok && !url.search) {
          cache.put(event.request, response.clone());
        }
        return response;
      } catch {
        return new Response('', {status: 503, statusText: 'Offline'});
      }
    })
  );
});
