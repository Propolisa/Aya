// The Atlas's data and how it is shown: every clip's atoms as points in the latent space of actions (the PCA map from
// the export, or a model's latent points with their sources), each point's clip, and the actions as regions. Points are
// typed arrays kept out of Vue's reactivity; the display settings are reactive.
import { computed, reactive, ref, shallowRef } from 'vue';
import { until } from '@vueuse/core';
import { library, load as loadLibrary, loading as libraryLoading } from '@/motions/library.js';
import { keyOf } from '@/motions/clips.js';
import { readModel, KIND, INDEX, SOURCE_FIELDS } from '@/motion/model.js';
import { clipFinder } from './summary.js';
import { picked } from '@/motions/selection.js';
import { state } from '@/aya.js';
import { ui } from '@/ui/registry.js';

// colour by: the source the clips come from, or their style; points: each atom, or each clip at its atoms' centre;
// atoms: every atom, or only the gait cycles or the one-off moves; axes: the latent component each axis of the view shows
// (x, y, z; -1 none, a flat map); tool: the left-drag's tool
export const display = reactive({ colour: 'source', points: 'atoms', atoms: 'all', actions: true, axes: [0, 1, 2], tool: 'select_box' });
export const atlas = shallowRef(null);
export const status = ref('');

// (the share of each component's tails left out of its bulk, the outliers; the bulk spans -1 to 1 in the view)
const TAIL = 0.01;
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
// each component centred and scaled on its bulk, so the axes read alike and a few outliers cannot flatten the map
export function scalesOf(coords, dims) {
  const n = coords.length / dims;
  return Array.from({ length: dims }, (_, c) => {
    const s = Float64Array.from({ length: n }, (_, i) => coords[i * dims + c]).sort(), lo = quantile(s, TAIL), hi = quantile(s, 1 - TAIL);
    return { mid: (lo + hi) / 2, half: (hi - lo) / 2 || 1 };
  });
}

// a map ({ source, name, clips: [{ name, set, style }], coords: dims per atom, clip and kind (KIND) per atom }) as the
// Atlas draws it, each clip given the library's key: its own where the library has it, else the key of the library's clip of its name
export function useMap({ source, name, clips, dims, coords, clip, kind = new Uint8Array(clip.length), labels = Array.from({ length: dims }, (_, c) => `Component ${c + 1}`), explained = null, measures = {} }) {
  const entries = Object.values(library.value).flat().map((c) => ({ name: c.name, key: keyOf(c) })), find = clipFinder(entries);
  const keyed = clips.map((c) => Object.freeze({ ...c, key: entries[find(c.key, c.name)]?.key ?? null }));
  const at = Float32Array.from(coords);
  display.axes = [0, 1, dims > 2 ? 2 : -1];
  atlas.value = Object.freeze({ source, name, dims, labels, coords: at, clip: Int32Array.from(clip), kind: Uint8Array.from(kind), scales: scalesOf(at, dims),
    clips: keyed, index: new Map(keyed.flatMap((c, i) => (c.key ? [[c.key, i]] : []))), explained, measures });
}
// for checks: a map made up in the page, the display, and the screen (view.js)
globalThis.aya = { ...globalThis.aya, atlas: { useMap, display } };

// the export as the dev server summarizes it (server/atlas.js): its clips, PCA map and measures, fetched once
let summary = null;
const libraryLoaded = () => { loadLibrary(); return until(libraryLoading).toBe(false); };
const summaryOf = () => (summary ??= Promise.all([fetch('/api/atlas'), libraryLoaded()]).then(async ([res]) => {
  if (res.ok) return res.json();
  summary = null; throw new Error(`no map: ${await res.text()}`);
}));
const loading = async (what, load) => {
  status.value = `Loading ${what}`;
  try { await load(); status.value = ''; } catch (e) { status.value = e.message; throw e; }
};

export const loadMap = () => loading('the PCA map', async () => {
  const a = await summaryOf(), coords = a.dots.x.flatMap((x, i) => [x, a.dots.y[i]]);
  useMap({ source: 'pca', name: 'PCA map', clips: a.clips, dims: 2, coords, clip: a.dots.clip, explained: a.explained, measures: a.measures });
});

