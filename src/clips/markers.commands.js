// The marker commands, as Blender's (M adds, Ctrl M renames, G moves, X deletes): each one undoable step on a Clip's
// markers. Editing a computed marker makes it manual; a marker's output event is declared in the Clip's outputs.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { parsePath } from '../core/paths.js';
import { uid } from '../core/uid.js';
import { ClipBody } from './clip.js';
import { Marker, eventName } from './markers.js';
import { LABELER, labelMotion } from './label-motion.js';
import { chosen, setIn } from './clips.commands.js';
import { resolver, valueAt } from './library.js';

const Path = z.string().optional().meta({ description: "The Clip's data path, e.g. clips[\"mine/wave\"]; the Clip editor's Clip when left out" });
const Ids = z.array(z.string()).min(1).meta({ description: 'The markers, by id' });
const ROUND = (t) => +Math.max(0, t).toFixed(4);

// the Clip a command edits, and its markers written back as one step
function clipOf(ctx, given) {
  const path = given ?? chosen.clip(); if (!path) throw new CommandError('no Clip given or shown');
  const keys = parsePath(path), value = valueAt(ctx.doc.data, keys);
  if (keys[0] !== 'clips' || !value || typeof value !== 'object') throw new CommandError(`no Clip at ${path}`);
  const clip = ClipBody.parse(value);
  return { clip, markers: clip.markers, write: (markers, outputs) => { setIn(ctx, [...keys, 'markers'], markers); if (outputs) setIn(ctx, [...keys, 'outputs'], outputs); } };
}
const found = (markers, ids) => { const missing = ids.filter((id) => !markers.some((m) => m.id === id)); if (missing.length) throw new CommandError(`no marker ${missing.join(', ')}`); };
// (a marker changed by hand is the editor's: no longer the labeler's)
const edited = (m, values) => Marker.parse({ ...m, ...values, event: { ...m.event, ...values.event }, source: 'manual' });
// the Clip's outputs with every firing output marker's event declared
function declared(clip, markers) {
  const names = markers.filter((m) => m.event.on && m.event.kind === 'output').map(eventName).filter(Boolean);
  const missing = [...new Set(names)].filter((n) => !clip.outputs.some((o) => o.name === n));
  return missing.length ? [...clip.outputs, ...missing.map((name) => ({ name, type: 'event', description: 'Fired by its marker' }))] : null;
}

defineCommand({
  name: 'clip.marker_add', label: 'Add Marker', effect: 'edit',
  describe: 'Add a marker at a time, or a range between two times, to a Clip; returns its id',
  input: z.object({ path: Path, at: z.number().min(0).default(0), end: z.number().min(0).optional().meta({ description: "A range's end" }),
    name: z.string().optional().meta({ description: 'Its name; F_ and its frame when left out' }), fps: z.number().positive().default(30) }),
  run: (ctx, { path, at, end, name, fps }) => {
    const { markers, write } = clipOf(ctx, path), id = uid();
    write([...markers, Marker.parse({ id, name: name ?? `F_${Math.round(at * fps)}`, at: ROUND(at), ...(end !== undefined && end > at && { end: ROUND(end) }) })]);
    return id;
  },
});
defineCommand({
  name: 'clip.marker_set', label: 'Set Marker', effect: 'edit',
  describe: "Change a marker's settings (name, at, end, colour, note, event); a computed one becomes manual",
  input: z.object({ path: Path, id: z.string(), values: z.record(z.string(), z.unknown()) }),
  run: (ctx, { path, id, values }) => {
    const { clip, markers, write } = clipOf(ctx, path); found(markers, [id]);
    const next = markers.map((m) => (m.id === id ? edited(m, values) : m));
    write(next, declared(clip, next));
  },
});
defineCommand({
  name: 'clip.marker_rename', label: 'Rename Marker', effect: 'edit', describe: 'Rename a marker',
  input: z.object({ path: Path.meta({ hidden: true }), id: z.string().meta({ hidden: true }), name: z.string().min(1) }),
  run: (ctx, { path, id, name }) => { const { markers, write } = clipOf(ctx, path); found(markers, [id]); write(markers.map((m) => (m.id === id ? edited(m, { name: name.trim() }) : m))); },
});
defineCommand({
  name: 'clip.markers_move', label: 'Move Markers', effect: 'edit',
  describe: 'Move markers in time by an amount (s): both ends of a range, or only its start or end',
  input: z.object({ path: Path, ids: Ids, by: z.number(), ends: z.enum(['both', 'start', 'end']).default('both') }),
  run: (ctx, { path, ids, by, ends }) => {
    const { markers, write } = clipOf(ctx, path); found(markers, ids);
    const moved = (m) => {
      const at = ends === 'end' ? m.at : ROUND(m.at + by), end = m.end === undefined ? undefined : ends === 'start' ? m.end : ROUND(m.end + by);
      return edited(m, end === undefined ? { at } : { at: Math.min(at, end), end: Math.max(at, end) });
    };
    write(markers.map((m) => (ids.includes(m.id) ? moved(m) : m)));
  },
});
defineCommand({
  name: 'clip.markers_remove', label: 'Delete Markers', effect: 'edit', describe: 'Delete markers from a Clip',
  input: z.object({ path: Path, ids: Ids }),
  run: (ctx, { path, ids }) => { const { markers, write } = clipOf(ctx, path); found(markers, ids); write(markers.filter((m) => !ids.includes(m.id))); },
});

// the skeleton the labeler plays a Clip on, set by the app (the Character's); none in Node unless a script sets it
export const labelling = { skeleton: () => null };
defineCommand({
  name: 'clip.markers_label', label: 'Label Motion', effect: 'edit',
  describe: "Mark a Clip's motion as computed markers: each footfall, firing the footfall event, and ranges of gait, posture, jumps, steps and climbs. Computed markers from before are replaced; manual ones are kept",
  input: z.object({ path: Path }),
  run: (ctx, { path }) => {
    const { clip, markers, write } = clipOf(ctx, path), skeleton = labelling.skeleton();
    if (!skeleton) throw new CommandError('no Character to play it on: show the Clip in a 3D Viewport first');
    const labels = labelMotion(clip, resolver(ctx.doc.data), skeleton).map((m) => Marker.parse({ ...m, id: uid(), source: 'computed' }));
    write([...markers.filter((m) => m.source !== 'computed' || m.by !== LABELER), ...labels]);
    return labels.length;
  },
});
