// Clips, as Blender's actions and NLA strips in one: a Clip holds recorded data per channel kind, tracks of strips, or
// both, and a strip plays another Clip (named by key, or held inline as its own copy) in its place in time. A take, a
// composed action and a whole film are all Clips, so a strip's Clip may itself hold strips to any depth. Clips live in
// Global by default, keyed <dataset>/<name> as corpus clips are <set>/<file>.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { CURVES, Layer } from '../motion/stack.js';
import { Interface } from '../motion/interface.js';
import { KindMasks } from './channels.js';
import { Spectral } from './spectral.js';
import { FCurve, differenceEdit } from './fcurve.js';
import { Influence } from './influence.js';
import { Marker } from './markers.js';
import { WarpCurve } from './time-warp.js';

export const Data = z.object({
  fps: z.number().positive().default(30),
  parts: z.array(z.string()).meta({ description: 'Its parts, by name (body: root, then bones)' }),
  values: z.array(z.number()).default([]).meta({ description: "Each frame's parts' values, in order (none when kept as `spectral` or `fcurves`)" }),
  spectral: Spectral.optional(),
  fcurves: z.array(FCurve).optional().meta({ description: 'Kept as keys: each value of a part as a Blender F-curve; a part with none plays nothing' }),
  frames: z.number().int().positive().optional().meta({ description: 'Kept as keys: the frames it spans at least' }),
  edits: z.array(differenceEdit({ channel: z.string().meta({ description: "Its channel: a part's value, as part[index]" }) })).optional()
    .meta({ description: "Kept as frames: channels' curves reshaped, each by its Bezier moved from its fit, each resettable" }),
  coverage: z.array(z.number().min(0).max(1)).optional().meta({ description: "Each frame's share of each part it decides (a capture's confidence, a bake's weight); 1 when left out" }),
  delta: z.array(z.number()).optional().meta({ description: "Each frame's additive difference per part, kept by a bake of additive strips" }),
  rest: z.object({ parts: z.array(z.string()), values: z.array(z.number()) }).optional().meta({ description: 'Parts that stay still, each kept once' }),
}).meta({ description: 'Frames of one channel kind' });

export const Ease = z.object({
  in: z.number().min(0).default(0).meta({ description: 'Seconds it eases in over' }),
  out: z.number().min(0).default(0).meta({ description: 'Seconds it eases out over' }),
  curve: z.enum(Object.keys(CURVES)).default('smooth'),
});

// Its time taken from a number input rather than its clock, as a throw is wound up as far as a trigger is pulled
export const TimeMap = z.object({
  input: z.string().meta({ description: 'The number input, 0 to 1, its time follows' }),
  span: z.tuple([z.number().min(0), z.number().min(0)]).default([0, 1]).meta({ description: 'The seconds of it the input maps over, from 0 to 1' }),
  mode: z.enum(['follow', 'charge']).default('charge').meta({ description: 'How its time follows the input', descriptions: {
    follow: 'Always where the input puts it in the span', charge: 'Where the input puts it while the input rises or holds; when it falls, it plays on from the end of the span to its own end, then rests at its start until the input rises again' } }),
  halflife: z.number().min(0).max(1).default(0.05).meta({ description: 'Seconds its time takes to follow half way, so it never jumps' }),
  looses: z.string().default('').meta({ description: 'The event output it fires as a charge looses, its value how far the input had risen' }),
  release: z.string().default('').meta({ description: 'An event input that looses a charge drawn full, as a bow loosed by a button; with one, a falling input lets the charge down instead' }),
}).meta({ description: 'Its time from an input' });

export const Credit = z.object({
  author: z.string().meta({ description: 'Who made it' }),
  licence: z.string().meta({ description: 'Its licence' }),
  source: z.string().default('').meta({ description: 'Where it comes from' }),
  support: z.string().default('').meta({ description: 'Where to support its author' }),
}).meta({ description: 'Who made it and under what licence, as the app shows it' });

export const ClipBody = z.object({
  data: z.record(z.string(), Data).default({}).meta({ description: 'Its own frames, by channel kind; they play under its tracks', lazy: true }),
  raw: z.record(z.string(), Data).optional().meta({ description: 'A capture\'s every channel as captured, by kind: the upstream its qualities are made from (captured.js)', lazy: true }),
  made: z.record(z.string(), z.object({ raw: z.string(), data: z.string() })).optional().meta({ description: 'Each kind\'s data as made from its raw (their hashes): an edit to either leaves it authored' }),
  get tracks() { return z.array(Track).default([]).meta({ description: 'Its tracks, the first lowest: each plays over the ones before it' }); },
  skeleton: z.string().default('').meta({ ref: 'skeletons', description: "The Skeleton its body is on: Aya's skeleton when none, else a Character's own, played on a Character with that Skeleton" }),
  credit: Credit.optional(),
  tags: z.array(z.string()).default([]).meta({ description: 'Words it is found by, each in its colour (clips/tags.js)' }),
  markers: z.array(Marker).default([]).meta({ description: 'Named times and ranges in it, each perhaps firing an event as it plays (clips/markers.js)' }),
  warp: WarpCurve.optional(),
  influence: Influence.prefault({}),
  ...Interface,
  layers: z.array(Layer).default([]).meta({ description: "Its own nodes, after its tracks: pose layers (IK, look-at) that read its inputs, the same kinds as a Character's" }),
  time: TimeMap.optional(),
  take: z.record(z.string(), z.unknown()).optional().meta({ description: 'The mocap take it was read from, its frames in `raw`: its videos, their project, offsets, rig and settings, to read it again' }),
  copyOf: z.string().optional().meta({ description: 'The read-only clip (of a dataset) it is an editable copy of, so a later edit or drop of that clip takes this copy' }),
  get baked() { return z.union([z.string(), ClipBody]).optional().meta({ description: 'What it was before it was baked (the key a strip followed, or a Clip), so it can be unbaked' }); },
});

export const Strip = z.object({
  name: z.string().default(''),
  get clip() { return z.union([z.string(), ClipBody]).meta({ description: 'The Clip it plays: a key (it follows that Clip) or its own copy' }); },
  start: z.number().default(0).meta({ description: 'Seconds into its track it starts' }),
  from: z.number().min(0).default(0).meta({ description: 'Seconds into its Clip it plays from' }),
  to: z.number().min(0).optional().meta({ description: 'Seconds into its Clip it plays to; its end when left out' }),
  speed: z.number().positive().default(1),
  repeat: z.number().positive().default(1).meta({ description: 'Times it plays through' }),
  mode: z.enum(['replace', 'add']).default('replace').meta({ description: "Whether it replaces what plays under it, or adds its change from its first frame; it adds too where its Clip's influence adds" }),
  weight: z.number().min(0).max(1).default(1),
  ease: Ease.prefault({}),
  kinds: z.array(z.string()).default([]).meta({ description: 'The channel kinds it plays; every kind its Clip has when none' }),
  mask: KindMasks,
  mute: z.boolean().default(false),
});

export const Track = z.object({
  name: z.string().default(''),
  mute: z.boolean().default(false),
  solo: z.boolean().default(false),
  strips: z.array(Strip).default([]),
});

export const Clip = defineType({
  name: 'Clip', collection: 'clips', schema: ClipBody,
  describe: 'Motion as data, tracks of strips playing other Clips, or both: a take, a composed action or a whole film',
  doc: 'A Clip key is <dataset>/<name>. A strip plays a Clip by key (following it) or inline (its own copy), at a start, span, speed and repeat, replacing or adding, weighted, eased and masked per channel kind. clip.bake bakes a strip or a whole Clip to data; clip.unbake restores it.',
});
