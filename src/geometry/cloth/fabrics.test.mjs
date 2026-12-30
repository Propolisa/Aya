// Fabrics in SI units: the source mappings and their round trips, earlier projects' shares migrated exactly, the cited
// presets, and the virtual standard tests of the solver (a hanging strip for Y, a Peirce cantilever for D) on the
// Cloth Lab's scenes, each of which builds and steps.
import assert from 'node:assert/strict';
import { FabricValues, FABRICS, KES_FABRICS, shares, pairsShare, physical, migrateFabric, fabricOf } from './fabrics.js';
import { kes, blender, KES_LOAD, GF_CM2_CM, geometricMean } from './fabric-sources.js';
import { prefixed, unprefixed } from '../../ui/props/units.js';
import { readFileSync } from 'node:fs';
import { SCENES, sceneNamed, startScene, readoutsOf, chordAngle, paramsOf } from './scenes.js';
import { solverSettings } from './simulation.js';
import { createDoc } from '../../core/doc.js';
import '../fabric.js';

const near = (a, b, tol = 1e-12) => Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b));

// units: KES's full load is 500 gf/cm, 1 gf·cm²/cm is 9.80665e-5 N·m, 1 mg/cm² is 0.01 kg/m²
assert.ok(near(KES_LOAD, 490.3325) && near(GF_CM2_CM, 9.80665e-5), 'KES units in SI');
{
  const f = kes.toFabric({ EMT: 5, B: 0.1, MIU: 0.2, T0: 0.5, W: 15 });
  assert.ok(near(f.stretchModulus, 490.3325 / 0.05) && near(f.bendRigidity, 9.80665e-6) && f.friction === 0.2 && near(f.fabricThickness, 5e-4) && near(f.density, 0.15), 'KES to SI');
  const back = kes.fromFabric(f);
  for (const [k, v] of Object.entries({ EMT: 5, B: 0.1, MIU: 0.2, T0: 0.5, W: 15 })) assert.ok(near(back[k], v), `KES ${k} round trips`);
  assert.ok(near(geometricMean([2, 8]), 4), 'warp and weft reduce to their geometric mean');
  assert.deepEqual(kes.toFabric({ B: 0.1 }), { bendRigidity: 0.1 * GF_CM2_CM }, 'a partial measurement maps only what it holds');
}

// Blender cloth: its strip measured within 1% of 1000·Tension/edge, and the mapping both ways
{
  const mesh = { edge: 0.02, vertices: 246, area: 0.0693 }, s = { tension_stiffness: 15, bending_stiffness: 0.5, mass: 0.3, distance_min: 0.015 }, f = blender.toFabric(s, mesh), back = blender.fromFabric(f, mesh);
  assert.ok(near(f.stretchModulus, (2 / Math.sqrt(3)) * 1000 * 15 / 0.02), 'Blender tension to Stretch');
  for (const k of Object.keys(s)) assert.ok(near(back[k], s[k]), `Blender ${k} round trips`);
}
// values over decades as the panel shows and takes them
assert.equal(prefixed(1.083e-5, 'N·m'), '10.8 µN·m');
assert.equal(prefixed(12370, 'N/m'), '12.4 kN/m');
assert.ok(near(unprefixed('10.8 µN·m', 'N·m'), 1.08e-5) && near(unprefixed('10.8u', 'N·m'), 1.08e-5) && unprefixed('3k', 'N/m') === 3000, 'typed with a prefix');

