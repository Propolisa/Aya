// node src/motion/skeleton.test.mjs: each of the ten Mixamo characters is detected as Mixamo with every body chain
// whole and mapped, under any prefix; the canonical skeleton as Aya's; and the retargeter keeps a planted foot within
// 1 cm of the canonical's on rigs of other proportions, with no limb twisted against the canonical
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fixtureModel } from './fixtures/model.mjs';
import { loadModel } from './model.js';
import { createCharacter } from './runtime.js';
import { TAPES } from './tapes.js';
import { rigFromGltf, detectSkeleton, reportOf, isComplete, canonicalSkeleton, BODY, FINGER_CHAINS, presets } from './skeleton.js';
import { bindRetarget } from './skeleton-retarget.js';
import { worldPose, watchedAt } from './runtimes/pipeline.js';
import { between } from './time.js';
import { playTape, retargetTrack, plantedDrift, judge } from './skeleton-checks.js';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import '../core/builtins.js';
import './skeleton.commands.js';
import './characters.js';
import { createRequire } from 'node:module';
import { useBabylon, bindSkeleton, applyPose, rigOf, loadAside, readyAside, disposeAside } from '../engines/babylon/index.js';
import { readGlb, rigOf as rigOfGlb, worldAt, channelsOf } from '../clips/gltf-clips.js';

const MODELS = fileURLToPath(new URL('../../public/models/', import.meta.url));
const rigs = Object.fromEntries(readdirSync(MODELS).filter((f) => f.endsWith('.glb')).map((f) => [f.slice(0, -4), rigFromGltf(new Uint8Array(readFileSync(MODELS + f)))]));
const { Quaternius: rigify, Quaternius2: unreal, Quaternius2F: unrealF, ...mixamo } = rigs;
assert.equal(Object.keys(mixamo).length, 10, 'the ten Mixamo characters');

