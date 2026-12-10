// Recordings: a span of the Timeline's history kept as a project datablock, to replay, scrub, review and reproduce. It
// holds the frames to draw (packed as the history packs them), the inputs the runtime took, where and in what state
// the span started, the series of every check that was on and what the runtime read out, and as branches the play
// that went on from its frames another way. One kept before branches is the tree that never forks. Numbers are kept as
// base64 of Float32 or Float64 arrays.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { Lock } from '../store/locks.js';
import { createTree } from './tree.js';
import { layoutOf } from './frame.js';

const CHUNK = 0x8000;
export function toBase64(typed) {
  const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength); let text = '';
  for (let i = 0; i < bytes.length; i += CHUNK) text += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(text);
}
export function fromBase64(text, Type = Float32Array) {
  const raw = atob(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Type(bytes.buffer);
}

const Numbers = z.string().meta({ description: 'base64 of a little-endian Float32Array' });
const Series = z.object({
  label: z.string(), unit: z.string().default(''), limit: z.number().nullable().default(null),
  settings: z.record(z.string(), z.unknown()).default({}), values: Numbers,
});
const Layout = z.object({ kind: z.string(), joints: z.number().int(), tips: z.number().int().default(0), plausible: z.boolean().default(false),
  scale: z.boolean().default(false).meta({ description: "Whether each frame keeps the share of the Time's scale its motion asked" }) });
// (lazy: bulk read only when it is needed, core/lazy.js)
const LAZY = { lazy: true };
const Frames = z.object({ count: z.number().int(), times: Numbers.meta(LAZY), poses: Numbers.meta(LAZY) });
const Inputs = z.array(z.tuple([z.number(), z.unknown()])).default([]);
const Readouts = z.array(z.tuple([z.number().int(), z.unknown()])).default([]).meta({ description: "What the runtime read out (the Node Editor's readouts) a few times a second: [frame, readout]" });
const Notes = z.array(z.unknown()).default([]);
export const Recording = defineType({
  name: 'Recording', collection: 'recordings', history: false, sent: true,
  describe: 'A span of play kept from the Timeline: its frames to replay and scrub, the inputs, its start, and the series of the checks that were on',
  doc: 'timeline.save_recording makes one from the Timeline\'s range; timeline.submit_review makes one and starts a review thread on it (the review\'s key is recordings/<id>). recording.open shows one in the Timeline and the 3D Viewport; recording.simulate plays its inputs again through the runtime.',
  schema: z.object({
    note: z.string().default('').meta({ description: 'What it shows, in the words of whoever kept it' }),
    at: z.string().default('').meta({ description: 'When it was kept' }),
    runtime: z.string().default('rig').meta({ description: 'What played it: rig, or character:<id>' }),
    level: z.string().default('').meta({ description: 'The level it was kept in: park, studio, town, or gym:<id>' }),
    layout: Layout.meta({ description: 'How each frame is packed (timeline/frame.js)' }),
    names: z.array(z.string()).default([]).meta({ description: 'The skeleton\'s joint names, in the frames\' order' }),
    parents: z.array(z.number().int()).default([]).meta({ description: 'Each joint\'s parent, -1 for the root' }),
    from: z.number().default(0).meta({ description: 'Where it started on the Timeline it was kept from, s' }),
    duration: z.number().default(0).meta({ description: 'Its length, s' }),
    start: z.object({ position: z.array(z.number()).length(3), heading: z.number(), state: z.unknown().optional().meta(LAZY) })
      .meta({ description: 'Where the runtime stood before its first frame, and its state there when the runtime can save one' }),
    inputs: Inputs.meta({ description: 'Each frame\'s step (s) and the intent the runtime took', ...LAZY }),
    notes: Notes.meta({ description: 'What played each frame (a gait row, a move), null where it is as before' }),
    frames: Frames,
    checks: z.array(z.object({ id: z.string(), settings: z.record(z.string(), z.unknown()).default({}) })).default([]),
    series: z.record(z.string(), Series).default({}),
    readouts: Readouts.meta({ ...Readouts.meta(), ...LAZY }),
    settings: z.object({ version: z.string(), data: z.record(z.string(), z.unknown()) }).optional()
      .meta({ description: 'The settings it played under, as the Timeline knew them: their version (timeline/versions.js) and the datablocks', ...LAZY }),
    lock: Lock.optional(),
    branches: z.array(z.object({
      parent: z.number().int().meta({ description: "The branch it forks off: -1 for the Recording's own frames, else its index here" }),
      fork: z.number().int().meta({ description: 'The frame of its parent it plays on from' }),
      label: z.string().default('').meta({ description: 'What it shows, as the Timeline names it (a fix replayed from the same start: "after <commit>")' }),
      inputs: Inputs, notes: Notes, frames: Frames, series: z.record(z.string(), Numbers).default({}), readouts: Readouts,
    })).default([]).meta({ description: "Play that went on from one of its frames another way (the Timeline's branches forking inside the span), parents first", ...LAZY }),
    players: z.array(z.object({
      player: z.number().int(), runtime: z.string(), layout: Layout,
      names: z.array(z.string()), parents: z.array(z.number().int()), from: z.number(), start: z.object({ position: z.array(z.number()).length(3), heading: z.number() }),
      inputs: Inputs, frames: Frames,
    })).default([]).meta({ description: "The other players' Characters over the same span, each its track packed as the frames are (from: s on the Timeline it starts at)" }),
  }),
});

// the notes as kept: each null where it is the same as the frame before, so a long gait row is one entry
const thinned = (notes) => notes.map((n, i) => (i && n === notes[i - 1] ? null : n));
const thickened = (notes) => { let last = null; return notes.map((n) => (last = n ?? last)); };

// a span's frames as a Recording keeps them
const tracked = (span) => ({ inputs: span.inputs.map((input, j) => [span.steps[j], input]), notes: thinned(span.notes), readouts: span.readouts,
  frames: { count: span.times.length, times: toBase64(span.times), poses: toBase64(span.poses) } });

// a Recording's fields from frames s0 to s1 of a history's chain; checks: [{ id, settings, label, unit, limit }]
export function recordingFrom(history, s0, s1, { layout, names, parents, runtime, level = '', start, checks, note = '' }) {
  const span = history.slice(s0, s1, checks.map((c) => c.id));
  return {
    note, at: new Date().toISOString(), runtime, level, layout: { kind: layout.kind, joints: layout.joints, tips: layout.tips, plausible: layout.plausible, scale: layout.scale }, names: [...names], parents: [...parents],
    from: history.time(s0) - history.step(s0), duration: span.times.at(-1) ?? 0, start, ...tracked(span),
    checks: checks.map(({ id, settings }) => ({ id, settings: settings ?? {} })),
    series: Object.fromEntries(checks.map((c) => [c.id, { label: c.label, unit: c.unit ?? '', limit: c.limit ?? null, settings: c.settings ?? {}, values: toBase64(span.series[c.id]) }])),
  };
}

// the branches of a tree forking off frames s0 to s1 of a chain (not at its last), as a Recording's branches
export function branchesFrom(tree, chain, s0, s1, ids) {
  const t0 = chain.time(s0) - chain.step(s0), kept = new Map(), out = [];
  for (const { id, parent, fork } of tree.forksOff(chain, s0, s1 - 1)) {
    const h = tree.path(id), own = h.segments().at(-1), from = kept.get(parent);
    if (own?.id !== id || (!from && chain.owner(fork).id !== parent)) continue;
    const span = h.slice(own.s0, own.s1, ids, t0);
    out.push({ parent: from?.index ?? -1, fork: fork - (from?.first ?? s0), ...tracked(span), series: Object.fromEntries(ids.map((c) => [c, toBase64(span.series[c])])) });
    kept.set(id, { index: out.length - 1, first: own.s0 });
  }
  return out;
}

// a track's frames played into a tree's branch played into, with its series values and readouts
function grow(tree, track, stride, series) {
  const { count } = track.frames, times = fromBase64(track.frames.times, Float64Array), poses = fromBase64(track.frames.poses), notes = thickened(track.notes), h = tree.path(tree.tip), from = h.end;
  for (let j = 0; j < count; j++) {
    const [dt, input] = track.inputs[j] ?? [times[j] - (times[j - 1] ?? 0), null];
    tree.push({ dt, input, note: notes[j] ?? null, pose: poses.subarray(j * stride, (j + 1) * stride) });
  }
  for (const [id, values] of Object.entries(series)) fromBase64(values).forEach((v, j) => h.setValue(id, from + j, v));
  for (const [j, r] of track.readouts ?? []) h.setReadout(from + j, r);
  return from;
}

// a Recording as a tree of its own, to show, scrub and play in the Timeline: times from 0, its series as they were;
// history: its own frames' chain; labels: the branches' names by id
export function historyFrom(recording) {
  const layout = layoutOf(recording.layout), tree = createTree({ stride: layout.stride, seconds: Infinity, budget: Infinity });
  const tracks = [{ id: tree.tip, first: grow(tree, recording, layout.stride, Object.fromEntries(Object.entries(recording.series).map(([id, s]) => [id, s.values]))) }];
  const labels = new Map([[tracks[0].id, 'Recorded']]);
  for (const b of recording.branches ?? []) {
    const parent = tracks[b.parent + 1], id = tree.fork(tree.path(parent.id), parent.first + b.fork);
    tracks.push({ id, first: grow(tree, b, layout.stride, b.series) });
    if (b.label) labels.set(id, b.label);
  }
  tree.show(tracks[0].id);
  return { tree, history: tree.path(tracks[0].id), layout, labels };
}
