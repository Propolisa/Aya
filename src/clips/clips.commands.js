// The Clip commands: bake any Clip or strip to data and unbake it, and make a strip's Clip its own copy. Every other
// edit of a Clip is a data path (data.set), so undo covers all of it.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { parsePath, setAt } from '../core/paths.js';
import { GLOBAL, globalBlock, valuesOf } from '../core/global.js';
import { libraries, linked } from '../core/library.js';
import { defineRefs, ref } from '../core/refs.js';
import { GAME_SKELETON } from '../motion/bones.js';
import { Clip, ClipBody, Data, Strip, Track } from './clip.js';
import { bodyData } from './channels.js';
import { encodeData } from './spectral.js';
import { captureOf } from './captured.js';
import { keysBody } from './formats.js';
import { bakeClip, unbakeClip } from './program.js';
import { shippedClips, resolver, authored, valueAt, clipKeys, sourced, keptResolver, savedClips } from './library.js';
import { clipLength, problemsOf, sourceOf, stripEnd, withStripResized } from './graph.js';
import { isPose } from './poses.js';
import { retimeSpan } from './retime.js';
import { pinsBaked, pinsOf } from './pin.js';
import { shownRig } from './clip-ik.js';
// (s a pose added as a strip is held for)
const HOLD = 1;

defineTopic({ name: 'clips', describe: 'Clips: motion as data, tracks of strips playing other Clips, or both, to any depth',
  doc: 'A Clip key is <dataset>/<name>, kept in Global unless the project has its own. clip.bake bakes a Clip or a strip (clips["mine/wave"].tracks[0].strips[1]) to data and clip.unbake restores it; clip.make_local gives a strip its own copy of the Clip it follows. data.set edits a strip\'s start, span, speed, repeat, mode, weight, ease, kinds and mask.' });


// (a Clip is named by its key wherever it is kept: the project or Global)
// (each with its Clip, the project's or Global's, for the type's detail line)
defineRefs('clips', (data) => { const resolve = keptResolver(data); return [...new Set([...clipKeys(data), ...shippedClips])].map((id) => ({ id, name: id, block: resolve(id), origin: data.clips?.[id] ? 'project' : authored(data, id) ? 'global' : 'built-in' })); }, (id) => !!sourced(id));

// the strip a command acts on when it names none (the Clip editor's selected one)
// (what the Clip editor has chosen: its strip and Clip, and open(path) to show a Clip it made)
export const chosen = { strip: () => '', clip: () => '', open: () => {} };
// (the key of the Clip it shows, when that is a Clip and not a strip's own copy)
const shownKey = () => chosen.clip()?.match(/^clips\["(.+)"\]$/)?.[1];
// A new Clip's key: in mine/, by when it was made
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
export const newKey = () => `mine/clip-${stamp()}`;
const Path = z.string().optional().meta({ description: 'The data path of a Clip or of a strip, e.g. clips["mine/wave"].tracks[0].strips[1]; the selected strip when left out' });
// A Clip kept in Global is linked into the project the first time it is used, so the project reads it, edits within it
// write Global (core/doc.js) and a change to it reaches what plays it
export function useClip(ctx, key) {
  if (ctx.doc.stored.clips?.[key] || !globalBlock('clips', key)) return;
  ctx.doc.set(['clips', key], linked(Clip, key, { library: GLOBAL, id: key }));
}
// a value within a Clip set (a whole Clip in its library, when it is linked)
export function setIn(ctx, keys, value) {
  const [, id, ...rest] = keys; useClip(ctx, id);
  if (rest.length) return ctx.doc.set(keys, value);
  const { id: _, name, link: __, ...values } = value, link = ctx.doc.stored.clips?.[id]?.link;
  if (link) ctx.doc.setIn(link.library, ['clips', link.id], values); else ctx.doc.set(keys, { ...values, id, name: id });
}
// what a path names: a strip's Clip (`at` the strip's clip field) or a Clip
function target(ctx, given) {
  const path = given ?? chosen.strip(); if (!path) throw new CommandError('no Clip or strip given or selected');
  const keys = parsePath(path);
  if (keys[0] !== 'clips') throw new CommandError(`${path} is not in a Clip`);
  const value = valueAt(ctx.doc.data, keys); if (!value) throw new CommandError(`nothing at ${path}`);
  const strip = keys.at(-2) === 'strips', resolve = resolver(ctx.doc.data);
  const clip = strip ? (typeof value.clip === 'string' ? resolve(value.clip) : ClipBody.parse(value.clip)) : ClipBody.parse(value);
  if (!clip) throw new CommandError(`no clip ${value.clip}`);
  return { at: strip ? [...keys, 'clip'] : keys, clip, was: strip ? value.clip : clip, resolve, follows: strip && typeof value.clip === 'string' };
}
const keep = setIn;

