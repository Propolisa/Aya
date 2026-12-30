// What the Body creator does, as commands: a preset taken, a part put back, a chance variation, and a body fitted to its model
// where it can be watched. Its sliders turn collider.tune.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { setPath } from '@/core/builtins.js';
import { doc, run } from '@/aya.js';
import { viewHere } from '@/viewport/instances.js';
import { viewport } from '@/viewport/stage.js';
import { loadFaceMotion } from '../aya/face-motion.js';
import { AYA_PRESETS, FEET, soledBy, tuned } from '../aya/index.js';
import { AREAS, joined, OF_AREA, without } from '../aya/areas.js';
import { BROWS_FROM, COLOURS, COMPLEXION, COMPLEXIONS, SIDED, whole } from '../aya/complexion.js';
import { beardAs, BEARDS } from '../aya/beard.js';
import { areaHair } from '../aya/hair-areas.js';
import { CUTS, DYES, FINISHES, FROM, HAIR, presetOf, SHADES } from '../aya/hair.js';
import { STATIONS } from '../aya/lips.js';
import { SHIRT, SHIRT_COLOURS, wholeShirt } from '../aya/shirt.js';
import { MUSCLE_SETS, MUSCLES, wholeMuscles } from '../aya/muscles.js';
import { neckedAs } from '../aya/neck.js';
import { TEETH, TEETH_COLOURS, TEETH_SETS, wholeTeeth } from '../aya/teeth.js';
import { modelOf } from '../colliders.commands.js';
import { goTo } from './acting.js';
import { OPEN } from '../gnm-lids.js';
import { pictured, WHOSE } from '../whose-face.js';
import { colouringOf } from './model-colours.js';
import { cutHere } from './model-cut.js';
import { creator, entryOf, letGo, plain, show, shownSettings } from './creator.js';
import { gnmFor, underWay } from './figure.js';
import { grooming, tieHeld } from './groomed.js';
import { beardOf, headHairOf, MOVED, toldBy } from './hair-worn.js';
import { fitting } from './jobs.js';
import { ROOMS } from './light-room.js';
import { REGIONS } from './regions.js';
import { relaxedTurns } from './stance.js';
import { seeFrom } from './studio.js';
import { hides, keptOf, PARTS } from './told-apart.js';
import { pictureOf, stillOf } from './still.js';

export const Body = z.string().meta({ ref: 'bodies', description: 'The Body to change' }), Region = z.enum(Object.keys(REGIONS)).meta({ title: 'Part', names: Object.fromEntries(Object.entries(REGIONS).map(([k, r]) => [k, r.name])), description: 'The part of the body' });
export const aya = (body) => { const e = entryOf(body); if (!e?.settings.aya) throw new CommandError('this Body has no Aya yet: fit one first'); return e; };
const keep = (ctx, { settings, path }, controls) => { setPath(ctx, { path, value: tuned(settings, Object.fromEntries(Object.entries(controls).filter(([, v]) => v))) }); return path; };
const controlsOf = (region) => [...REGIONS[region].controls, ...(REGIONS[region].more ?? [])];

