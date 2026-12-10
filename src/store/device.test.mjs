// This device's preferences: kept under listed keys only, cleared by a reset that leaves project data alone.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const storage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
};
const projectTouched = () => { throw new Error('a reset reached IndexedDB, where projects and recovery snapshots are kept'); };
for (const [name, value] of [['localStorage', storage()], ['sessionStorage', storage()], ['indexedDB', new Proxy({}, { get: projectTouched })]])
  Object.defineProperty(globalThis, name, { value, configurable: true });

const { pref, prefJson, setPref, resetPreferences, PREFERENCES } = await import('./device.js');

// every key starts with aya, so sites sharing the origin (github.io project sites) never meet
assert.deepEqual(PREFERENCES.filter((p) => !p.key.startsWith('aya')), []);

setPref('aya:theme', 'light');
setPref('aya:keymap', { 'screen.x': ['F2'] });
setPref('aya:camera:demo', '4.20');
assert.equal(pref('aya:theme'), 'light');
assert.deepEqual(prefJson('aya:keymap'), { 'screen.x': ['F2'] });
assert.equal(pref('aya:camera:demo'), '4.20', 'a listed prefix covers its keys');
assert.throws(() => setPref('aya:unlisted', 1), /not listed/, 'a new preference must be listed to be kept');

sessionStorage.setItem('aya:gym:watch', '{}');
localStorage.setItem('warmux.settings', '{}');
resetPreferences();
assert.equal(localStorage.length + sessionStorage.length, 1, 'every preference is cleared');
assert.equal(localStorage.getItem('warmux.settings'), '{}', 'another site on the origin keeps its own');
setPref('aya:theme', 'dark');
assert.equal(pref('aya:theme', 'default'), 'default', 'nothing is written back before the reload');

// only device.js reads or writes localStorage, so a reset cannot miss a preference
const sources = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? sources(p) : /\.(js|vue)$/.test(f) ? [p] : []; });
const direct = sources(new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))
  .filter((p) => !/device\.js$|\.test\./.test(p) && /localStorage\.(get|set|remove)Item/.test(readFileSync(p, 'utf8')));
assert.deepEqual(direct, [], 'localStorage used outside store/device.js');
console.log('device: ok');
