// The app's version, its git commit with + when the checkout had uncommitted changes: what a review was made on. As the
// dev server reports it, read at start and when the window comes back; a build's as it was built.
export const appVersion = { value: import.meta.env?.AYA_VERSION ?? '' };
const read = () => fetch('/api/version').then((r) => (r.ok ? r.text() : ''), () => '').then((v) => { appVersion.value = v.trim(); });
if (globalThis.window && import.meta.env?.DEV) { read(); addEventListener('focus', read); }
