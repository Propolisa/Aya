// The project's and Global's own poses and motions as the Library lists them: each Clip with what it keys, by kind and
// bone, the body regions that names, and whether it is a pose (a Clip one frame long). One opened plays in a 3D Viewport
// that shows a Clip (clips/clip-view.js), over the Character's own motion, framed on the bones it keys (clip-focus.js).
import { computed, reactive, shallowRef, watch } from 'vue';
import { state } from '@/aya.js';
import { projectTimes } from '@/store/storage.js';
import { globalTimes } from '@/store/global.js';
import { authoredClip, clipKeys, programOf, keptResolver } from '@/clips/library.js';
import { isPose, valuesOf } from '@/clips/poses.js';
import { clipLength } from '@/clips/graph.js';
import { clipsOfLayer } from '@/motion/stack.js';

// the Library's own sets, beside the corpus's: [set, scope, pose]
// (each set: its scope and whether it holds poses; Your Takes holds the recorded and mocap Clips, wherever they are kept)
export const ASSET_SETS = { 'project-poses': ['project', true], 'project-motions': ['project', false], 'global-poses': ['global', true], 'global-motions': ['global', false], takes: ['takes', false] };
export const ASSET_LABEL = { 'project-poses': 'Project Poses', 'project-motions': 'Project Motions', 'global-poses': 'Global Poses', 'global-motions': 'Global Motions', takes: 'Your Takes' };
const TAKE = /^(recorded|mocap)\//;
export const isAssetSet = (set) => set in ASSET_SETS;

// (the body's regions by bone name, in the order a label lists them)
const REGIONS = [['Head', /^(Neck|Head)$/], ['Torso', /^(Hips|Chest\d?)$/], ['Right arm', /^Right(Collar|Shoulder|Elbow|Wrist)$/], ['Left arm', /^Left(Collar|Shoulder|Elbow|Wrist)$/],
  ['Right leg', /^Right(Hip|Knee|Ankle|Toe)$/], ['Left leg', /^Left(Hip|Knee|Ankle|Toe)$/]];
// the regions `bones` reach into, all of them as Full body
export function regionsOf(bones) {
  const hit = REGIONS.filter(([, test]) => bones.some((b) => test.test(b))).map(([name]) => name);
  return hit.length === REGIONS.length ? ['Full body'] : hit;
}

// (a Clip's own key and those of the Clips its layers play, each once, as a composite's parts are theirs)
function keysIn(key, resolve, seen = new Set()) {
  if (seen.has(key) || !resolve(key)) return [];
  seen.add(key);
  return [key, ...(resolve(key).layers ?? []).filter((l) => l.enabled !== false).flatMap(clipsOfLayer).flatMap((id) => keysIn(id, resolve, seen))];
}
// the values a Clip and its layers' Clips key at `t` s, by kind and part, the later over the earlier
export function valuesAt(key, resolve, t) {
  const values = {};
  for (const k of keysIn(key, resolve)) { try { for (const [kind, v] of Object.entries(valuesOf(resolve(k), resolve, t))) Object.assign((values[kind] ??= {}), v); } catch { /* a Clip that does not compile keys nothing */ } }
  return values;
}

// when each Clip was last written, by scope, as its store keeps it; read again a moment after the Clips change
const times = shallowRef({ project: {}, global: {} });
let timer = 0;
const timesIn = (read) => read('clips').catch(() => ({}));
export const readTimes = async () => { times.value = { project: await timesIn(projectTimes), global: await timesIn(globalTimes) }; };

// a Clip as an asset: { key, name, scope, pose, length, parts: { kind: [part] }, covers: [region or kind], tags, modified (ms) }
function assetOf(key, data, resolve, own) {
  const clip = resolve(key); if (!clip) return null;
  const parts = {};
  for (const k of keysIn(key, resolve)) {
    let program = null; try { program = programOf(k, resolve, data); } catch { continue; }
    for (const [kind, layout] of program?.layout.kinds ?? []) if (layout.parts.length) parts[kind] = [...new Set([...(parts[kind] ?? []), ...layout.parts])];
  }
  const covers = [...regionsOf(parts.body ?? []), ...(parts.hands ? ['Hands'] : []), ...(parts.face || parts.shapes ? ['Face'] : [])];
  const named = authoredClip(data, key)?.name;
  return { key, name: named && named !== key ? named : key.split('/').pop(), scope: own.has(key) ? 'project' : 'global', pose: isPose(clip, resolve), length: clipLength(clip, resolve), parts, covers, tags: clip.tags ?? [],
    modified: times.value[own.has(key) ? 'project' : 'global'][key] ?? 0 };
}
const ownKeys = (data) => new Set(Object.keys(data.clips ?? {}));
export const assets = computed(() => {
  const data = state.value, resolve = keptResolver(data), own = ownKeys(data);
  return clipKeys(data).map((key) => assetOf(key, data, resolve, own)).filter(Boolean);
});
// (from when the Library first loads)
let watching = false;
export function watchTimes() {
  if (watching) return;
  watching = true;
  watch(() => [state.value.clips, clipKeys(state.value).length], () => { clearTimeout(timer); timer = setTimeout(readTimes, 1000); }, { immediate: true });
}
// one Clip as an asset, the others left unread
export const assetAt = (key) => { const data = state.value; return key ? assetOf(key, data, keptResolver(data), ownKeys(data)) : null; };
export const assetsIn = (set) => { const [scope, pose] = ASSET_SETS[set]; return assets.value.filter(scope === 'takes' ? (a) => TAKE.test(a.key) : (a) => a.scope === scope && a.pose === pose); };

// the asset playing in a Clip viewport, by key ('' none)
export const libraryPreview = reactive({ key: '' });

// the bones a camera frames for an asset: those it keys, the wrists for hands alone, the head for a face
export function focusOf(asset) {
  const bones = [...(asset.parts.body ?? [])];
  if (asset.parts.hands) bones.push(...new Set(asset.parts.hands.map((p) => `${p.startsWith('Left') ? 'Left' : 'Right'}Wrist`)));
  if (asset.parts.face || asset.parts.shapes) bones.push('Head', 'Neck');
  return [...new Set(bones)];
}
