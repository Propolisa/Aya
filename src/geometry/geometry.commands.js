// A Character's geometry stack edited as its layer stack is: add an entry of a kind, remove one. Its settings and
// enabled are data paths (data.set), so undo covers all of it.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { setPath } from '../core/builtins.js';
import { geometryKinds } from './kinds.js';

const Character = z.string().meta({ ref: 'characters', description: 'The Character whose geometry stack it is' });
const stackOf = (ctx, character) => {
  if (!ctx.doc.get(['characters', character])) throw new CommandError(`no Character "${character}"`);
  return { path: `characters["${character}"].geometry`, edits: ctx.doc.get(['characters', character, 'geometry']) ?? [] };
};
const added = (ctx, character, kind, settings = {}) => {
  const k = geometryKinds.get(kind); if (!k) throw new CommandError(`no geometry kind "${kind}"; there are ${[...geometryKinds.keys()].join(', ')}`);
  const { path, edits } = stackOf(ctx, character);
  setPath(ctx, { path, value: [...edits, { kind, name: freeName(edits, k.label), enabled: true, settings }] });
  return `${path}[${edits.length}]`;
};
const freeName = (edits, label) => { let name = label; for (let n = 2; edits.some((e) => e.name === name); n++) name = `${label} ${n}`; return name; };

defineCommand({
  name: 'geometry.add', label: 'Add Geometry', effect: 'edit',
  describe: "Add a geometry kind to a Character's geometry stack: a change made over its loaded model, never its file",
  input: z.object({ character: Character, kind: z.string().meta({ description: 'The geometry kind (eyes: Procedural Eyes)' }), settings: z.record(z.string(), z.unknown()).default({}) }),
  run: (ctx, { character, kind, settings }) => added(ctx, character, kind, settings),
});

defineCommand({
  name: 'geometry.remove', label: 'Remove Geometry', effect: 'edit', describe: "Remove an entry from a Character's geometry stack: its model as loaded again",
  input: z.object({ character: Character, index: z.number().int().min(0) }),
  run: (ctx, { character, index }) => {
    const { path, edits } = stackOf(ctx, character); if (!edits[index]) throw new CommandError(`no geometry ${index} on "${character}"`);
    setPath(ctx, { path, value: edits.filter((_, i) => i !== index) });
  },
});

defineCommand({
  name: 'geometry.eyes', label: 'Procedural Eyes', effect: 'edit',
  describe: "Turn a Character's Procedural Eyes on or off: added with its defaults the first time, then enabled or disabled, its settings kept",
  input: z.object({ character: Character, on: z.boolean().optional() }),
  run: (ctx, { character, on }) => {
    const { path, edits } = stackOf(ctx, character), at = edits.findIndex((e) => e.kind === 'eyes');
    if (at < 0) return on === false ? undefined : added(ctx, character, 'eyes');
    setPath(ctx, { path: `${path}[${at}].enabled`, value: on ?? !edits[at].enabled });
  },
});
