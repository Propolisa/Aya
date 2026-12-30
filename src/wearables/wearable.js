// Wearables: what a Body wears apart from its own model, as gear, clothes or accessories. A Wearable's mesh comes from
// the catalogue (index.js); worn by a Body (a geometry entry of kind Wearable), it is fitted to the Body in its bind pose,
// skinned from what it covers, held at its openings and simulated as Cloth of its Fabric, and the Body's pieces under it
// are hidden. Every catalogue mesh is a built-in Wearable, so it is worn without authoring; one edited is kept as the
// project's link to it with the changes as its override. A Wearable of kind body is a part of the body itself, for a model
// that has only modelled clothes there.
import { z } from 'zod';
import { defineType } from '../core/doc.js';
import { defineBuiltIn } from '../core/library.js';
import { ClothSettings } from '../geometry/cloth/simulation.js';
import { WEARABLE_MESHES } from './index.js';
import { AREAS } from './worn.js';
import '../geometry/fabric.js';

// a Body's geometry entry wearing a Wearable
export const WearSettings = z.object({
  wearable: z.string().default('fisherman_sweater').meta({ ref: 'wearables', title: 'Wearable', description: 'What it wears' }),
});

export const OPENINGS = { collar: 'Collar', cuffs: 'Cuffs', hem: 'Hem', shoulders: 'Shoulders', seams: 'Seams' };

// what a Wearable made from a region of a Body's mesh (wearables.extract) was made from
const Source = z.object({
  model: z.string().default('').meta({ title: 'Model', description: 'The model it was taken from' }),
  mesh: z.string().default('').meta({ title: 'Mesh', description: 'The mesh of that model it was taken from; none for a catalogue mesh' }),
  vertices: z.array(z.number().int()).default([]).meta({ title: 'Vertices', description: 'Its vertices in that mesh' }),
  fingerprint: z.string().default('').meta({ title: 'Fingerprint', description: "That mesh's vertex count and a hash of its positions: a changed model is reported, never cut" }),
});