// the earlier shares: each built-in reaches the solver as their SI values
const OLD = { cotton: [0.95, 0.5, 0.2, 0.15], wool: [0.92, 0.6, 0.3, 0.15], leather: [0.97, 0.75, 0.25, 0.15], silk: [0.8, 0.1, 0.1, 0.15], denim: [0.95, 0.55, 0.25, 0.15], strap: [1, 0.8, 0.35, 0.15], hair: [1, 0.55, 0.35, 0.15] };
for (const [id, [stretch, bend, damping, drag]] of Object.entries(OLD)) {
  const s = solverSettings({ fabric: id });
  assert.ok(near(s.stretchModulus, shares.stretch(stretch)) && near(s.bendRigidity, id === 'hair' ? shares.bend(bend) / pairsShare(bend) : shares.bend(bend)) && near(s.damping, 10 * damping) && near(s.drag, 10 * drag), `${id} reaches the solver as its shares in SI`);
}
// an earlier project's Fabric, a linked one's overrides, and a game's live edit of a share
{
  const stored = { name: 'Coat', stretch: 0.9, bend: 0.7, damping: 0.4, drag: 0.1, gravity: 1, friction: 0.3, thickness: 0.01 };
  const { values } = migrateFabric(stored), f = FabricValues.parse(values);
  assert.ok(near(f.stretchModulus, shares.stretch(0.9)) && near(f.bendRigidity, shares.bend(0.7)) && near(f.damping, 4) && near(f.drag, 1) && f.density === 0.25, 'an earlier Fabric rehydrates to the same values in SI');
  assert.ok(!('stretch' in values) && !('bend' in values), 'its shares are not kept');
  const { values: linked } = migrateFabric({ link: { library: 'builtin', id: 'cotton' }, override: { bend: 0.7, friction: 0.2 } });
  assert.deepEqual(Object.keys(linked.override).sort(), ['bendRigidity', 'friction'], 'an override of a share becomes an override of its SI field alone');
  const live = fabricOf({ ...FABRICS.denim, bend: 0.3 });
  assert.ok(near(live.bendRigidity, shares.bend(0.3)) && live.stretchModulus === FABRICS.denim.stretchModulus && live.damping === FABRICS.denim.damping, 'a live share edit changes only its own field');
  assert.equal(physical(FABRICS.cotton), FABRICS.cotton, 'values in SI pass as they are');
}
// in a project: an earlier Fabric and a linked one's override rehydrate in SI, and an edit reaches the solver at once
// (edits replace a Fabric's object, never change it in place, so the solver's values worked out once a Fabric hold)
{
  const doc = createDoc();
  assert.deepEqual(doc.load({ fabrics: { coat: { name: 'Coat', stretch: 0.9, bend: 0.7, damping: 0.4, drag: 0.1, gravity: 1, friction: 0.3, thickness: 0.01 }, soft: { link: { library: 'builtin', id: 'cotton' }, override: { bend: 0.3 } } } }), []);
  const coat = doc.data.fabrics.coat, soft = doc.data.fabrics.soft;
  assert.ok(near(coat.bendRigidity, shares.bend(0.7)) && near(coat.damping, 4) && !('bend' in coat), 'an earlier Fabric loads in SI');
  assert.ok(near(soft.bendRigidity, shares.bend(0.3)) && soft.stretchModulus === FABRICS.cotton.stretchModulus, 'a linked Fabric keeps its override of Bend, in SI');
  const before = solverSettings({}, coat).bendRigidity;
  doc.set(['fabrics', 'coat', 'bendRigidity'], 2e-5);
  const after = solverSettings({}, doc.data.fabrics.coat).bendRigidity;
  assert.ok(doc.data.fabrics.coat !== coat && after === 2e-5 && after !== before, 'an edit in the app changes what the solver reads');
  // a game's EditBody (exports/runtime/geometry.js edit): its values spread over the Fabric's into a new one
  const edited = { ...FABRICS.cotton, ...{ bendRigidity: 2e-5, damping: 5 } };
  assert.ok(solverSettings({}, edited).bendRigidity === 2e-5 && solverSettings({}, edited).damping === 5, "a game's live edit changes what the solver reads");
}
// presets: each the cited measurement exactly, the measurement kept whole
for (const [id, f] of Object.entries(KES_FABRICS)) {
  const m = f.source.values;
  assert.ok(f.source.format === 'kes' && /https?:\/\//.test(f.source.reference), `${id} cites its source`);
  for (const [k, v] of Object.entries(kes.toFabric(m))) assert.equal(f[k], v, `${id} ${k} is the measured value`);
}
assert.ok(near(KES_FABRICS.wool.bendRigidity, Math.sqrt(0.0774 * 0.0476) * GF_CM2_CM) && near(KES_FABRICS.wool.stretchModulus, Math.sqrt(kes.modulus(4.98) * kes.modulus(8.91))), 'wool suiting from Chinen 2017 No. 1');
assert.ok(near(KES_FABRICS.cotton.density, 0.155) && near(KES_FABRICS.cotton.fabricThickness, 0.00058), 'cotton from Ancutienė 2011 Cotton11');

// ---- virtual standard tests on the solver (scenes.js), through the Fabric's values as an entry gives them
const G = 9.81, RHO = 0.25;
const settled = (name, values, fabric) => { const run = startScene(sceneNamed(name), values, { fabric }); for (let f = 0; f < run.setup.seconds * 60; f++) run.step(); return run; };
const readout = (run, key) => readoutsOf(run.scene).find((r) => r.key === key).value(run);
// a hanging strip: strain between rows 10 and 30 is ρA·g·s/Y at s from its foot
for (const triangles of ['staggered', 'right']) {
  const Y = 400, measured = readout(settled('strip', { stretch: Y, triangles }, { stretchModulus: Y, bendRigidity: 1e-8, damping: 20 }), 'Y');
  assert.ok(Math.abs(measured - 1) < 0.08, `a hanging strip on ${triangles === 'staggered' ? 'equilateral' : 'right'} triangles gives Y ${(measured * Y).toFixed(0)} N/m for ${Y}`);
}
// a cantilever, clamped level: Peirce's heavy elastica gives its tip's chord angle, 41.5° at an overhang of twice
// its bending length (D/(ρA·g))^(1/3) (ASTM D1388)
assert.ok(Math.abs((chordAngle(1e-5, 2 * Math.cbrt(1e-5 / (RHO * G))) * 180) / Math.PI - 41.5) < 0.1, 'the elastica gives Peirce\'s 41.5° at twice the bending length');
// as a mesh's rows sample it, against the rod of as many rows (stretch at 3 kN/m, near inextensible under its weight: at
// 1e5 N/m an f32 position step moves a 2 cm mesh's point by more force than its weight, and the store cannot settle it)
for (const triangles of ['staggered', 'right']) {
  const run = settled('cantilever', { triangles }, { stretchModulus: 3000, bendRigidity: 4.2e-3, damping: 20 }), held = readout(run, 'D'), on = triangles === 'staggered' ? 'equilateral' : 'right';
  assert.ok(Math.abs(held - 1) < 0.1, `a cantilever on ${on} triangles bends as its rod with D ${held.toFixed(3)} of its own`);
  console.log(`cantilever on ${on} triangles: D ${held.toFixed(3)} of its rod's, ${readout(run, 'continuum').toFixed(3)} of the continuum's`);
}
// every other scene builds and steps a second finite
for (const scene of SCENES) {
  const values = scene.smallest ?? {}, assets = await scene.load?.(paramsOf(scene, values), async (path) => new Uint8Array(readFileSync(new URL(`../../../public/${path}`, import.meta.url))));
  const run = startScene(scene, values, { assets });
  for (let f = 0; f < 60; f++) run.step();
  assert.ok(run.cloths.every(({ cloth }) => cloth.x.every(Number.isFinite)), `${scene.name} steps finite`);
  for (const r of readoutsOf(scene)) { const v = r.value(run); assert.ok(v === null || Number.isFinite(v), `${scene.name} reads ${r.label}`); }
  run.drop();
}
console.log('fabrics: ok');
