// Clips by key, the project's first, else Global's, each parsed once; and each compiled once while it stays the same
import { GLOBAL, globalBlock, globalCollection, unreadGlobal, wholeGlobal } from '../core/global.js';
import { getAt, parsePath } from '../core/paths.js';
import { ClipBody } from './clip.js';
import { compileClip } from './program.js';
import { withEdits } from './formats.js';
import { shallowRef } from 'vue';
import BUILT_IN from './built-in.json' with { type: 'json' };
import { quality, qualityVersion } from './captured.js';

const parsed = new WeakMap(), compiled = new WeakMap();
const parse = (raw) => raw && (parsed.get(raw) ?? parsed.set(raw, repaired(raw)).get(raw));
// a Clip as its schema reads it, repaired where it cannot: each channel kind, track or baked original it refuses left out
function repaired(raw) {
  const read = ClipBody.safeParse(raw); if (read.success) return read.data;
  const bad = new Set(read.error.issues.map((i) => i.path.slice(0, 2).join('.')));
  console.warn(`a Clip read without what its schema refuses (${[...bad].join(', ')})`);
  const data = Object.fromEntries(Object.entries(raw.data ?? {}).filter(([kind]) => !bad.has(`data.${kind}`)));
  const tracks = (raw.tracks ?? []).filter((_, i) => !bad.has(`tracks.${i}`));
  return ClipBody.safeParse({ ...raw, data, tracks, baked: bad.has('baked') ? undefined : raw.baked }).data ?? ClipBody.parse({});
}
// a value within a Clip by its data path's keys (clips, id, ...): in the project's Clip, else in Global's
export const valueAt = (data, [, id, ...rest]) => getAt(authoredClip(data, id), rest);
// Clips from elsewhere (the corpus), by key: get(key) gives a Clip, or an empty one while it loads; `version` grows as
// each arrives, so what reads them reads them again
export const clipSources = [], sourceVersion = shallowRef(0);
// (the Clips Aya ships, keyed aya/<name>: what its people stand in; scripts/standing-clips.mjs makes them)
export const shippedClips = Object.keys(BUILT_IN);
clipSources.push({ owns: (key) => key in BUILT_IN, get: (key) => parse(BUILT_IN[key]) });
/** @param {{ owns: (key: string) => boolean, get: (key: string) => object }} s */
export const defineClipSource = (s) => clipSources.push(s);
export const sourced = (key) => clipSources.find((s) => s.owns(key));
// the Clips as last saved (store/saving.ui.js fills it): stored(key) gives where a Clip is kept and its saved datablock,
// { global, block } or { block } (the project's own, a link with its override), undefined for one never saved; block(key)
// gives it as it plays; unsaved(key) tells whether it has edits since
export const savedClips = { stored: () => undefined, block: () => undefined, unsaved: () => false };
// Clips as saved, for live views that play them so (saving's Play Unsaved Edits off); one never saved plays as it is,
// and `editing` always with its edits
export const savedResolver = (data, editing) => { const live = resolver(data); return (key) => (key === editing ? live(key) : parse(savedClips.block(key)) ?? live(key)); };
// an authored Clip by its key, the project's or Global's (these come before any source's); one of Global's without its
// frames read whole, playing as it is until they come
export function authoredClip(data, key) {
  const own = data.clips?.[key], id = !own ? key : own.link?.library === GLOBAL ? own.link.id : null;
  if (id && unreadGlobal('clips', id)) wholeGlobal('clips', id);
  return own ?? globalBlock('clips', id);
}
export const authored = (data, key) => !!authoredClip(data, key);
// A gesture's edits shown before they are kept, { path, kind, edits }: whatever reads that Clip reads it so (its runtime,
// ghosts and curves), until the gesture ends
export const draft = shallowRef(null);
const drafts = new WeakMap();
function withDraft(path, clip) {
  const d = draft.value; if (!clip || d?.path !== path || !clip.data?.[d.kind]) return clip;
  let kept = drafts.get(clip); if (kept?.d !== d) drafts.set(clip, (kept = { d, clip: { ...clip, data: { ...clip.data, [d.kind]: withEdits(clip.data[d.kind], d.edits) } } }));
  return kept.clip;
}
export const resolver = (data) => (key) => withDraft(`clips["${key}"]`, parse(authoredClip(data, key))) ?? (sourceVersion.value, sourced(key)?.get(key));
// the Clips as kept, a gesture's draft not shown: what lists and thumbnails read, so a drag redraws none of them
export const keptResolver = (data) => (key) => parse(authoredClip(data, key)) ?? (sourceVersion.value, sourced(key)?.get(key));
// the Clip at a data path: a Clip, or a strip's own copy of one; a draft shown in it unless `bare`
export const clipAt = (data, path, bare = false) => {
  const v = valueAt(data, parsePath(path)); if (!v || typeof v !== 'object') return v ? resolver(data)(v) : null;
  return bare ? parse(v) : withDraft(path, parse(v));
};
// every Clip's key, the project's and Global's
export const clipKeys = (data) => [...new Set([...Object.keys(data.clips ?? {}), ...Object.keys(globalCollection('clips'))])].sort();
// A Clip's program by its key, or by the data path of one (a strip's own copy): compiled once while it and every Clip it
// followed by key resolve as they did (a change to one recompiles only the programs that follow it)
export function programOf(key, resolve, data) {
  const clip = key.startsWith('clips[') ? clipAt(data, key) : resolve(key); if (!clip) return null;
  // (and compiled again as the motion quality changes or a quality's cache is made)
  const played = `${quality.value}:${qualityVersion.value}`, was = compiled.get(clip);
  if (was && was.played === played && was.deps.every(([k, c]) => resolve(k) === c)) return was.program;
  const deps = [], program = compileClip(clip, (k) => { const c = resolve(k); deps.push([k, c]); return c; });
  compiled.set(clip, { program, deps, played });
  return program;
}