// a pipeline's model: its atoms at their latent points, each with the clip its sources name (a move sits where its latent
// method placed it: by its own coefficients, or where it leaves the body for a model built before)
export const loadModelMap = (pipeline) => loading(`the ${pipeline} model`, async () => {
  const res = await fetch(`/api/model/${pipeline}`);
  if (!res.ok) throw new Error(`no model for ${pipeline}: build it first (model.build)`);
  const { header, arrays } = readModel(new Uint8Array(await res.arrayBuffer()));
  if (!header.sources) throw new Error(`the ${pipeline} model was built before atoms kept their sources: build it again`);
  const a = await summaryOf(), find = clipFinder(a.clips), dims = header.latent.dims, latentMethod = header.pipeline.latent?.method, { clips, keys = [] } = header.sources;
  const index = arrays[header.atoms.index], latent = arrays[header.latent.buffer], from = arrays[header.sources.buffer], coords = [], clip = [], kind = [];
  for (let k = 0; k < from.length / SOURCE_FIELDS; k++) {
    const s = from[SOURCE_FIELDS * k], c = find(keys[s], clips[s]);
    if (c === undefined) continue;
    coords.push(...latent.subarray(k * dims, k * dims + dims)); clip.push(c); kind.push(index[INDEX * k]);
  }
  useMap({ source: pipeline, name: `${pipeline} model`, clips: a.clips, dims, coords, clip, kind, labels: componentNames(latentMethod, dims), measures: a.measures });
});

// what each latent component is, by the method that made the space (motion/methods/latent.js): principal components,
// then the speeds a method adds as axes of their own
const SPEEDS = ['Forward Speed', 'Sideways Speed', 'Turn Rate'], ADDED = { 'pca-control': SPEEDS, control: [...SPEEDS, 'Tempo'] };
const componentNames = (method, dims) => { const added = ADDED[method] ?? []; return [...Array.from({ length: dims - added.length }, (_, c) => `Component ${c + 1}`), ...added]; };

// the first pipeline's model that is built, else the PCA map
export async function loadFirstMap(pipelines) {
  for (const id of pipelines) if (await loadModelMap(id).then(() => true, () => false)) return;
  await loadMap().catch(() => {});
}

// a point of the map in the view's world: the x axis's component on x, the y axis's on z and the z axis's up, as
// Blender's Z is up; `value` holds each component's value (an atom's, a sequence's or the cursor's)
export const toWorld = (value, out = [0, 0, 0]) => {
  const { scales } = atlas.value, [ax, ay, az] = display.axes, norm = (c) => (c < 0 ? 0 : (value[c] - scales[c].mid) / scales[c].half);
  out[0] = norm(ax); out[1] = norm(az); out[2] = norm(ay); return out;
};
// a world point on the map's plane as the values of the components the x and y axes show
export const fromWorld = ([wx, , wz]) => {
  const { scales } = atlas.value, [ax, ay] = display.axes, value = [];
  value[ax] = wx * scales[ax].half + scales[ax].mid; value[ay] = wz * scales[ay].half + scales[ay].mid; return value;
};

// the points drawn: each atom of the kinds shown, or each clip at their centre, as world positions (3 per point) and
// their clip; and how many atoms they show
const KINDS = { all: null, cycles: KIND.cycle, moves: KIND.move };
export const shown = computed(() => {
  const a = atlas.value; if (!a) return null;
  const only = KINDS[display.atoms], kept = [...a.clip.keys()].filter((i) => only === null || a.kind[i] === only);
  const at = new Float32Array(3 * kept.length), clip = Int32Array.from(kept, (i) => a.clip[i]), p = [0, 0, 0];
  kept.forEach((i, j) => at.set(toWorld(a.coords.subarray(i * a.dims, i * a.dims + a.dims), p), 3 * j));
  return { ...(display.points === 'clips' ? centres(at, clip, a.clips.length) : { at, clip }), atoms: kept.length };
});
function centres(at, clip, count) {
  const sum = new Float64Array(3 * count), n = new Uint32Array(count);
  for (let i = 0; i < clip.length; i++) { for (let k = 0; k < 3; k++) sum[3 * clip[i] + k] += at[3 * i + k]; n[clip[i]]++; }
  const kept = [...n.keys()].filter((c) => n[c]);
  return { at: Float32Array.from(kept.flatMap((c) => [0, 1, 2].map((k) => sum[3 * c + k] / n[c]))), clip: Int32Array.from(kept) };
}
// the keys of the clips on the map
export const clipKeys = () => { const a = atlas.value; return a ? [...new Set(a.clip)].map((c) => a.clips[c].key).filter(Boolean) : []; };
export const flat = computed(() => display.axes[2] < 0);

// one flag per clip, set where the clip is selected
export const selectedClips = computed(() => {
  const a = atlas.value, flags = new Uint8Array(a?.clips.length ?? 0);
  for (const key of picked.value) { const c = a?.index.get(key); if (c !== undefined) flags[c] = 1; }
  return flags;
});