defineCommand({
  name: 'clip.bake', label: 'Bake', effect: 'edit',
  describe: 'Bake a Clip or a strip\'s Clip to data at a frame rate: it plays as before and costs one sample a frame; clip.unbake restores it. Its pins are baked into its frames on the Character shown, then muted, or taken off with Clear Constraints (as Blender\'s Bake Action)',
  input: z.object({ path: Path, fps: z.number().positive().default(30), clear: z.boolean().default(false).meta({ title: 'Clear Constraints', description: 'Take off the pins once baked, rather than mute them' }) }),
  run: (ctx, { path, fps, clear }) => {
    const { at, clip, was, resolve } = target(ctx, path), pinning = pinsOf(clip).length > 0, skeleton = pinning && shownRig.skeleton();
    if (pinning && !skeleton) throw new CommandError('no Character shown to bake its pins on');
    keep(ctx, at, pinning ? pinsBaked(clip, resolve, fps, skeleton, { clear, was }) : bakeClip(clip, resolve, fps, was)); return path;
  },
});
defineCommand({
  name: 'clip.unbake', label: 'Unbake', effect: 'edit',
  describe: 'Restore a baked Clip or strip\'s Clip to what it was baked from; a captured Clip to its captured channels, every edit and Keep as Components since dropped',
  input: z.object({ path: Path }),
  run: (ctx, { path }) => {
    const { at, clip } = target(ctx, path);
    if (clip.raw) { const { baked, ...rest } = clip, capture = captureOf(clip.raw, (d) => Data.parse(d)); keep(ctx, at, { ...rest, data: { ...clip.data, ...capture.data }, made: capture.made }); return path; }
    if (!clip.baked) throw new CommandError(`${path} is not baked`);
    keep(ctx, at, unbakeClip(clip)); return path;
  },
});
defineCommand({
  name: 'clip.make_local', label: 'Make Local', effect: 'edit',
  describe: 'Give a strip its own copy of the Clip it follows by key, to edit without changing that Clip',
  input: z.object({ path: Path }),
  run: (ctx, { path }) => {
    const { at, clip, follows } = target(ctx, path);
    if (!follows) throw new CommandError(`${path ?? 'the strip'} is not a strip following a Clip by key`);
    setIn(ctx, at, clip); return path;
  },
});