defineCommand({ name: 'body.region_set', label: 'Body Part', effect: 'view', describe: 'Work on a part of the body in the Body workspace: its sliders and its variations', input: z.object({ region: Region }), run: (_, { region }) => { creator.region = region; } });
defineCommand({
  name: 'body.preset', label: 'Body Preset', effect: 'edit', describe: 'Turn a Body to a preset: the controls it names, the others put back',
  input: z.object({ body: Body, preset: z.enum(Object.keys(AYA_PRESETS)).meta({ title: 'Preset', description: 'Which preset' }) }),
  run: (ctx, { body, preset }) => keep(ctx, aya(body), AYA_PRESETS[preset]),
});
defineCommand({
  name: 'body.region_reset', label: 'Reset Part', effect: 'edit', describe: 'Put a part of a Body back as it was fitted, or all of it',
  input: z.object({ body: Body, region: Region.optional() }),
  run: (ctx, { body, region }) => { const e = aya(body), of = region && new Set(controlsOf(region)); return keep(ctx, e, of ? Object.fromEntries(Object.entries(e.settings.aya.controls).filter(([k]) => !of.has(k))) : {}); },
});
const Areas = z.object(Object.fromEntries(Object.entries(AREAS).map(([key, { label }]) => [key, z.object(Object.fromEntries(Object.entries(OF_AREA).map(([k, c]) => [k, z.number().min(c.low).max(c.high).optional().meta({ title: c.label, description: c.describe })]))).optional().meta({ title: label })])));
const LipLine = z.array(z.number()).length(STATIONS);
// (what of a complexion or a set of teeth a person may change: its numbers, its colours, and the chance that makes it one person's)
const settable = (numbers, colours, chance, more = {}) => z.object({ ...more, ...Object.fromEntries(Object.entries(numbers).map(([k, c]) => [k, z.number().min(c.low ?? 0).max(c.high ?? 1).optional().meta({ title: c.label, description: c.describe })])), ...Object.fromEntries(Object.entries(colours).map(([k, c]) => [k, z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional().meta({ title: c.label, description: c.describe })])), ...(chance && { own: z.number().int().min(0).max(9999).optional().meta({ title: 'Its Own Chance', description: chance }) }) }).default({}).meta({ title: 'Set', description: 'What to change of it' });
defineCommand({
  name: 'body.complexion', label: 'Complexion', effect: 'edit', describe: "Set a Body's skin: a named complexion, or any of what one is made of, the rest as it was",
  input: z.object({ body: Body, preset: z.enum(Object.keys(COMPLEXIONS)).optional().meta({ title: 'Complexion', description: 'One to begin from' }),
    set: settable(COMPLEXION, COLOURS, 'Where its marks, iris strands and stray hairs fall: another number, another person like it', { lipLine: z.object({ over: LipLine, under: LipLine }).nullable().optional().meta({ title: 'Lip Outline', description: 'Where the colour of the lips ends, traced off a face: millimetres over the corners of the mouth, from one to the other. None draws a natural one' }), browsFrom: z.enum(Object.keys(BROWS_FROM)).optional().meta({ title: 'Brows From', names: BROWS_FROM, description: 'Made for it by its numbers, or each hair read off the brows its model has painted' }), lashesFrom: z.enum(Object.keys(BROWS_FROM)).optional().meta({ title: 'Lashes From', names: BROWS_FROM, description: "Made for it by its numbers, or each hair read off its model's lashes" }), areas: Areas.nullable().optional().meta({ title: 'Areas', description: 'What areas of the face have over the rest of the skin: only those named change, none for all as they start' }), sides: z.object({ right: z.record(z.string(), z.any()), left: z.record(z.string(), z.any()) }).nullable().optional().meta({ title: 'Sides', description: 'What the right and the left side of the face each have of their own' }) }),
    side: z.enum(['both', 'right', 'left']).default('both').meta({ title: 'Side', names: { both: 'Both Sides', right: 'Right', left: 'Left' }, description: 'Which side of the face it is for: eyes, lashes, brows and areas may differ' }) }),
  // (a complexion to begin from leaves a person their own lips' outline)
  run: (ctx, { body, preset, set, side }) => {
    const { settings, path } = aya(body), was = settings.aya.complexion, base = whole(preset ? { ...COMPLEXIONS[preset], lipLine: was?.lipLine } : was), other = Object.keys(set).find((k) => side !== 'both' && !SIDED.includes(k)); if (other) throw new CommandError(`"${other}" is the same on both sides`);
    // (what is set for both sides is no longer a side's own)
    const areasIn = (was) => ('areas' in set ? { areas: set.areas && joined(was, set.areas) } : {}), rest = (own) => ({ ...Object.fromEntries(Object.entries(own ?? {}).filter(([k]) => !(k in set))), ...(set.areas && own?.areas && { areas: without(own.areas, set.areas) }) }), value = side === 'both' ? { ...base, sides: base.sides && { right: rest(base.sides.right), left: rest(base.sides.left) }, ...set, ...areasIn(base.areas) } : { ...base, sides: { right: {}, left: {}, ...base.sides, [side]: { ...base.sides?.[side], ...set, ...areasIn(base.sides?.[side]?.areas) } } }; // (head hair told by a complexion, as one read off its model is, goes on to the record that has it)
    const hair = settings.aya.hair, told = hair?.head && Object.keys(set).filter((k) => MOVED.includes(k) || k === 'hairColour');
    setPath(ctx, { path: `${path}.aya`, value: { ...plain(settings.aya), complexion: value, ...(told?.length && { hair: { ...plain(hair), head: { ...plain(hair.head), ...toldBy(value, told) } } }) } }); return path; },
});
defineCommand({
  name: 'body.colour_read', label: "Its Model's Colouring", effect: 'edit', describe: "Set a Body's skin, eyes and hair to the colours its model's own textures have, the rest of its complexion as it was",
  input: z.object({ body: Body }),
  run: async (_, { body }) => { const read = await colouringOf(aya(body).settings); if (!read) throw new CommandError('its model has no textures to read a face from'); await run('body.complexion', { body, set: read }); return read; },
});
const Row = (all, title, describe) => z.enum(Object.keys(all)).optional().meta({ title, description: describe });
const Area = z.enum(['head', 'beard']).default('head').meta({ title: 'Where', names: { head: 'Head', beard: 'Beard' }, description: 'The hair of the head, or the beard' });
defineCommand({
  name: 'body.hair', label: 'Hair', effect: 'edit', describe: "Set the hair on a Body's head, or its beard: a named cut, shade or finish, each leaving the others as they were, or any of what it is made of",
  input: z.object({ body: Body, area: Area, beard: Row(BEARDS, 'Beard', 'How long and full its beard is: none, a shadow in the skin, or let grow'), cut: Row(CUTS, 'Cut', 'Its shape and strands: straight to tightly coiled, cropped to long'), shade: Row(SHADES, 'Shade', 'Its pigment, bleach and dye'), finish: Row(FINISHES, 'Finish', 'How it shines'), from: z.enum(['model', 'read', 'grown']).optional().meta({ title: 'From', names: { model: FROM.model, read: FROM.read, grown: FROM.grown }, description: 'Where it comes from' }),
    set: settable(HAIR, DYES, 'Where each lock and stray hair falls: another number, another head like it', { read: z.object({ side: z.number().int(), at: z.string(), edge: z.array(z.number()).optional(), beard: z.boolean().optional(), long: z.number(), lift: z.number() }).optional().meta({ title: 'Cut Read', description: "The lie of its model's hair, as Grow Its Model's Cut reads it" }) }) }),
  run: (ctx, { body, area, beard, cut, shade, finish, from, set }) => { const { settings, path } = aya(body), on = beard ? 'beard' : area, was = plain(settings.aya); if (cut && on === 'beard') throw new CommandError('a cut is for the head: a beard takes one of its own'); setPath(ctx, { path: `${path}.aya`, value: { ...was, ...(on === 'beard' && { complexion: { ...was.complexion, stubble: 0, beardColour: null } }), hair: { ...(was.hair ?? {}), [on]: { ...(on === 'beard' ? beardOf(was) ?? areaHair({ head: headHairOf(was) }, 'beard') : headHairOf(was)), ...beardAs(beard), ...presetOf('cut', cut), ...presetOf('shade', shade), ...presetOf('finish', finish), ...(cut && { from: 'grown' }), ...(from && { from }), ...set } } } }); return path; },
});
// (a head whose hair was only ever its model's mesh has none told to grow: with fewer a cm² than this it takes on what most heads have)
const SPARSE = 30;
defineCommand({
  name: 'body.tie', label: 'Hair Tie', effect: 'view', describe: "Slip the tie off a head's bun in the Body workspace, or put it back: the bun comes undone from its ends in and hangs as a tail. Nothing of the body changes",
  input: z.object({ holds: z.number().min(0).max(1).default(0).meta({ title: 'Holds', description: 'How far the tie still holds the bun: 1 as it was tied, 0 out', step: 0.01, precision: 2 }) }),
  run: (_, { holds }) => { if (!tieHeld(holds)) throw new CommandError('its hair is in no bun'); },
});
defineCommand({
  name: 'body.hair_read', label: "Grow Its Model's Cut", effect: 'edit', describe: "Grow a Body's hair, or its beard, like the one its model has: which way it lies, how long and how full it is and where it begins are read from that hair's shape, and the sliders change it from there. So is its colour, as pigment",
  input: z.object({ body: Body, area: Area }),
  run: async (_, { body, area }) => { const was = plain(aya(body).settings.aya), beard = area === 'beard', { dense, thick } = beard ? areaHair({ head: headHairOf(was) }, 'beard') : headHairOf(was), { set, told, why } = await cutHere(aya(body).settings, thick, area); if (why) throw new CommandError(why); await run('body.hair', { body, area, from: 'read', set: { ...(!beard && { soft: 0.5 }), ...set, ...(!beard && dense < SPARSE && { dense: HAIR.dense.at }) } }); const { rows: _rows, ...rest } = told; return rest; },
});
defineCommand({
  name: 'body.teeth', label: 'Teeth', effect: 'edit', describe: "Set a Body's teeth and gums: a named set, or any of what they are made of, the rest as it was",
  input: z.object({ body: Body, preset: z.enum(Object.keys(TEETH_SETS)).optional().meta({ title: 'Teeth', description: 'A set to begin from' }), set: settable(TEETH, TEETH_COLOURS, 'How each tooth stands and is coloured: another number, another person like it') }),
  run: (ctx, { body, preset, set }) => { const { settings, path } = aya(body), was = wholeTeeth(settings.aya.teeth); setPath(ctx, { path: `${path}.aya`, value: { ...plain(settings.aya), teeth: { ...(preset ? wholeTeeth({ ...TEETH_SETS[preset], own: was.own }) : was), ...set } } }); return path; },
});
defineCommand({
  name: 'body.shirt', label: 'Undershirt', effect: 'edit', describe: "Cut a Body's undershirt: its neckline, its straps and its colour, the rest as it was",
  input: z.object({ body: Body, set: settable(SHIRT, SHIRT_COLOURS) }),
  run: (ctx, { body, set }) => { const { settings, path } = aya(body); setPath(ctx, { path: `${path}.aya`, value: { ...plain(settings.aya), shirt: { ...wholeShirt(settings.aya.shirt), ...set } } }); return path; },
});
defineCommand({
  name: 'body.muscles', label: 'Muscles', effect: 'edit', describe: "Set how a Body's muscles show as it moves: a named set, or any of its numbers, the rest as it was",
  input: z.object({ body: Body, preset: z.enum(Object.keys(MUSCLE_SETS)).optional().meta({ title: 'Muscles', description: 'A set to begin from' }), set: settable(MUSCLES, {}, null) }),
  run: (ctx, { body, preset, set }) => { const { settings, path } = aya(body); setPath(ctx, { path: `${path}.aya`, value: { ...plain(settings.aya), muscles: { ...wholeMuscles(settings.aya.muscles), ...MUSCLE_SETS[preset], ...set } } }); return path; },
});
defineCommand({
  name: 'body.sole', label: 'Sole', effect: 'edit', describe: "Set how thick the soles of a Body's shoes are: its feet stand so much higher in them, and it stands so much lower without",
  input: z.object({ body: Body, set: settable(FEET, {}, null) }), run: (ctx, { body, set }) => { const { settings, path } = aya(body); if (set.sole != null) setPath(ctx, { path, value: soledBy(plain(settings), set.sole) }); return path; },
});
defineCommand({ name: 'body.light', label: 'Look At In', effect: 'view', describe: 'The light a body is looked at in, in the Body workspace', input: z.object({ light: z.enum(Object.keys(ROOMS)).optional().meta({ title: 'Light', description: 'Which light' }), exact: z.boolean().optional().meta({ title: 'Exact', description: 'Each pixel asks the body\'s own shapes for its shadows and openness, not volumes made from them: slower, for a still' }), live: z.boolean().optional().meta({ title: 'Live', description: 'Light goes on through skin, teeth and gums from where it falls, worked out each frame on the graphics card; without, skin is shaded by a formula alone' }) }), run: (_, { light, exact, live }) => { if (light) creator.light = light; if (exact != null) creator.exact = exact; if (live != null) creator.live = live; } });
/** the ways a body can be stood to be looked at */
export const STANDS = { rest: 'At Rest', relaxed: 'Relaxed', carrying: 'Carrying' };
/** what a person sets of the load it is looked at with */
export const LOAD = { held: { label: 'In Each Hand', describe: 'What it holds in each hand. Its muscles work for it, where Relief shows them. Only to look at: nothing of the body changes', ends: ['Empty', 'Heavy'], at: 0, low: 0, high: 20, unit: 'kg', step: 0.5 } };
defineCommand({
  name: 'body.stand', label: 'Stand', effect: 'view', describe: "Stand a body otherwise in the Body workspace: at rest, at ease, with its elbows bent to carry, or its joints turned, its skin carried along. Nothing of the body changes",
  input: z.object({ as: z.enum(Object.keys(STANDS)).default('rest').meta({ title: 'As', names: STANDS, description: 'How it stands before any turns' }), turns: z.record(z.string(), z.tuple([z.number(), z.number(), z.number()])).nullable().default(null).meta({ title: 'Turns', description: "Each joint by its name in the model's skeleton: degrees about x, y and z. Each in place of how it stands" }), holds: z.object({ Left: z.number().min(0).max(100), Right: z.number().min(0).max(100) }).partial().nullable().default(null).meta({ title: 'Holds', description: 'What each hand holds, kg: its muscles show the work' }) }),
  run: (_, { as, turns, holds }) => { const skeleton = modelOf(viewHere()?.followed())?.skeleton, names = skeleton?.names, strange = names && Object.keys(turns ?? {}).find((n) => !names.includes(n)); if (strange) throw new CommandError(`no joint "${strange}" in this model's skeleton: ${names.slice(0, 6).join(', ')} and on`); const { settings } = entryOf() ?? {}, all = { ...(as !== 'rest' && settings && skeleton && relaxedTurns(settings, skeleton, as)), ...turns }; creator.stands = as; creator.holds = holds; creator.stance = Object.keys(all).length ? all : null; },
});
defineCommand({
  name: 'body.face', label: 'Face', effect: 'view', describe: "Move a body's face in the Body workspace, by the actions faces are made of or by a whole expression, no further than a face goes. Nothing of the body changes",
  input: z.object({ actions: z.record(z.string(), z.number().min(0).max(1)).nullable().default(null).meta({ title: 'Actions', description: 'How much of each action by its name (public/models/face-motion.json): 1 is all of it. None leaves the face at rest' }),
    expression: z.array(z.number()).length(383).nullable().default(null).meta({ title: 'Expression', description: "GNM's own 383 numbers, as a face read from video has them" }),
    look: z.object({ Left: z.tuple([z.number(), z.number(), z.number()]), Right: z.tuple([z.number(), z.number(), z.number()]) }).nullable().default(null).meta({ title: 'Look', description: 'Where each eye turns to: a turn about the model\'s own x, y and z, radians' }),
    over: z.number().min(0).max(10).default(0).meta({ title: 'Over', unit: 's', description: 'How long it takes to get there' }) }),
  run: async (_, { actions, expression, look, over }) => { const names = Object.keys((await loadFaceMotion()).actions), strange = Object.keys(actions ?? {}).find((n) => !names.includes(n)); if (strange) throw new CommandError(`no action "${strange}": one of ${names.join(', ')}`); return goTo({ actions, expression, look }, over); },
});
defineCommand({
  name: 'body.still', label: 'Take a Still', effect: 'view', describe: 'The body as a camera would take it: exact light, true blur before and behind what the view looks at, saved as a PNG',
  input: z.object({ width: z.number().int().min(64).max(4096).default(1600).meta({ title: 'Width', unit: 'px', description: 'How many pixels across' }), open: z.number().min(0).max(40).default(3).meta({ title: 'Lens Opening', unit: 'mm', description: 'How wide the lens is open: 0 is sharp throughout' }), frames: z.number().int().min(1).max(256).default(48).meta({ title: 'Frames', description: 'How many are added up: more is smoother' }), exact: z.boolean().default(true).meta({ title: 'Exact Light', description: "Every pixel asks the body's own shapes" }), save: z.boolean().default(true).meta({ title: 'Save', description: 'Save it as a file' }) }),
  run: async (_, { width, open, frames, exact, save }) => {
    if (creator.still != null) throw new CommandError('a still is under way'); const was = creator.exact; Object.assign(creator, { still: 0, exact }); await new Promise((r) => setTimeout(r, exact === was ? 50 : 1500));
    try { const url = URL.createObjectURL(await pictureOf(await stillOf({ width, open, frames, told: (share) => { creator.still = share; } }))); if (save) Object.assign(document.createElement('a'), { href: url, download: 'aya-still.png' }).click(); return url; } finally { Object.assign(creator, { still: null, exact: was }); }
  },
});
defineCommand({
  name: 'body.ready', label: 'Wait for the Body', effect: 'view', describe: 'Wait until the Body in the view is wholly made: every part, its likeness, skin and light',
  input: z.object({ within: z.number().min(1).max(600).default(60).meta({ title: 'Within', unit: 's', description: 'The longest to wait' }) }),
  run: async (_, { within }) => {
    const began = performance.now(), CALM = 500, NONE = 2000; let calm = began, had = began;
    while (performance.now() - calm < CALM) { if (performance.now() - began > 1000 * within) throw new CommandError(`the body was still being made after ${within} s`); await new Promise((r) => setTimeout(r, 50)); if (shownSettings() || creator.fit) had = performance.now(); if (performance.now() - had > NONE) throw new CommandError('Aya is not fitted to this character yet: fit it first (body.fit)'); if (underWay() || grooming()) calm = performance.now(); }
    return Math.round(calm - began);
  },
});
defineCommand({
  name: 'body.fit', label: 'Fit Body to Model', effect: 'edit',
  describe: "Fit a Body to the followed Character's model and settle its face on the model's own, seen as it happens in the 3D Viewport: some 15 seconds",
  input: z.object({ body: Body }),
  run: async (_, { body }) => {
    const plainly = ({ name, positions, normals, joints, weights, indices }) => ({ name, positions: Array.from(positions), normals: Array.from(normals), joints: Array.from(joints), weights: Array.from(weights), indices: Array.from(indices) });
    return fitTo(body, async (model) => ({ meshes: (await bared(model)).map(plainly) }));
  },
});
// (a model's meshes without what hides its head and neck, a hood or hair of one mesh with its skin)
export const bared = ({ meshes, skeleton }) => { const neck = skeleton.names.findIndex((n) => /neck/i.test(n)); return keptOf(meshes, hides(skeleton.at[neck]?.[1] ?? Infinity)); };
// (a body fitted to the meshes `from(model, was)` gives, with what of its settings then(settings, them) sets; what was set by hand is kept)
export async function fitTo(body, from, then = () => ({})) {
    const model = modelOf(viewHere()?.followed()), edits = doc.get(['bodies', body, 'geometry']); if (!model || !edits) throw new CommandError('no Character with a skinned model followed in the 3D Viewport'); if (creator.fit) throw new CommandError('a fit is under way');
    const at = edits.findIndex((e) => e.kind === 'collider'), began = performance.now(); creator.fit = { stage: 'Finding the body', step: 0, of: 1, off: null, most: null, trail: [], seconds: 0, stop: () => {} };
    let given; try { given = await from(model, edits[at]?.settings); } catch (e) { creator.fit = null; throw e; }
    const job = fitting({ meshes: given.meshes, skeleton: JSON.parse(JSON.stringify({ names: model.skeleton.names, parent: model.skeleton.parent, at: model.skeleton.at }, (_k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v))), options: { exact: true, known: given.known ?? null, controls: edits[at]?.settings.aya?.controls ?? {} } }, ({ settings, stage, step, of, off, slope }) => { if (creator.fit) Object.assign(creator.fit, { stage, step, of, ...(off && { off: 1000 * off[0], most: 1000 * off[1], slope: (180 / Math.PI) * slope[0], trail: [...creator.fit.trail, 1000 * off[1]] }), seconds: (performance.now() - began) / 1000 }); show(settings); });
    creator.fit.stop = job.stop;
    try { const made = await job.done, settings = made && neckedAs(edits, made); letGo(); if (settings) for (const kept of ['complexion', 'hair', 'teeth', 'shirt', 'parts']) { const had = edits[at]?.settings.aya?.[kept]; if (had) settings.aya[kept] = plain(had); } if (settings) Object.assign(settings.aya, await then(settings, given)); if (settings) await run('data.set', { path: `bodies["${body}"].geometry`, value: at >= 0 ? edits.map((e, i) => (i === at ? { ...e, settings } : e)) : [...edits, { kind: 'collider', name: 'Aya', enabled: true, settings }] }); return settings ? 'fitted' : 'stopped'; } finally { letGo(); creator.fit = null; }
}
defineCommand({
  name: 'body.whose_face', label: 'Whose Face Is This', effect: 'edit',
  describe: "Say whose face a Body made from a picture has, so it may be exported: no real person's, or your own with the risk accepted. Whoever gets the model can make that face say and do anything, and it cannot be taken back",
  input: z.object({ body: Body, whose: z.enum([...Object.keys(WHOSE), 'unsaid']).meta({ title: 'Whose', names: { ...WHOSE, unsaid: 'Not Said' }, description: "Anyone else's face cannot be exported" }), accept: z.boolean().default(false).meta({ title: 'Accept', description: 'That this is true, and that you accept what others may do with the face' }) }),
  run: (ctx, { body, whose, accept }) => { const { settings, path } = aya(body), was = plain(settings.aya); if (!pictured(was)) throw new CommandError('this Body was not made from a picture'); if (whose !== 'unsaid' && !accept) throw new CommandError('whoever gets the model can make this face say and do anything, and it cannot be taken back: pass accept: true if you accept that'); setPath(ctx, { path: `${path}.aya`, value: { ...was, picture: { ...was.picture, whose: whose === 'unsaid' ? undefined : whose } } }); return path; },
});
defineCommand({ name: 'body.tone_sure', label: 'Tone Is Right', effect: 'edit', describe: 'Say that the skin tone of a Body made from a photo is right, so it is no longer asked about', input: z.object({ body: Body }), run: (ctx, { body }) => { const { settings, path } = aya(body), { between: _, ...gnm } = plain(settings.aya.gnm ?? {}); setPath(ctx, { path: `${path}.aya`, value: { ...plain(settings.aya), gnm } }); return path; } });
defineCommand({
  name: 'body.eyes_open', label: 'Eye Opening', effect: 'edit', describe: "Set how wide a Body holds its eyes at rest, both or each: for a head from a photo, or one matched to GNM's",
  input: z.object({ body: Body, ...Object.fromEntries([['open', 'Both'], ['right', 'Right'], ['left', 'Left']].map(([k, title]) => [k, z.number().min(OPEN.low).max(OPEN.high).optional().meta({ title, description: '0 as the head was guessed, 1 wide, -1 nearly shut' })])) }),
  run: (ctx, { body, open, right, left }) => { const { settings, path } = aya(body), was = plain(settings.aya); if (was.likeness !== 'gnm' || !was.gnm) throw new CommandError("only a head from a photo, or a face matched to GNM's, has its own eye opening"); setPath(ctx, { path: `${path}.aya`, value: { ...was, gnm: { ...was.gnm, lids: { right: right ?? open ?? was.gnm.lids?.right ?? 0, left: left ?? open ?? was.gnm.lids?.left ?? 0 } } } }); return path; },
});
defineCommand({ name: 'body.photo_view', label: "The Photo's Own View", effect: 'view', describe: 'Look at a Body made from a photo as its camera did: from where it was, through as wide a lens, to compare them', input: z.object({ body: Body }), run: (_, { body }) => { const { view } = aya(body).settings.aya.gnm ?? {}; if (!view) throw new CommandError('this Body was not made from a photo'); seeFrom(view); } });
defineCommand({
  name: 'body.part_is', label: "What a Mesh Is", effect: 'edit', describe: "Say what a mesh of a Body's model is, skin, hair or clothes, where it is taken for another. A body is fitted to skin, and to clothes below the neck. Fit it again after",
  input: z.object({ body: Body, mesh: z.string().meta({ title: 'Mesh', description: "The mesh's name in its model" }), is: z.enum(['auto', ...Object.keys(PARTS)]).meta({ title: 'Is', names: { auto: 'Auto', ...Object.fromEntries(Object.entries(PARTS).map(([k, p]) => [k, p.label])) }, description: 'Auto goes by what is seen in a picture of it' }) }),
  run: (ctx, { body, mesh, is }) => { const { settings, path } = aya(body), { [mesh]: _, ...parts } = settings.aya.parts ?? {}; setPath(ctx, { path: `${path}.aya`, value: { ...plain(settings.aya), parts: is === 'auto' ? parts : { ...parts, [mesh]: is } } }); return path; },
});
defineCommand({
  name: 'body.likeness', label: 'Match Face To', effect: 'edit',
  describe: "What a fitted Body's face is brought onto: its model's own skin, or the GNM head nearest it, fitted in some seconds on the graphics card",
  input: z.object({ body: Body, to: z.enum(['model', 'gnm']).meta({ title: 'To', names: { model: 'Its Own Mesh', gnm: 'GNM' } }) }),
  run: async (_, { body, to }) => {
    const { settings, path } = aya(body), set = (value) => run('data.set', { path: `${path}.aya`, value }); if (to === 'model') { await set({ ...plain(settings.aya), likeness: 'model' }); return 'its own mesh'; }
    if (!viewHere()?.followed()) throw new CommandError('no Character with a skinned model followed in the 3D Viewport'); creator.matching = true;
    try { const gnm = await gnmFor(settings).catch((e) => { throw new CommandError(e.message); }); await set({ ...plain(aya(body).settings.aya), likeness: 'gnm', gnm }); return 'GNM'; } finally { creator.matching = false; }
  },
});
defineCommand({ name: 'body.fit_stop', label: 'Stop Fitting', effect: 'view', describe: 'Stop the fit under way and leave the Body as it was', input: z.object({}), poll: () => !!creator.fit, run: () => creator.fit?.stop() });
/** a chance variation on a part, as people's differ: its controls each a little another way */
export const variation = (region, controls, amount = 0.7) => ({ ...controls, ...Object.fromEntries(REGIONS[region].controls.map((k) => [k, Math.round(20 * Math.max(-1.3, Math.min(1.3, (controls[k] ?? 0) * 0.6 + amount * (Math.random() + Math.random() + Math.random() - 1.5)))) / 20])) });