// detection: Mixamo, every body chain whole and every bone in it mapped, fingers in chains of their own
for (const [name, rig] of Object.entries(mixamo)) {
  const skeleton = detectSkeleton(rig, name), report = reportOf(skeleton);
  assert.equal(skeleton.preset, 'mixamo', `${name}: detected as Mixamo`);
  assert.ok(isComplete(report), `${name}: body chains whole and driven (${JSON.stringify(report)})`);
  for (const id of BODY) assert.equal(skeleton.chains[id].bones.length, presets.get('mixamo').chains[id].length, `${name}: ${id} whole`);
  assert.deepEqual(FINGER_CHAINS.filter((id) => skeleton.chains[id]), FINGER_CHAINS, `${name}: fingers found`);
  assert.ok(report.tips.every((n) => /(_End|4|Eye)$/.test(n)), `${name}: only tips left unmapped: ${report.tips}`);
  assert.ok(skeleton.chains.left_leg.goal.endsWith('LeftFoot') && skeleton.chains.left_arm.goal.endsWith('LeftHand'));
}
// Rigify's deform bones (Quaternius' mannequin): every body chain whole and driven, its root bone above the hips left out
{
  const skeleton = detectSkeleton(rigify, 'Quaternius'), report = reportOf(skeleton);
  assert.equal(skeleton.preset, 'rigify', 'Quaternius: detected as Rigify');
  assert.ok(isComplete(report), `Quaternius: body chains whole and driven (${JSON.stringify(report)})`);
  assert.ok(skeleton.chains.left_leg.goal.endsWith('foot.L') && skeleton.chains.right_arm.goal.endsWith('hand.R'));
}
// Unreal's mannequin bones (Quaternius' second mannequins, male and female): every body chain whole and driven, fingers found
for (const [name, rig] of Object.entries({ Quaternius2: unreal, Quaternius2F: unrealF })) {
  const skeleton = detectSkeleton(rig, name);
  assert.equal(skeleton.preset, 'unreal', `${name}: detected as Unreal`);
  assert.ok(isComplete(reportOf(skeleton)), `${name}: body chains whole and driven`);
  assert.ok(skeleton.chains.left_leg.goal === 'foot_l' && skeleton.chains.right_arm.goal === 'hand_r');
  assert.deepEqual(FINGER_CHAINS.filter((id) => skeleton.chains[id]), FINGER_CHAINS, `${name}: fingers found`);
}
// SOMA's 77 joints (GEM-X, Kimodo) in its own order, and not taken for Mixamo, whose names it shares but for its legs
{
  const bones = [], add = (name, parent) => (bones.push({ name, parent: bones.findIndex((b) => b.name === parent), at: [0, 0, 0], rotation: [0, 0, 0, 1] }), name);
  add('Hips'); add('Chest', add('Spine2', add('Spine1', 'Hips'))); add('Head', add('Neck2', add('Neck1', 'Chest')));
  for (const s of ['Left', 'Right']) {
    const hand = add(`${s}Hand`, add(`${s}ForeArm`, add(`${s}Arm`, add(`${s}Shoulder`, 'Chest'))));
    for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) (f === 'Thumb' ? [1, 2, 3] : [1, 2, 3, 4]).reduce((p, k) => add(`${s}Hand${f}${k}`, p), hand);
  }
  for (const s of ['Left', 'Right']) add(`${s}ToeBase`, add(`${s}Foot`, add(`${s}Shin`, add(`${s}Leg`, 'Hips'))));
  const skeleton = detectSkeleton({ bones, armature: { at: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 }, floor: 0 }, 'SOMA');
  assert.equal(skeleton.preset, 'soma', 'SOMA: detected as SOMA');
  assert.ok(isComplete(reportOf(skeleton)), 'SOMA: body chains whole and driven');
  assert.deepEqual(skeleton.chains.left_leg.bones, ['LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase']);
  assert.deepEqual(FINGER_CHAINS.filter((id) => skeleton.chains[id]), FINGER_CHAINS, 'SOMA: fingers found');
}
// any prefix or namespace, or none, and fingers optional
const renamed = (rig, rename) => ({ ...rig, bones: rig.bones.map((b) => ({ ...b, name: rename(b.name) })) });
for (const prefix of ['', 'mixamorig_', 'Armature|mixamorig12:', 'Character1:mixamorig:']) {
  const skeleton = detectSkeleton(renamed(rigs.Xbot, (n) => prefix + n.replace(/^mixamorig:/, '')));
  assert.equal(skeleton.preset, 'mixamo', `prefix "${prefix}"`); assert.ok(isComplete(reportOf(skeleton)), `prefix "${prefix}" complete`);
}
const handless = { ...rigs.Ybot, bones: rigs.Ybot.bones.filter((b) => !/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(b.name)) };
handless.bones = handless.bones.map((b) => ({ ...b, parent: handless.bones.findIndex((p) => p.name === rigs.Ybot.bones[b.parent]?.name) }));
assert.ok(isComplete(reportOf(detectSkeleton(handless))), 'fingers optional');
// the map: the spine's three bones on the canonical four, its top on the top
const x = detectSkeleton(rigs.Xbot);
assert.deepEqual(['Spine', 'Spine1', 'Spine2', 'LeftUpLeg', 'LeftHand'].map((n) => x.map[`mixamorig:${n}`]), ['Chest', 'Chest3', 'Chest4', 'LeftHip', 'LeftWrist']);

// the canonical skeleton is Aya's
const model = loadModel((await fixtureModel()).bytes), canonical = canonicalSkeleton(model.skeleton);
assert.equal(canonical.preset, 'aya'); assert.ok(isComplete(reportOf(canonical)));

