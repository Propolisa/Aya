// A Body's geometry stack edited as a layer stack is: add an entry of a kind, remove one. Its settings and
// enabled are data paths (data.set), so undo covers all of it.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { setPath } from '../core/builtins.js';
import { geometryKinds } from './kinds.js';

const Body = z.string().meta({ ref: 'bodies', description: 'The Body whose geometry stack it is' });
const stackOf = (ctx, body) => {
  if (!ctx.doc.get(['bodies', body])) throw new CommandError(`no Body "${body}"`);
  return { path: `bodies["${body}"].geometry`, edits: ctx.doc.get(['bodies', body, 'geometry']) ?? [] };
};
const added = (ctx, body, kind, settings = {}, name = '') => {
  const k = geometryKinds.get(kind); if (!k) throw new CommandError(`no geometry kind "${kind}"; there are ${[...geometryKinds.keys()].join(', ')}`);
  const { path, edits } = stackOf(ctx, body), checked = k.settings.safeParse(settings);
  if (!checked.success) throw new CommandError(`its settings do not fit ${k.label}: ${checked.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  setPath(ctx, { path, value: [...edits, { kind, name: freeName(edits, name.trim() || k.label), enabled: true, settings }] });
  return `${path}[${edits.length}]`;
};
const freeName = (edits, label) => { let name = label; for (let n = 2; edits.some((e) => e.name === name); n++) name = `${label} ${n}`; return name; };

defineCommand({
  name: 'geometry.add', label: 'Add Geometry', effect: 'edit',
  describe: "Add a geometry kind to a Body's geometry stack: a change made over its loaded model, never its file",
  input: z.object({ body: Body, kind: z.string().meta({ description: 'The geometry kind (eyes: Procedural Eyes, cloth: Cloth, braid: Braid)' }), settings: z.record(z.string(), z.unknown()).default({}),
    name: z.string().default('').meta({ description: "Its name in the stack (others lie on it by name); else its kind's" }) }),
  run: (ctx, { body, kind, settings, name }) => added(ctx, body, kind, settings, name),
});

defineCommand({
  name: 'geometry.remove', label: 'Remove Geometry', effect: 'edit', describe: "Remove an entry from a Body's geometry stack: its model as loaded again",
  input: z.object({ body: Body, index: z.number().int().min(0) }),
  run: (ctx, { body, index }) => {
    const { path, edits } = stackOf(ctx, body); if (!edits[index]) throw new CommandError(`no geometry ${index} on "${body}"`);
    setPath(ctx, { path, value: edits.filter((_, i) => i !== index) });
  },
});

defineCommand({
  name: 'geometry.toggle', label: 'Toggle Geometry', effect: 'edit',
  describe: "Turn one of a Body's geometry kinds on or off, as its Procedural Eyes: added with its defaults the first time, then enabled or disabled, its settings kept",
  input: z.object({ body: Body, kind: z.string().default('eyes').meta({ description: 'The geometry kind' }), on: z.boolean().optional() }),
  run: (ctx, { body, kind, on }) => {
    const { path, edits } = stackOf(ctx, body), at = edits.findIndex((e) => e.kind === kind);
    if (at < 0) return on === false ? undefined : added(ctx, body, kind);
    setPath(ctx, { path: `${path}[${at}].enabled`, value: on ?? !edits[at].enabled });
  },
});
