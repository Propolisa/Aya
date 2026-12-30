// Editing a Clip's data in any format (formats.js): its curves reshaped (a keys body's F-curves, or the Bezier edits of
// components and samples), its data kept as another format, and its edits folded in, each as one undoable change
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { parsePath } from '../core/paths.js';
import { run, state } from '@/aya.js';
import { chosen, setIn } from './clips.commands.js';
import { keepIk } from './clip-ik.js';
import { valueAt, clipKeys, sourced, resolver, authored } from './library.js';
import { corpusClip } from './corpus.js';
import { encodeData } from './spectral.js';
import { BAKES, bake, editsOf, folded, formatOf, frameCount, keyedWithin, played, withEdits } from './formats.js';
import { Tolerance, compared } from './reduce.js';
import { keyTolerance } from './tool-settings.js';
import { ClipBody, Data } from './clip.js';
import { clipEditor } from './editor.js';
import { REST } from './preview.js';
import { curvesHere } from './paths.js';
import { pointer } from '@/ui/input/events.js';
import { toast } from '@/ui/toast.js';
import { keyedAhead } from './keying.js';
import { atQuality } from './captured.js';

const ClipPath = z.string().optional().meta({ description: "The Clip's data path; the Clip editor's Clip when left out" });
defineCommand({
  name: 'clip.compress', label: 'Keep as Components', effect: 'edit',
  describe: "Keep a Clip's recorded data as its principal components over time, each a cosine series, so it can be edited as curves. A captured Clip is kept so at the quality given whatever the Motion Quality preference, its capture kept beside it: Unbake makes it again from that",
  input: z.object({ path: ClipPath, quality: z.enum(['draft', 'default']).default('default').meta({ description: "A captured Clip's quality: Draft, the fewest components; Default, indistinguishable from the capture" }) }),
  run: (ctx, { path, quality }) => {
    const clipAt = parsePath(path ?? chosen.clip()), at = [...clipAt, 'data'], data = at[0] === 'clips' ? valueAt(ctx.doc.data, at) : null;
    if (!data) throw new CommandError('no Clip given or shown');
    const raw = valueAt(ctx.doc.data, [...clipAt, 'raw']) ?? {};
    const kept = Object.fromEntries(Object.entries(data).map(([kind, d]) => [kind, raw[kind] ? atQuality(kind, raw[kind], quality) : encodeData(kind, d)]));
    setIn(ctx, at, kept);
    if (Object.keys(raw).length) setIn(ctx, [...clipAt, 'made'], undefined);
    return Object.keys(kept).filter((k) => kept[k].spectral);
  },
});

// A clip as one that can be edited, by key: an authored Clip itself; a read-only one (a dataset's) as its copy kept in
// Global as mine/<its name> (numbered when taken), its data as components, made the first time and taken after
export async function editable(clip) {
  if (authored(state.value, clip) || !sourced(clip)) return clip;
  if (!(await corpusClip(clip))) throw new CommandError(`no clip ${clip}`);
  const name = `mine/${clip.split('/').pop().replace(/\.\w+$/, '')}`, taken = new Set(clipKeys(state.value)), resolve = resolver(state.value);
  let key = name;
  for (let k = 2; taken.has(key); k++) { if (resolve(key)?.copyOf === clip) return key; key = `${name}-${k}`; }
  await run('clip.new', { key, from: clip });
  return key;
}
// A clip opened to edit (a read-only one as its copy) in the Clips workspace, its curves in the Graph Editor
defineCommand({
  name: 'clip.edit', label: 'Edit Clip', effect: 'view',
  describe: "Open a Clip to edit in the Clips workspace with its curves in the Graph Editor, played alone over the rest pose; a read-only clip (parkour/..., cmu/...) as its editable copy, kept in Global as mine/<name> (made once, taken again after)",
  input: z.object({ clip: z.string().meta({ description: 'The clip, by key' }) }),
  run: async (_, { clip }) => {
    const path = `clips["${await editable(clip)}"]`;
    await run('screen.workspace_set', { workspace: 'clips' });
    chosen.open(path);
    // (played alone, as its data has it)
    clipEditor.base = REST;
    await run('graph.mode_set', { mode: 'clip', kind: 'body' });
    return path;
  },
});