// retargeting: a planted foot within 1 cm of the canonical's on rigs of other proportions (Akai's longer legs, and X Bot
// with legs a sixth longer and arms a tenth shorter), slides no more than it, and no limb twisted
const stretched = { ...rigs.Xbot, bones: rigs.Xbot.bones.map((b) => ({ ...b })) };
const scaleBelow = (rig, test, by) => {
  const at = rig.bones.map((b) => b.at), out = rig.bones.map((b, i) => (b.parent < 0 ? [...b.at] : null));
  rig.bones.forEach((b, i) => { if (b.parent >= 0) out[i] = out[b.parent].map((v, k) => v + (at[i][k] - at[b.parent][k]) * (test(b.name) ? by : 1)); });
  rig.bones.forEach((b, i) => { b.at = out[i]; });
};
scaleBelow(stretched, (n) => /(Leg|Foot|ToeBase|Toe_End)$/.test(n), 1.15); scaleBelow(stretched, (n) => /(ForeArm|Hand|Hand\w+)$/.test(n), 0.9);
stretched.floor = Math.min(...stretched.bones.map((b) => b.at[1])) - 0.01;
const tape = TAPES['start-run-stop'], played = playTape(createCharacter(model), model.skeleton, tape), canon = judge(played.track, played);
for (const [name, rig] of [['Akai', rigs.Akai], ['stretched X Bot', stretched]]) {
  const binding = bindRetarget(detectSkeleton(rig), model.skeleton), retargeted = retargetTrack(binding, played, tape.world.ground), got = judge(retargeted.track, played, binding, retargeted.poses);
  const drift = plantedDrift(played, retargeted);
  assert.ok(drift.m < 0.01, `${name}: a planted foot drifts ${(drift.m * 100).toFixed(1)} cm beyond the canonical's`);
  assert.ok(got.slide <= canon.slide + 0.005, `${name}: foot slide ${got.slide} against ${canon.slide}`);
  assert.ok(got.twist.deg < 5 && got.bend.deg < 15, `${name}: twist ${JSON.stringify(got.twist)}, bend ${JSON.stringify(got.bend)}`);
}
// posture, neutral to neutral: every rig stands as modelled, as Mixamo's own idles stand on it (the canonical as the
// corpus stands), and leans from there as the canonical leans from its standing, each of the pelvis, spine and neck
// within 2 deg, standing, walking and running. Standing, Sophie's and Akai's spines and necks are within 2 deg of the
// idles their owner picked on Mixamo (each segment's lean forward, degrees, median over the clip, measured in Blender
// from idle_sophie.fbx and idle_akai.fbx), and Mixamo's idle played from X Bot on them leans from standing within
// 0.5 deg of X Bot's
{
  const OWNER_IDLES = { Sophie: [-6.7, -6.1, -6.9, -7.8, 9.8], Akai: [-0.3, 0.2, -14.2, -13.7, 23.6] };
  const up = [0, 1, 0], sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
  const aheadOf = (J, ix, chains) => { const toe = ['left_leg', 'right_leg'].map((id) => sub(J[ix(chains[id].at(-1))], J[ix(chains[id].at(-2))])); return [toe[0][0] + toe[1][0], 0, toe[0][2] + toe[1][2]]; };
  const leansAlong = (J, ix, chains, joints) => {
    const ahead = aheadOf(J, ix, chains), P = joints.map((n) => J[ix(n)]);
    return P.slice(0, -1).map((a, k) => { const d = sub(P[k + 1], a); return Math.atan2(dot(d, ahead) / Math.hypot(...ahead), dot(d, up)) * 180 / Math.PI; });
  };
  const leans = (J, ix, chains) => leansAlong(J, ix, chains, [chains.pelvis[0], chains.spine[0], chains.head[0], chains.head.at(-1)]);
  const chainsOf = (s) => Object.fromEntries(['pelvis', 'spine', 'head', 'left_leg', 'right_leg'].map((id) => [id, s.chains[id].bones]));
  const aya = chainsOf({ chains: Object.fromEntries(Object.entries(presets.get('aya').chains).map(([id, bones]) => [id, { bones: bones.map((b) => b.replace('{S}', id.startsWith('left') ? 'Left' : 'Right')) }])) });
  const canonIx = (n) => model.skeleton.names.indexOf(n), worstOf = (a, b) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));
  for (const name of ['Sophie', 'Akai', 'Xbot', 'Quaternius', 'Quaternius2']) {
    const skeleton = detectSkeleton(rigs[name], name), binding = bindRetarget(skeleton, model.skeleton), chains = chainsOf(skeleton), ix = (n) => binding.names.indexOf(n);
    const standing = leans(binding.retargetPose.P, ix, chains), sourceStanding = leans(binding.source.retargetPose.P, (n) => binding.source.rest.names.indexOf(n), aya);
    binding.reset();
    const poses = played.poses.map((p) => binding.pose(p, { ground: tape.world.ground, contacts: p.contacts }));
    for (const f of [30, 170, 320]) {
      const source = leans(played.poses[f].joints, canonIx, aya), worst = worstOf(leans(poses[f].joints, ix, chains).map((v, k) => v - standing[k]), source.map((v, k) => v - sourceStanding[k]));
      assert.ok(worst < 2, `${name} (${skeleton.preset}): pelvis, spine and neck lean from standing within ${worst.toFixed(1)} deg of the canonical's at frame ${f}`);
    }
    if (OWNER_IDLES[name]) {
      const off = worstOf(leansAlong(binding.retargetPose.P, ix, chains, ['pelvis', 'spine', 'head'].flatMap((id) => chains[id])), OWNER_IDLES[name]);
      assert.ok(off < 2, `${name}: stands within ${off.toFixed(1)} deg of the idle picked on Mixamo`);
    }
  }
  const glb = readGlb(new Uint8Array(readFileSync(MODELS + 'Xbot.glb'))), rig = rigOfGlb(glb), idle = channelsOf(glb, glb.json.animations.find((a) => a.name === 'idle'));
  const xbot = detectSkeleton(rigs.Xbot, 'xbot'), node = xbot.bones.map((b) => glb.json.nodes.findIndex((n) => n.name === b.name)), xbotChains = chainsOf(xbot);
  const idlePoses = [0.5, 2, 4].map((t) => { const w = worldAt(rig, idle, t); return { joints: node.map((i) => [-w[i].at[0], w[i].at[1], w[i].at[2]]), rotations: node.map((i) => [w[i].r[1], -w[i].r[2], -w[i].r[3], w[i].r[0]]) }; });
  for (const name of ['Sophie', 'Akai']) {
    const skeleton = detectSkeleton(rigs[name], name), binding = bindRetarget(skeleton, { block: xbot }), chains = chainsOf(skeleton), ix = (n) => binding.names.indexOf(n);
    const xbotIx = (n) => binding.source.rest.names.indexOf(n), standing = leans(binding.retargetPose.P, ix, chains), xbotStanding = leans(binding.source.retargetPose.P, xbotIx, xbotChains);
    binding.reset();
    for (const p of idlePoses) {
      const worst = worstOf(leans(binding.pose(p, { ground: 0 }).joints, ix, chains).map((v, k) => v - standing[k]), leans(p.joints, xbotIx, xbotChains).map((v, k) => v - xbotStanding[k]));
      assert.ok(worst < 0.5, `${name}: X Bot's idle leans from standing within ${worst.toFixed(2)} deg of X Bot's`);
    }
  }
}
// pose watch: the output node's ghost, placed and posed as the 3D Viewport draws it between two steps, lies on the
// character's retargeted joints, and drawing it leaves the binding as it was
{
  const binding = bindRetarget(detectSkeleton(rigs.Akai), model.skeleton), character = createCharacter(model), step = 1 / 60, at = [0, 0, 0];
  const posed = (s) => worldPose(model.skeleton, s.pose, s.at, s.heading);
  let before = null, worst = 0;
  character.watch(['output']);
  for (let i = 0; i < 120; i++) {
    const frame = character.update(step, { intent: tape.intent(i * step), world: tape.world }), options = { ground: tape.world.ground, contacts: frame.contacts, dt: step };
    frame.root.delta.forEach((d, k) => (at[k] += d));
    const now = { at: [...at], heading: frame.root.heading, pose: frame.pose, watched: character.watched() };
    if (before) {
      const ghost = binding.preview(posed(between(watchedAt(before, before.watched.output), watchedAt(now, now.watched.output), 0.4)), options).joints;
      const mesh = binding.pose(posed(between(before, now, 0.4)), options).joints;
      worst = Math.max(worst, ...mesh.map((j, b) => Math.hypot(...j.map((v, k) => v - ghost[b][k]))));
    }
    before = now;
  }
  assert.ok(worst < 1e-4, `the output's ghost lies ${(worst * 1000).toFixed(3)} mm off the character`);
}
// the commands: a Skeleton kept and given to a Body, a bone mapped and unmapped, a chain edited and its bones mapped
// again, a preset refilled; each one step that undo takes back
const doc = createDoc(), ctx = { doc };
doc.load({ characters: { runner: { body: { id: 'xbot' } } } });
call(ctx, 'skeleton.add', { id: 'xbot', values: detectSkeleton(rigs.Xbot, 'xbot'), body: 'xbot' });
assert.equal(doc.get(['bodies', 'xbot', 'skeleton']), 'xbot');
call(ctx, 'skeleton.map', { skeleton: 'xbot', bone: 'mixamorig:Spine1', to: 'Chest2' }); assert.equal(doc.get(['skeletons', 'xbot', 'map', 'mixamorig:Spine1']), 'Chest2');
call(ctx, 'skeleton.map', { skeleton: 'xbot', bone: 'mixamorig:Spine1' }); assert.equal(doc.get(['skeletons', 'xbot', 'map', 'mixamorig:Spine1']), undefined);
assert.throws(() => call(ctx, 'skeleton.map', { skeleton: 'xbot', bone: 'mixamorig:Spine1', to: 'Tail' }), /no canonical bone/);
call(ctx, 'skeleton.chain', { skeleton: 'xbot', chain: 'spine', bones: ['mixamorig:Spine', 'mixamorig:Spine2'], ik: 'off' });
assert.deepEqual(['mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2'].map((n) => doc.get(['skeletons', 'xbot', 'map', n])), ['Chest', undefined, 'Chest4']);
call(ctx, 'skeleton.preset', { skeleton: 'xbot', preset: 'mixamo' }); assert.equal(doc.get(['skeletons', 'xbot', 'map', 'mixamorig:Spine1']), 'Chest3');
doc.undo(); doc.undo(); assert.equal(doc.get(['skeletons', 'xbot', 'chains', 'spine', 'bones']).length, 3, 'undo takes the chain edit back');