const Hold = z.object({
  opening: z.enum(Object.keys(OPENINGS)).meta({ title: 'Opening', description: 'Where it holds on the body: at an opening, or where it rests on the shoulders', descriptions: OPENINGS }),
  slide: z.number().min(0).max(1).default(0).meta({ title: 'Slide', description: 'How far it may slide on the body where it holds, as a share of Max Distance: 0 follows it exactly', step: 0.01, precision: 2 }),
  held: z.number().min(0).max(0.5).default(0).meta({ title: 'Held', description: 'How far along the cloth from there it holds as firmly, m', step: 0.005, precision: 3, unit: 'm' }),
  reach: z.number().min(0.005).max(1).default(0.05).meta({ title: 'Reach', description: 'How far along the cloth from its rim it is free, m', step: 0.005, precision: 3, unit: 'm' }),
});
const Spare = z.number().min(-0.3).max(0.5).default(0);
export const Fit = z.object({
  to: z.enum(['covered', 'skin']).default('covered').meta({ title: 'Fit To', description: 'What it is shaped by',
    descriptions: { covered: 'What it covers, lying over it', skin: "The Body's own skin: its own shape, inside what it covers, joined to the skin where that ends and passing beneath what is worn there" } }),
  subdivide: z.number().int().min(0).max(2).default(1).meta({ title: 'Subdivide', description: 'Catmull-Clark levels over its mesh before it is fitted, each a quarter of the edge length' }),
  offset: z.number().min(-0.05).max(0.1).default(0.005).meta({ title: 'Offset', description: 'How far outside what it covers it sits, m', step: 0.001, precision: 3, unit: 'm' }),
  bust: z.number().min(0).max(0.1).default(0).meta({ title: 'Bust', description: 'How far a body fitted to the skin has its bust stand out from its chest, m', step: 0.005, precision: 3, unit: 'm' }),
  waist: z.number().min(0).max(0.1).default(0).meta({ title: 'Waist', description: 'How far its waist is drawn in, m', step: 0.005, precision: 3, unit: 'm' }),
  smoothing: z.number().int().min(0).max(200).default(30).meta({ title: 'Smoothing', description: "How much of what it covers' folds and creases it ignores: its rest takes the smoothed shape" }),
  relax: z.number().int().min(0).max(50).default(10).meta({ title: 'Relax', description: 'How many times it is evened out over itself after it is fitted' }),
  longer: z.number().min(-0.2).max(0.6).default(0).meta({ title: 'Longer', description: 'How far below what it covers its hem hangs, m', step: 0.01, precision: 2, unit: 'm' }),
  over: z.string().default('').meta({ ref: 'wearables', title: 'Cut Over', description: 'The body it is cut over, as over a dress form: none, what it covers' }),
  room: z.number().min(0).max(0.2).default(0.02).meta({ title: 'Room', description: 'How far off the body it is cut over it lies, m', step: 0.005, precision: 3, unit: 'm' }),
  sleeves: z.number().min(0).max(0.2).default(0.02).meta({ title: 'Sleeve Room', description: 'The same for its sleeves, which gather into their cuffs', step: 0.005, precision: 3, unit: 'm' }),
  straight: z.number().min(0).max(1).default(0).meta({ title: 'Straight', description: 'How far, cut over a body, it runs straight from the shoulder blades and the chest to its hem, spanning the waist, where it would follow it in: 0 fitted, 1 straight', step: 0.05, precision: 2 }),
  spare: Spare.meta({ title: 'Spare Length', description: 'How much longer its cloth is than the way it hangs, as a share: it blouses over a hem that holds, and folds. Under 0 it is shorter and pulls', step: 0.01, precision: 2 }),
  spareWidth: Spare.meta({ title: 'Spare Width', description: 'How much wider round the body its cloth is than the way it hangs, as a share: it falls in folds, gathered into its bands. Under 0 it is narrower and lies taut', step: 0.01, precision: 2 }),
  spareSleeves: Spare.meta({ title: 'Spare Sleeve Length', description: 'As Spare Length for its sleeves, which gather above their cuffs', step: 0.01, precision: 2 }),
  spareSleeveWidth: Spare.meta({ title: 'Spare Sleeve Width', description: 'As Spare Width round its sleeves', step: 0.01, precision: 2 }),
  arms: z.number().min(0).max(90).default(45).meta({ title: 'Arms Down', description: 'Its rest pose, where it hangs without strain: how far below level the arms hang, degrees', step: 1, unit: '°' }),
});

export const Trim = z.object({
  layers: z.number().min(1).max(4).default(2).meta({ title: 'Layers', description: 'How many layers of its fabric its ribbed bands are knitted of: thicker, heavier and stiffer', step: 0.5, precision: 1 }),
  raglan: z.boolean().default(false).meta({ title: 'Raglan Seams', description: 'Its sleeves are knitted on along seams over its back, from the collar to under each arm' }),
  ribs: z.number().min(0.002).max(0.05).default(0.007).meta({ title: 'Ribs', description: 'How wide each rib of its bands is, m', step: 0.001, precision: 3, unit: 'm' }),
  ease: z.number().min(0).max(0.5).default(0.12).meta({ title: 'Cuff Ease', description: 'How much smaller its cuffs are at rest than round the body where they lie, as a share: they stretch on, press and hold by friction', step: 0.01, precision: 2 }),
  collar: z.number().min(-0.3).max(0.5).default(0.12).meta({ title: 'Collar Ease', description: 'The same for a band that stands, a collar: 0 lies on the neck without squeezing it', step: 0.01, precision: 2 }),
  hem: z.number().min(-0.3).max(0.5).default(0.12).meta({ title: 'Hem Ease', description: 'The same for a band that hangs, a hem: under 0 it is looser than the body and falls by its weight, which pulls the garment straight', step: 0.01, precision: 2 }),
});