const Key = z.object({ t: z.number(), v: z.number(), l: z.tuple([z.number(), z.number()]), r: z.tuple([z.number(), z.number()]) });
const Keys = z.array(Key).meta({ description: 'Each key: its time t (s), value v, and its handles l and r as [s, value] from it' });
const Edit = z.object({ component: z.number().int().min(0), from: Keys.meta({ description: 'The keys as fitted to the curve' }), keys: Keys.meta({ description: 'The keys as moved' }) });
const byTime = (keys) => [...keys].sort((a, b) => a.t - b.t);
const kept = ({ component, from, keys }) => ({ component, from: byTime(from), keys: byTime(keys) });
// a kind of a Clip's data, by path (the Clip editor's Clip when none)
function dataAt(ctx, path, kind) {
  const at = [...parsePath(path ?? chosen.clip()), 'data', kind], data = at[0] === 'clips' ? valueAt(ctx.doc.data, at) : null;
  if (!data || !formatOf(data)) throw new CommandError(`that Clip has no ${kind} data`);
  return { at, data };
}
defineCommand({
  name: 'clip.curves_set', label: 'Set Curves', effect: 'edit',
  describe: "Set the edits of a kind of a Clip's data at once, in its format's own form: a keys body's F-curves, or the Bezier edits of components (by component) and samples (by channel). A path dragged in the 3D Viewport moves several",
  input: z.object({ path: ClipPath, kind: z.string(), edits: z.array(z.record(z.string(), z.unknown())).meta({ description: "The edits as its format keeps them (formats.js editsOf)" }) }),
  run: (ctx, { path, kind, edits }) => {
    const { at, data } = dataAt(ctx, path, kind), tidy = edits.filter((e) => e.keys?.length).map((e) => ({ ...e, ...(e.from && { from: byTime(e.from) }), keys: byTime(e.keys) }));
    const format = formatOf(data), kept = Data.parse(withEdits(data, tidy));
    setIn(ctx, [...at, ...format.editsAt], editsOf(kept));
    if (kept.parts && kept.parts.length !== data.parts?.length) setIn(ctx, [...at, 'parts'], kept.parts);
    keepIk(ctx, at.slice(0, -2));
  },
});
// a Clip's data changed kind by kind, as one change kept so clip.unbake restores what it was (unless not kept)
export function rebaked(ctx, path, kinds, change, keep = true) {
  const at = parsePath(path ?? chosen.clip()), value = at[0] === 'clips' && valueAt(ctx.doc.data, at); if (!value) throw new CommandError('no Clip given or shown');
  const clip = ClipBody.parse(value), data = Object.fromEntries(Object.entries(clip.data).map(([kind, d]) => [kind, (!kinds.length || kinds.includes(kind)) && formatOf(d) ? change(d, kind) : d]));
  // (a capture's channels stay out of the snapshot: they are kept once, and Unbake goes back to them)
  const { baked, ...rest } = clip, { raw, made, ...before } = clip;
  setIn(ctx, at, { ...rest, data, ...(keep ? { baked: before } : baked && { baked }) });
  return Object.fromEntries(Object.entries(data).map(([kind, d]) => [kind, formatOf(d)?.id]));
}
// A kind of a Clip's data as keys to edit it: kept otherwise, it is keyed on the spot at the shared Tolerance in the
// edit's own undoable step, Unbake restoring it; a toast says so the first time for a Clip
// (keptReadout: what the last edit's keying cost, for its redo panel; empty when it keyed nothing)
const toldKept = new Set();
let keyedNote = '';
export const keptReadout = () => keyedNote;
export function keysToEdit(ctx, path = chosen.clip(), kind = 'body') {
  const at = [...parsePath(path || ''), 'data', kind], data = at[0] === 'clips' && valueAt(ctx.doc.data, at);
  if (!data || !formatOf(data)) throw new CommandError(`no Clip given or shown with ${kind} data`);
  keyedNote = '';
  if (formatOf(data).id === 'keys') return { at, body: data };
  const tolerance = keyTolerance(), clip = valueAt(ctx.doc.data, at.slice(0, -2));
  const { keyed, worst } = keyedAhead(data, kind, tolerance) ?? keyedWithin(data, kind, tolerance);
  rebaked(ctx, path, [kind], () => keyed);
  keyedNote = `Kept as keys: ${keyingReadout(kind, data, keyed, { fps: data.fps, tolerance, worst, detail: false })}`;
  if (!toldKept.has(path)) { toldKept.add(path); toast(`Kept ${clip.name ?? at[1]} as keys to edit it (${keyCount(keyed)} keys within ${tolerance.cm} cm). Ctrl Z undoes`); }
  return { at, body: keyed };
}
const Kinds = z.array(z.string()).default([]).meta({ description: 'The channel kinds it changes; every kind when none' });
// (the frequency above which motion is counted as fine detail a smoothing would take, Hz)
const DETAIL_HZ = 6;
const keyCount = (d) => d.fcurves.reduce((a, c) => a + c.keys.length, 0), poseCount = (d) => new Set(d.fcurves.flatMap((c) => c.keys.map((k) => k.t))).size;
// what keying cost and kept: keys and poses before and after, the worst a joint strays, and the poses fine detail holds
function keyingReadout(kind, from, to, { fps, tolerance, smooth, detail = true, worst = compared(kind, played(kind, from), played(kind, to)) }) {
  const before = formatOf(from).id === 'keys' ? `${keyCount(from)} keys` : `${frameCount(kind, from)} frames`;
  const out = [`${kind[0].toUpperCase()}${kind.slice(1)}: ${before} to ${keyCount(to)} keys at ${poseCount(to)} times`];
  if (worst) out.push(`worst ${worst.cm.toFixed(2)} cm (${worst.joint}) and ${worst.deg.toFixed(2)} deg, planted feet within ${worst.planted.toFixed(2)} cm`);
  if (worst && !smooth && detail) {
    const calm = bake(from, 'keys', { fps, tolerance, smooth: DETAIL_HZ }, kind), detail = compared(kind, played(kind, from), played(kind, calm)), more = poseCount(to) - poseCount(calm);
    if (more > 0) out.push(`${more} times hold motion above ${DETAIL_HZ} Hz, up to ${detail.cm.toFixed(1)} cm at the ${detail.joint}: Smooth First at ${DETAIL_HZ} Hz drops them`);
  }
  return `${out.join('; ')}.`;
}
let readout = '';
defineCommand({
  name: 'clip.convert', label: 'Convert', effect: 'edit',
  describe: "Keep a Clip's data as another format: samples (a value per part a frame, at a rate), components (principal components, compact) or keys (as few Bezier keys as keep every joint within the tolerance, in cm and degrees; a Clip kept as keys only loses keys). It plays as before; kept, clip.unbake restores it",
  input: z.object({ path: ClipPath, to: z.enum(BAKES), fps: z.number().positive().optional().meta({ description: 'Its frame rate; its own when left out' }), kinds: Kinds,
    tolerance: Tolerance.prefault({}),
    smoothFirst: z.number().min(0).default(0).meta({ description: 'Smooth First: low pass the motion at this many Hz before keying (Butterworth); 0 keeps every detail' }),
    keep: z.boolean().default(true).meta({ description: 'Keep what it was, for Unbake' }) }),
  run: (ctx, { path, to, fps, kinds, tolerance, smoothFirst: smooth, keep }) => {
    const lines = [], out = rebaked(ctx, path, kinds, (d, kind) => {
      const made = bake(d, to, { fps: fps ?? d.fps, tolerance, smooth }, kind);
      if (to === 'keys') lines.push(keyingReadout(kind, d, made, { fps: fps ?? d.fps, tolerance, smooth }));
      return made;
    }, keep);
    readout = lines.join(' ');
    return out;
  },
  // (from the interface it keys to the tool settings' Tolerance, as a Temporal edit's release does)
  invoke: (_, input) => run('clip.convert', { ...input, ...(input.to === 'keys' && !input.tolerance && { tolerance: keyTolerance() }) }).catch(() => {}),
  readout: () => readout,
});
defineCommand({
  name: 'clip.fold_edits', label: 'Fold Edits', effect: 'edit',
  describe: "Fold a Clip's edits into what they reshape (components' cosine terms, samples' values), so it plays as edited with no edits left; clip.unbake restores them",
  input: z.object({ path: ClipPath, kinds: Kinds }),
  run: (ctx, { path, kinds }) => rebaked(ctx, path, kinds, (d, kind) => folded(d, kind)),
});
defineCommand({
  name: 'clip.curve_set', label: 'Set Curve', effect: 'edit',
  describe: "Reshape one principal component of a Clip's data: its Bezier keys as fitted and as moved, the difference added over its curve as captured; no keys clears its edit",
  input: Edit.extend({ path: ClipPath, kind: z.string().meta({ description: 'Its channel kind: body, face or shapes' }), from: Keys.default([]) }),
  run: (ctx, { path, kind, component, from, keys }) => {
    const at = [...parsePath(path ?? chosen.clip()), 'data', kind, 'spectral'], spectral = valueAt(ctx.doc.data, at);
    if (at[0] !== 'clips') throw new CommandError('no Clip given or shown');
    if (!spectral) throw new CommandError(`${kind} of that Clip is not kept as components`);
    if (component >= spectral.curves.length) throw new CommandError(`it has ${spectral.curves.length} components`);
    const edits = (spectral.edits ?? []).filter((e) => e.component !== component);
    setIn(ctx, [...at, 'edits'], keys.length ? [...edits, kept({ component, from, keys })] : edits);
  },
});

// G, S and R in the 3D Viewport on a Motion Curve's point chosen; with none chosen the keys are left to the game
defineCommand({
  name: 'clip.curve_transform', label: 'Transform Curve Point', effect: 'view',
  describe: "Move, scale or rotate a Motion Curve about the control point chosen, as Blender's G, S and R: the pointer drives it, a click keeps it, Esc cancels",
  input: z.object({ mode: z.enum(['grab', 'scale', 'rotate']) }),
  poll: () => !!curvesHere()?.controls.some((x) => x.id === curvesHere().pick.chosen),
  run: (_, { mode }) => { curvesHere()?.transform?.(mode); },
});

// a drag on the Character's body, paused with Motion Curves shown and no point chosen; elsewhere the drag is left to others
defineCommand({
  name: 'clip.curve_tweak', label: 'Tweak Body', effect: 'view',
  describe: "Drag the point on the Character's skin under the pointer at the frame shown: its Clip moves there, the brush reaching out from it in space and time (Space Size and Time Size); a release keeps it, Esc cancels",
  input: z.object({}), poll: () => !!curvesHere()?.tweak,
  run: () => {},
  invoke: (_, __, event) => curvesHere().tweak(event?.x ?? pointer.x, event?.y ?? pointer.y),
});