// the Babylon binding: the loaded glTF read as the file is, and its posed bones exactly where the retargeter puts them
const B = await useBabylon(); createRequire(import.meta.url)('babylonjs-loaders');
const bytes = readFileSync(MODELS + 'Michelle.glb'), scene = new B.Scene(new B.NullEngine());
const loaded = await B.SceneLoader.ImportMeshAsync('', '', `data:model/gltf-binary;base64,${bytes.toString('base64')}`, scene, null, '.glb');
assert.deepEqual(rigOf(loaded).bones.map((b) => b.name), rigs.Michelle.bones.map((b) => b.name));
const bound = bindSkeleton(loaded, model.skeleton), runner = createCharacter(model), nodes = new Map(loaded.skeletons[0].bones.map((b) => [b.name, b.getTransformNode()]));
let off = 0;
for (let i = 0; i < 90; i++) {
  const frame = runner.update(1 / 60, { intent: tape.intent(i / 60), world: tape.world }), out = applyPose(bound, frame.pose, runner.inspect().position, frame.root.heading, 0, frame.contacts);
  bound.binding.names.forEach((n, k) => { const node = nodes.get(n); node.computeWorldMatrix(true); off = Math.max(off, Math.hypot(...node.getAbsolutePosition().asArray().map((v, q) => v - out.joints[k][q]))); });
}
assert.ok(off < 1e-4, `the posed bones within ${off} m of the retargeted joints`);

