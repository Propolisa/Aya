// Wearables made from a Body's own model: wearables.extract takes a region of one of its meshes (pieces picked, or a
// rule's) into a gear Wearable of the project, which the Body then wears in place of those triangles. Made again from
// the same name, it takes the region afresh (after the model changed) and keeps what it was set to.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { state, run } from '../aya.js';
import { bodyAt } from '../models/body.js';
import { FABRIC_NAMES } from '../geometry/cloth/fabrics.js';
import { modelMeshes } from './input.js';
import { extracted, RULES } from './region.js';
import { Wearable } from './wearable.js';

const publicFile = async (path) => new Uint8Array(await (await fetch(path)).arrayBuffer());
const idOf = (name) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// (a strap held at its seams: fixed there, easing free over a few centimetres)
const HELD = [{ opening: 'seams', held: 0.005, reach: 0.04 }];

defineCommand({
  name: 'wearables.extract', label: 'Extract Wearable', effect: 'edit',
  describe: "Make a gear Wearable of a region of a Body's model (a quiver baked into it), which the Body then wears in place of those triangles: rigid on its bone, or cloth of a Fabric held at its seams to another",
  input: z.object({
    body: z.string().meta({ ref: 'bodies', description: 'The Body whose model it is taken from' }),
    name: z.string().min(1).meta({ description: "The Wearable's name; its id is made from it" }),
    rule: z.enum(['', ...Object.keys(RULES)]).default('').meta({ description: 'A rule picking its pieces and items (quiver: the quiver on the back and its arrows)' }),
    pieces: z.array(z.string()).default([]).meta({ description: 'Pieces picked besides, by id ("<mesh>:<n>", as ctx.pieces gives them)' }),
    simulation: z.enum(['none', 'cloth']).default('none').meta({ description: 'Rigid on the bone that moves most of it, or cloth' }),
    fabric: z.enum(Object.keys(FABRIC_NAMES)).default('strap').meta({ description: 'What it is made of, as cloth' }),
    heldBy: z.string().default('').meta({ ref: 'wearables', description: 'The Wearable it hangs from, as cloth: held where it meets it' }),
  }),
  run: async (_, { body, name, rule, pieces, simulation, fabric, heldBy }) => {
    const data = state.value, own = bodyAt(data, body), id = idOf(name), was = data.wearables?.[id];
    if (!own?.model) throw new CommandError(`no Body "${body}" with a model`);
    const holder = heldBy ? data.wearables?.[heldBy] : null;
    if (heldBy && !holder?.source?.mesh) throw new CommandError(`no Wearable "${heldBy}" taken from a model`);
    let region;
    try { region = await modelMeshes(own.model, publicFile, (meshes, skeleton) => extracted(meshes, skeleton, { pieces, rule, rigid: simulation === 'none', heldBy: holder && Wearable.schema.parse(holder) })); }
    catch (e) { throw new CommandError(e.message); }
    const values = { ...region, source: { model: own.model, ...region.source }, simulation };
    if (was) {
      for (const [key, value] of Object.entries(values)) await run('data.set', { path: `wearables["${id}"].${key}`, value });
      return `wearables["${id}"]`;
    }
    await run('data.new', { collection: 'wearables', id, name, values: { ...values, kind: 'gear', look: 'own', ...(simulation === 'cloth' && { holds: HELD, cloth: { fabric, distance: 0.1, backstop: 0.005 } }) } });
    await run('geometry.add', { body, kind: 'wear', settings: { wearable: id }, name });
    // (the region was in every outfit of the Body, so it is worn in each)
    const outfits = bodyAt(state.value, body).outfits ?? [];
    if (outfits.length) await run('data.set', { path: `bodies["${body}"].outfits`, value: outfits.map((o) => ({ ...o, entries: [...o.entries, name] })) });
    return `wearables["${id}"]`;
  },
});
