// A capture's channels and the qualities it plays at. `raw` holds every channel as captured: the upstream, changed only
// by reading its take again. Each quality is a computed cache of it, keyed by what it was made from:
// - Full plays `raw` itself.
// - Default is kept in the project as the Clip's `data`, stamped (`made`) with the raw and data it was made as.
// - Draft is made when first asked for and kept on this device (IndexedDB), by the raw it was made from.
// A quality not made yet plays the next finer one there is (raw at last), and asking for it makes it, so plays after have
// it. A change to `raw` changes its key, so no stale quality plays. An edit to `data` (curves, keys, IK, a bake) breaks its
// stamp: the data is then authored and plays as it is at every quality, `raw` kept, so Unbake makes it again.
import { pref, setPref } from '../store/device.js';
import { ref } from 'vue';
import { compressData } from './channels.js';
import { encodeData, TOLERANCE } from './spectral.js';
import { recall, update } from '../store/kv.js';

export const QUALITIES = ['draft', 'default', 'full'];
const SCALE = { draft: 4, default: 1 };
// (a face point or shape moving less than this from its first frame is kept once)
const STILL = { face: 0.015, shapes: 0.015 };
export const atQuality = (kind, d, quality = 'default') => {
  const s = SCALE[quality];
  return encodeData(kind, STILL[kind] ? compressData(kind, d, STILL[kind] * s) : d, (TOLERANCE[kind] ?? 2e-3) * s);
};

// ---- What a channel was made from: its content's hash, once per object
const hashes = new WeakMap();
export function sigOf(v) {
  if (!v || typeof v !== 'object') return '';
  let h = hashes.get(v); if (h) return h;
  // (two FNV-1a hashes, 64 bits between them)
  let a = 0x811c9dc5, b = 0x9e3779b9;
  const mix = (n) => { a = Math.imul(a ^ n, 0x01000193) >>> 0; b = Math.imul(b ^ n, 0x5bd1e995) >>> 0; };
  const walk = (x) => {
    if (typeof x === 'number') mix(Math.round(x * 1e6) | 0);
    else if (typeof x === 'string') for (let i = 0; i < x.length; i++) mix(x.charCodeAt(i));
    else if (Array.isArray(x)) { mix(x.length); for (const e of x) walk(e); }
    else if (x && typeof x === 'object') for (const k of Object.keys(x).sort()) { walk(k); walk(x[k]); }
  };
  walk(v); h = `${a.toString(36)}.${b.toString(36)}`; hashes.set(v, h);
  return h;
}

// a capture kept: `raw` as captured, its Default as `data`, and the stamp that says `data` is still made from `raw`
// (parse: the Clip schema's Data parse, so the stamp hashes the data as the project keeps it)
export function captureOf(raw, parse = (d) => d) {
  const data = Object.fromEntries(Object.entries(raw).map(([kind, d]) => [kind, parse(atQuality(kind, d))]));
  return { raw, data, made: Object.fromEntries(Object.keys(raw).map((kind) => [kind, { raw: sigOf(raw[kind]), data: sigOf(data[kind]) }])) };
}
// whether a kind's data is still Default made from its raw, untouched
export const derived = (clip, kind) => { const m = clip.made?.[kind]; return !!m && !!clip.raw?.[kind] && m.raw === sigOf(clip.raw[kind]) && m.data === sigOf(clip.data?.[kind]); };

// ---- The quality played, on this device, and the caches made for it
const KEY = 'aya:motion-quality';
export const quality = ref(pref(KEY, 'default'));
export const setQuality = (q) => { quality.value = q; setPref(KEY, q); };
// (bumped as a cache is made, so the programs that played a coarser one compile again)
export const qualityVersion = ref(0);
const made = new Map(), making = new Set();
const cacheKey = (kind, raw, q) => `quality:${q}:${kind}:${sigOf(raw)}`;
function make(kind, raw, q) {
  const key = cacheKey(kind, raw, q); if (making.has(key)) return; making.add(key);
  const done = (d) => { made.set(key, d); making.delete(key); qualityVersion.value++; };
  const build = () => { const d = atQuality(kind, raw, q); done(d); if (typeof indexedDB !== 'undefined') update(key, () => d).catch(() => {}); };
  const later = globalThis.requestIdleCallback ?? ((f) => setTimeout(f, 0));
  (typeof indexedDB !== 'undefined' ? recall(key).catch(() => null) : Promise.resolve(null)).then((d) => (d ? done(d) : later(build)));
}
// a kind's data at a quality, if there is one yet: Full is raw, Default the kept data, others the device's cache
function at(clip, kind, q) {
  if (q === 'full') return clip.raw[kind];
  if (q === 'default') return clip.data[kind];
  const key = cacheKey(kind, clip.raw[kind], q);
  if (!made.has(key)) make(kind, clip.raw[kind], q);
  return made.get(key);
}
// a Clip's data as it plays at the quality chosen: each kind still made from its capture at that quality, else the next
// finer one there is; authored data as it is
export function playedData(clip, q = quality.value) {
  qualityVersion.value;
  if (!clip.made || q === 'default') return clip.data;
  return Object.fromEntries(Object.entries(clip.data).map(([kind, d]) => [kind,
    derived(clip, kind) ? QUALITIES.slice(QUALITIES.indexOf(q)).map((t) => at(clip, kind, t)).find(Boolean) : d]));
}