// a character swapped for another ten times leaves the scene as it was: nothing of one shows before it is ready, and
// each is let go with its meshes, skeletons, materials and textures
const held = () => ['meshes', 'skeletons', 'materials', 'textures', 'transformNodes', 'geometries', 'animationGroups'].map((k) => scene[k].length);
const asideUrl = `data:model/gltf-binary;base64,${bytes.toString('base64')}`, before = held();
let playingNow = null;
for (let i = 0; i < 10; i++) {
  const was = held(), next = await loadAside(scene, asideUrl);
  assert.deepEqual(held(), was, 'a character loaded aside is not in the scene');
  bindSkeleton(next, model.skeleton); await readyAside(next);
  assert.ok(next.meshes.every((m) => !m.isVisible) && next.meshes.every((m) => scene.meshes.includes(m)), 'readied, it waits in the scene hidden');
  if (playingNow) disposeAside(playingNow);
  playingNow = next;
}
disposeAside(playingNow);
assert.deepEqual(held(), before, 'ten swaps leave nothing behind');
// shoulders narrower than modelled: the arms' first bones placed along the collarbones for an engine, nothing told as modelled
{
  const own = detectSkeleton(rigs.Sophie, 'Sophie'), [as, narrow] = [1, 0.9].map((shoulders) => bindRetarget({ ...own, shoulders }, model.skeleton)), apart = ({ rest: { P } }) => Math.hypot(...P[narrow.names.indexOf(narrow.placed[0].name)].map((v, k) => v - P[narrow.names.indexOf(narrow.placed[1].name)][k]));
  assert.deepEqual([as.placed.length, narrow.placed.length], [0, 2], 'told only where it differs from the file');
  assert.ok(apart(narrow) < apart(as) && apart(narrow) > 0.9 * apart(as), 'the arms closer by what the collarbones are shorter');
  const ahead = bindRetarget({ ...own, shouldersAhead: 0.03 }, model.skeleton), moved = ({ rest: { P } }, b) => P[narrow.names.indexOf(b.name)], [, arm] = ahead.placed;
  const by = moved(ahead, arm).map((v, k) => v - moved(as, arm)[k]); assert.ok(ahead.placed.length === 4 && Math.abs(Math.hypot(...by) - 0.03) < 1e-3 && by[2] > 0.029, 'and ahead by what is asked, the way it faces');
  const let_down = bindRetarget({ ...own, shouldersUp: -0.03 }, model.skeleton); assert.ok(Math.abs(moved(let_down, arm)[1] - moved(as, arm)[1] + 0.03) < 1e-3, 'and let down');
}

console.log('skeleton: all passed');
