// Cross-origin isolation (SharedArrayBuffer, WASM threads, precise timers) where the host cannot send its headers, as on
// GitHub Pages: the site's pages and workers are answered with COOP and COEP added, every other file goes to the network
// untouched. index.html registers it and loads again once it controls the page.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
// (a page loaded around the worker, as a hard reload does, asks to be taken)
self.addEventListener('message', (event) => { if (event.data === 'claim') event.waitUntil(self.clients.claim()); });

const ISOLATED = new Set(['document', 'iframe', 'worker', 'sharedworker']);
const isolated = (response) => {
  if (!response.status) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (new URL(request.url).origin === self.location.origin && (request.mode === 'navigate' || ISOLATED.has(request.destination))) event.respondWith(fetch(request).then(isolated));
});