// the groups points are coloured by, in a fixed order: the sources as their sets file them, or the styles most clips
// have (the rest as Other)
const SOURCES = { hold: 'HOLD', '100style': '100STYLE', cmu: 'CMU', accad: 'ACCAD', parkour: 'Parkour', parc: 'Parkour', abm: 'Biomechanics', abmlegs: 'Biomechanics', generated: 'Generated', kimodo: 'Generated', dijon: 'Runners', bath: 'Runners', dorn: 'Runners' };
export const SERIES = 8;
export const groups = computed(() => {
  const clips = atlas.value?.clips ?? [], placed = [...new Set(atlas.value?.clip ?? [])].map((c) => clips[c]);
  const label = display.colour === 'source' ? (c) => SOURCES[c.set] ?? c.set : (c) => c.style;
  const counts = new Map(); for (const c of placed) counts.set(label(c), (counts.get(label(c)) ?? 0) + 1);
  const names = display.colour === 'source' ? [...new Set(Object.values(SOURCES))] : [...counts].sort((a, b) => b[1] - a[1]).slice(0, SERIES - 1).map(([n]) => n);
  const other = SERIES, of = Uint8Array.from(clips, (c) => { const g = names.indexOf(label(c)); return g < 0 ? other : g; });
  const legend = names.map((name, g) => ({ name, series: g, count: counts.get(name) })).filter((l) => l.count);
  const rest = placed.length - legend.reduce((a, l) => a + l.count, 0);
  return { of, legend: rest ? [...legend, { name: 'Other', series: other, count: rest }] : legend };
});

// the convex hull of 2D points, counter-clockwise (Andrew's monotone chain)
export function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => list.reduce((h, q) => { while (h.length >= 2 && cross(h.at(-2), h.at(-1), q) <= 0) h.pop(); h.push(q); return h; }, []);
  const lower = half(p), upper = half(p.reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

// (the share of an action's points farthest from its middle left out of its region, so a few strays cannot stretch it;
// the directions its outline is found along)
const STRAYS = 0.1, DIRECTIONS = 64;
// directions around the map's plane, or over the sphere (Fibonacci's), as [x, y, z]
const directions = (flatMap) => Array.from({ length: DIRECTIONS }, (_, k) => {
  if (flatMap) { const t = (2 * Math.PI * k) / DIRECTIONS; return [Math.cos(t), 0, Math.sin(t)]; }
  const y = 1 - (2 * (k + 0.5)) / DIRECTIONS, r = Math.sqrt(1 - y * y), t = k * Math.PI * (3 - Math.sqrt(5));
  return [r * Math.cos(t), y, r * Math.sin(t)];
});
const dot = (p, d) => p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
// an action's points without their strays: the farthest along each direction (their hull on screen is the region's,
// whatever the view) and their centre
function outlineOf(at, flatMap) {
  const mid = [0, 1, 2].map((k) => at.map((p) => p[k]).sort((a, b) => a - b)[at.length >> 1]), far = (p) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]);
  const kept = at.length < 10 ? at : at.sort((p, q) => far(p) - far(q)).slice(0, Math.ceil(at.length * (1 - STRAYS)));
  const extremes = new Set(directions(flatMap).map((d) => kept.reduce((best, p) => (dot(p, d) > dot(best, d) ? p : best))));
  return { extremes: [...extremes], centre: [0, 1, 2].map((k) => kept.reduce((s, p) => s + p[k], 0) / kept.length) };
}
// the actions as regions: the outline of their clips' points, the active one marked
export const regions = computed(() => {
  const a = atlas.value, pts = shown.value; if (!a || !display.actions) return [];
  return Object.values(state.value.actions ?? {}).map((action) => {
    const members = new Set(action.clips.map((k) => a.index.get(k)).filter((c) => c !== undefined)), at = [];
    for (let i = 0; i < pts.clip.length; i++) if (members.has(pts.clip[i])) at.push([pts.at[3 * i], pts.at[3 * i + 1], pts.at[3 * i + 2]]);
    if (!at.length) return null;
    return { id: action.id, name: action.name, ...outlineOf(at, flat.value), count: members.size, active: ui.active.actions === action.id };
  }).filter(Boolean);
});

// the centre and radius of the points whose clip passes `keep`, or null
export function sphereOf({ at, clip }, keep = () => true) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < clip.length; i++) if (keep(clip[i])) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], at[3 * i + k]); hi[k] = Math.max(hi[k], at[3 * i + k]); }
  if (lo[0] > hi[0]) return null;
  return { centre: lo.map((v, k) => (v + hi[k]) / 2), radius: Math.max(Math.hypot(...lo.map((v, k) => hi[k] - v)) / 2, 0.05) };
}

// the cursor, a point of the map (its components' values), or null before it is placed
export const cursor = shallowRef(null);