// what a take's Clip keeps of it: all but its frames, so it is found and read again from its footage
export const recordOf = ({ frames, face, ...record }) => record;
// a Take's frames as body data, every bone as captured, the camera's confidence as each bone's coverage
export const takeData = (take) => bodyData(take.frames, GAME_SKELETON.names, take.fps);
// and back: body data's frames ({ root, q, w? }), as the players read a take
export function takeFrames({ parts, values, coverage }) {
  const n = parts.length, stride = 3 + 4 * (n - 1);
  return Array.from({ length: values.length / stride }, (_, f) => {
    const v = values.slice(f * stride, (f + 1) * stride), w = coverage?.slice(f * n + 1, (f + 1) * n);
    return { root: v.slice(0, 3), q: Array.from({ length: n - 1 }, (_, b) => v.slice(3 + 4 * b, 7 + 4 * b)), ...(w && { w }) };
  });
}
// a take's captured channels waiting for its Clip, by the take's id
export const takeStage = (take) => `take:${take}`;
export const Key = z.string().regex(/^[\w-]+\/[\w.-]+$/, 'A key is <dataset>/<name>').meta({ description: 'Its key, <dataset>/<name>' });
// a new Clip kept in Global (every project's), else (or `here`) in the project
export function made(ctx, key, clip, here = false) {
  if (clipKeys(ctx.doc.data).includes(key)) throw new CommandError(`clips["${key}"] exists`);
  if (sourced(key)) throw new CommandError(`${key.split('/')[0]} is a corpus set: name the dataset otherwise`);
  if (libraries.has(GLOBAL) && !here) { ctx.doc.setIn(GLOBAL, ['clips', key], clip); useClip(ctx, key); } else ctx.doc.set(['clips', key], { ...clip, id: key, name: key });
  return `clips["${key}"]`;
}
// data recorded in the app, waiting to be kept by clip.new (too much to pass as a command's input)
export const staged = new Map();
defineCommand({
  name: 'clip.new', label: 'New Clip', effect: 'edit',
  describe: "Make a Clip, kept in Global for every project: empty to compose strips in, keys over the Rest Pose to pose, a Take's frames as its data, data recorded in the app, another Clip's data (a corpus clip's too) to edit as a copy, or a Take's body over the recorded data's",
  input: z.object({ key: Key, take: ref('takes', 'A Take whose frames it holds').optional(), staged: z.string().optional().meta({ description: 'Data the app recorded, by the id it was staged under' }),
    from: z.string().optional().meta({ description: 'A Clip whose data it copies, by key: an authored one or any corpus clip (parkour/...), kept as components' }),
    keys: z.boolean().default(false).meta({ description: 'Start as keys over the Rest Pose, to pose and key (pose mode), and show it in the Clip editor' }),
    here: z.boolean().default(false).meta({ description: 'Keep it in the project, not Global' }) }),
  run: (ctx, { key, take, staged: id, from, keys, here }) => {
    const t = take && ctx.doc.data.takes?.[take]; if (take && !t) throw new CommandError(`no take ${take}`);
    if (id && !staged.has(id)) throw new CommandError(`nothing staged as ${id}`);
    const source = from && resolver(ctx.doc.data)(from);
    if (from && !Object.keys(source?.data ?? {}).length) throw new CommandError(sourced(from) ? `${from} is still being read: run clip.edit, which waits for it` : `no clip ${from} with data`);
    const copied = source && Object.fromEntries(Object.entries(source.data).map(([kind, d]) => [kind, encodeData(kind, d)]));
    // (a capture's channels kept as captured, beside the data it plays, compressed once: a take's as staged when it was
    // kept, else, for a take kept with its frames before, from them)
    const fromTake = t && (staged.get(takeStage(take)) ?? (t.frames?.length ? { body: takeData(t) } : {}));
    const raw = { ...(id && staged.get(id)), ...fromTake }, capture = Object.keys(raw).length ? captureOf(raw, (d) => Data.parse(d)) : null;
    const data = { ...(keys && { body: keysBody() }), ...copied, ...capture?.data };
    const path = made(ctx, key, ClipBody.parse({ data, ...(capture && { raw, made: capture.made }), ...(from && sourced(from) && { copyOf: from }), ...(t && { take: recordOf({ ...t, id: take }) }) }), here); staged.delete(id); if (take) staged.delete(takeStage(take));
    if (keys) chosen.open(path);
    return path;
  },
});
// the Clips whose strips play a Clip
const playersOf = (data, key) => { const resolve = resolver(data); return clipKeys(data).filter((k) => resolve(k)?.tracks?.some((t) => t.strips.some((s) => s.clip === key))); };
defineCommand({
  name: 'clip.delete', label: 'Delete Clip', effect: 'destructive',
  describe: "Delete a Clip, Global's or the project's, as Blender deletes a datablock, and the take it holds; refused while other Clips play it, unless asked",
  input: z.object({ key: Key, played: z.boolean().default(false).meta({ description: 'Delete it even where other Clips play it (their strips then play nothing)' }) }),
  confirm: (_, { key }) => (libraries.has(GLOBAL) && globalBlock('clips', key) ? `Delete ${key} from Global, for every project?` : ''),
  run: (ctx, { key, played }) => {
    const global = libraries.has(GLOBAL) && globalBlock('clips', key), clip = global || ctx.doc.data.clips?.[key];
    if (!clip) throw new CommandError(`no clip ${key}`);
    const players = playersOf(ctx.doc.data, key);
    if (players.length && !played) throw new CommandError(`${key} is played by ${players.join(', ')}`);
    if (global) ctx.doc.setIn(GLOBAL, ['clips', key], undefined); else ctx.doc.set(['clips'], Object.fromEntries(Object.entries(ctx.doc.data.clips).filter(([k]) => k !== key)));
    // (the take it holds, by its record or its name)
    const take = clip.take?.id ?? key.split('/')[1];
    if (ctx.doc.data.takes?.[take]) ctx.doc.set(['takes'], Object.fromEntries(Object.entries(ctx.doc.data.takes).filter(([k]) => k !== take)));
  },
});
defineCommand({
  name: 'clip.strip_add', label: 'Add Strip', effect: 'edit',
  describe: 'Add a strip playing a Clip (followed by its key) to a Clip: on a track, by default a new one on top, at a time, by default after what that track plays. With no Clip given or shown, a new Clip is made in mine/ and shown in the Clip editor',
  input: z.object({ path: Path, clip: z.string().meta({ description: 'The Clip it plays, by key: an authored one, or any corpus clip (100style/...)' }), track: z.number().int().min(0).optional(), start: z.number().optional(), length: z.number().positive().optional().meta({ description: 's it plays for, repeating; a pose is held 1 s when left out' }), speed: z.number().positive().optional().meta({ description: 'How fast it plays its Clip: 2 plays a Clip performed at half speed at its own' })}),
  run: (ctx, { path: given, clip: key, track, start, length, speed = 1 }) => {
    const path = given ?? (chosen.clip() || made(ctx, newKey(), ClipBody.parse({}))), fresh = !given && !chosen.clip();
    const { at, clip } = target(ctx, path), resolve = resolver(ctx.doc.data), source = resolve(key); if (!source) throw new CommandError(`no clip ${key}`);
    useClip(ctx, key);
    const tracks = clip.tracks.map((t) => ({ ...t, strips: [...t.strips] })), i = track ?? tracks.length; tracks[i] ??= Track.parse({ name: `Track ${i + 1}` });
    const after = Math.max(0, ...tracks[i].strips.map((s) => stripEnd(s, clipLength(sourceOf(s, resolve).clip, resolve))));
    const span = clipLength(source, resolve), hold = length ?? (isPose(source, resolve) ? HOLD : undefined);
    tracks[i].strips.push(Strip.parse({ clip: key, name: key.split('/').pop().replace(/\.\w+$/, ''), start: start ?? after, speed, ...(hold && span > 0 && { repeat: hold * speed / span }) }));
    const cycle = problemsOf({ ...clip, tracks }, resolve, [parsePath(path)[1]]).find((p) => p.includes('would play itself'));
    if (cycle) throw new CommandError(cycle);
    setIn(ctx, [...at, 'tracks'], tracks);
    if (fresh) chosen.open(path);
    return `${path}.tracks[${i}].strips[${tracks[i].strips.length - 1}]`;
  },
});
defineCommand({
  name: 'clip.strip_remove', label: 'Delete Strip', effect: 'edit', describe: 'Delete a strip from its track',
  input: z.object({ path: Path }),
  run: (ctx, { path }) => {
    const { at } = target(ctx, path), keys = at.slice(0, -2), j = at.at(-2);
    if (keys.at(-1) !== 'strips') throw new CommandError('not a strip');
    setIn(ctx, keys, valueAt(ctx.doc.data, keys).filter((_, k) => k !== j));
  },
});