export const Wearable = defineType({
  name: 'Wearable', collection: 'wearables',
  describe: 'What a Body wears apart from its model: its mesh, how it is fitted, where it holds, what it hides and how it moves as cloth',
  doc: 'Each catalogue garment is a built-in Wearable. A Body wears one by a geometry entry of kind Wearable (geometry.add kind wear), fitted to it in its bind pose as the stack is applied; an outfit names the entries worn together.',
  schema: z.object({
    kind: z.enum(['clothes', 'gear', 'accessories', 'body']).default('clothes').meta({ title: 'Kind', description: 'What sort of thing it is',
      descriptions: { clothes: 'Clothes', gear: 'Gear', accessories: 'Accessories', body: "A part of the body its model lacks under its modelled clothes, which the Body's cloth keeps off" } }),
    mesh: z.string().default('').meta({ title: 'Mesh', description: 'Its mesh, by its key in the catalogue (src/wearables)' }),
    source: Source.prefault({}).meta({ title: 'Source', description: "The region of a Body's mesh it is, when it has no catalogue mesh: worn as the model has it" }),
    simulation: z.enum(['cloth', 'none']).default('cloth').meta({ title: 'Simulation', description: 'How it moves', descriptions: { cloth: 'As cloth of its Fabric, free but for its holds', none: 'With its bone, or with the skin where it has none' } }),
    bone: z.string().default('').meta({ title: 'Bone', description: "The bone it moves with: all of it when rigid, a cloth's seams alone; none keeps the model's skin" }),
    items: z.array(z.array(z.number().int())).default([]).meta({ title: 'Items', description: 'Its countable parts in order (arrows in a quiver), each its vertices in the source mesh: a node shows the first n (ctx.wear)' }),
    seams: z.array(z.number().int()).default([]).meta({ title: 'Seams', description: 'Where it is held to what it hangs from, its vertices in the source mesh: the Seams opening' }),
    layer: z.number().int().min(0).max(9).default(1).meta({ title: 'Layer', description: 'Its order among what a Body wears: a higher one lies over a lower one' }),
    hides: z.array(z.enum(Object.keys(AREAS))).default([]).meta({ title: 'Hides', description: "The Body's areas it covers: their pieces are hidden and it takes its shape, skin and look from them" }),
    fit: Fit.prefault({}).meta({ title: 'Fit', description: 'How it is fitted to a Body' }),
    trim: Trim.prefault({}).meta({ title: 'Trims', description: 'The ribbed bands at its openings, as wide as its mesh has them' }),
    holds: z.array(Hold).default([]).meta({ title: 'Holds', description: 'Where it holds on the body; the rest of it is free' }),
    look: z.enum(['covered', 'skin', 'own']).default('covered').meta({ title: 'Look', description: 'What it looks like',
      descriptions: { covered: 'The colour of what it covers, baked onto it, its folds its own', skin: "The Body's own skin, its colour carried over from where the two meet, under any shirt painted on its mesh", own: "Its mesh's own textures" } }),
    cloth: ClothSettings.omit({ map: true }).prefault({}).meta({ title: 'Cloth', description: 'How it moves as cloth' }),
  }),
});

defineBuiltIn('wearables', {
  fisherman_sweater: { name: WEARABLE_MESHES.fisherman_sweater.name, mesh: 'fisherman_sweater', hides: ['torso', 'shoulders', 'upper_arms', 'forearms'], fit: { offset: 0.013, longer: 0.05, over: 'under_body', room: 0.004, sleeves: 0.012, straight: 0.7 }, trim: { layers: 2.5, ease: 0.18, hem: 0, collar: 0.06, raglan: true },
    holds: [{ opening: 'shoulders', slide: 0.07, reach: 0.5 }, { opening: 'collar', slide: 0.05, reach: 0.12 }, { opening: 'cuffs', slide: 0.09, reach: 0.08 }], cloth: { distance: 0.14, backstop: 1, inertia: 1, fabric: 'cotton_knit' } },
  under_body: { name: WEARABLE_MESHES.under_body.name, kind: 'body', mesh: 'under_body', layer: 0, hides: ['torso', 'shoulders', 'upper_arms', 'forearms'],
    simulation: 'none', fit: { to: 'skin', offset: -0.01, bust: 0.02, waist: 0.018 }, look: 'skin' },
});