defineCommand({
  name: 'clip.strip_resize', label: 'Resize Strip', effect: 'edit',
  describe: "Move one end of a strip in its track (s): trimmed or extended (past its Clip's end it repeats), or stretched about its other end (its speed). With ripple, every strip and marker of the Clip after its end moves with it",
  input: z.object({ path: Path, side: z.enum(['start', 'end']), to: z.number(), stretch: z.boolean().default(false), ripple: z.boolean().default(false) }),
  run: (ctx, { path = chosen.strip(), ...how }) => {
    const keys = parsePath(path ?? ''), owner = keys.slice(0, -4);
    if (keys.at(-2) !== 'strips') throw new CommandError(`${path} is not a strip`);
    const { tracks, markers } = withStripResized(ClipBody.parse(valueAt(ctx.doc.data, owner)), keys.at(-3), keys.at(-1), resolver(ctx.doc.data), how);
    setIn(ctx, [...owner, 'tracks'], tracks); setIn(ctx, [...owner, 'markers'], markers);
  },
});
defineCommand({
  name: 'clip.span_retime', label: 'Retime Span', effect: 'edit',
  describe: "Lay what a Clip holds over a span of its time over another span (s): its keys, markers and strips' starts, those after it moved along when it ripples. A Clip kept as samples or components has its Time Warp scaled over the span instead",
  input: z.object({ path: Path, from: z.tuple([z.number(), z.number()]), to: z.tuple([z.number(), z.number()]), ripple: z.boolean().default(false) }),
  run: (ctx, { path = chosen.clip(), from, to, ripple }) => {
    const keys = parsePath(path ?? ''), value = valueAt(ctx.doc.data, keys); if (!value) throw new CommandError(`no Clip at ${path}`);
    const out = retimeSpan(ClipBody.parse(value), from, to, { ripple });
    for (const part of ['data', 'markers', 'tracks', 'warp']) setIn(ctx, [...keys, part], out[part]);
  },
});
defineCommand({
  name: 'clip.revert', label: 'Revert Clip', effect: 'edit',
  describe: "Put a Clip back as last saved, its unsaved edits let go; one undoable edit, the rest of the project untouched",
  input: z.object({ clip: z.string().optional().meta({ description: "The Clip's key; the Clip editor's when left out" }) }),
  poll: () => { const key = shownKey(); return !!key && savedClips.unsaved(key) && !!savedClips.stored(key); },
  run: (ctx, { clip = shownKey() }) => {
    const saved = clip && savedClips.stored(clip); if (!saved) throw new CommandError(`${clip ?? 'no Clip'} has never been saved`);
    if (saved.global) ctx.doc.setIn(GLOBAL, ['clips', saved.global], valuesOf(saved.block)); else ctx.doc.set(['clips', clip], saved.block);
  },
});
