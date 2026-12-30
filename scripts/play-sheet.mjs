// A Character's State Machines played in Node through scripted inputs, group by group, measured and drawn: which states
// each group fires in turn and whether it returns where it started, the feet's slide while planted, the largest jolt
// of any joint, and a contact sheet of each group in a page of Aya's dev server (pose-sheet.html).
// Usage: node --import ./scripts/node-vite.mjs scripts/play-sheet.mjs <project> <spec.json> <out folder> [--numbers]
// The spec: { character, model, level (else the park), groups: [{ label, start, steps: [[seconds, { actions, velocity: [x, z] }]], returns }] }:
// each group from standing (or `start`, steps played first and not drawn), each step its inputs held for its seconds,
// an action pressed on the step it starts; `returns` the state each layer should be in at the end.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot, readProject } from '../server/blocks.js';
import { setupOf } from './recordings.mjs';
import { ownBody, skeletonOf } from '../src/models/body.js';
import { realBrowser, ayaUrl } from './browser.mjs';

const [PROJECT, SPEC, OUT = '.', NUMBERS] = process.argv.slice(2), DT = 1 / 30, SHOTS = 12;
const spec = JSON.parse(readFileSync(SPEC, 'utf8')), data = readProject(projectRoot(PROJECT));
mkdirSync(OUT, { recursive: true });
const setup = await setupOf({ version: 'play', data }, `character:${spec.character}`, spec.level ?? 'park'), { world } = setup;
const skeleton = setup.doc.skeletons[skeletonOf(ownBody(setup.block, setup.doc), setup.doc)], foot = /^((foot|ball)_[lr]|DEF-(foot|toe)\.[LR])$/;

function played(group) {
  const where = [0, 0, 0], character = setup.make(where, 0), frames = [], steps = [...(group.start ?? []).map((s) => [...s, true]), ...group.steps];
  for (const [seconds, asked, hidden] of steps) {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      const actions = Object.fromEntries(Object.entries(asked.actions ?? {}).filter(([, v]) => v !== 'press' || t === 0).map(([k, v]) => [k, v === 'press' ? 1 : v]));
      const f = character.update(DT, { intent: { velocity: asked.velocity ?? [0, 0], style: {}, actions }, world });
      f.root.delta.forEach((v, k) => (where[k] += v));
      const seen = character.inspect();
      if (!hidden) frames.push({ pose: Array.from(f.pose), at: [...where], heading: f.root.heading, props: f.props ?? [], contacts: f.contacts ?? {}, hands: null, joints: seen.joints.map((j) => [...j]), states: seen.states });
    }
  }
  return frames;
}

// (the states each layer passes through, in turn; the feet's slide while planted, the median speed of a foot within
// PLANTED m of the ground under it and slower than STANCE m/s, its contact phase, m/s; the largest jolt, m/s^2 change a
// frame, and the largest of the bones that are not leaves)
const PLANTED = 0.03, STANCE = 0.5;
function measured(frames, names) {
  const layers = Object.keys(frames[0].states), path = Object.fromEntries(layers.map((l) => [l, frames.map((f) => f.states[l]).filter((s, i, all) => s !== all[i - 1])]));
  const feet = names.flatMap((n, i) => (foot.test(n) ? [i] : [])), floor = Math.min(...frames.flatMap((f) => feet.map((i) => f.joints[i][1])));
  const planted = [];
  let jolt = 0, at = 0, joint = 0, solid = 0;
  frames.forEach((f, k) => {
    if (k < 1) return;
    const clear = (n, i) => frames[n].joints[i][1] - (world.ground(frames[n].joints[i][0], frames[n].joints[i][2]) ?? 0);
    for (const i of feet) { const v = Math.hypot(f.joints[i][0] - frames[k - 1].joints[i][0], f.joints[i][2] - frames[k - 1].joints[i][2]) / DT; if (clear(k, i) < PLANTED && clear(k - 1, i) < PLANTED && v < STANCE) planted.push(v); }
    if (k < 3) return;
    const accel = (j, n) => [0, 1, 2].map((c) => (frames[n].joints[j][c] - 2 * frames[n - 1].joints[j][c] + frames[n - 2].joints[j][c]) / DT / DT);
    for (let j = 0; j < names.length; j++) { const d = Math.hypot(...accel(j, k).map((v, c) => v - accel(j, k - 1)[c])); if (d > jolt) { jolt = d; at = k; joint = j; } if (!names[j].endsWith('_leaf')) solid = Math.max(solid, d); }
  });
  const slide = planted.sort((a, b) => a - b)[planted.length >> 1] ?? 0;
  return { path, slide, jolt, joltAt: at * DT, joltState: frames[at]?.states, joltJoint: names[joint], solid, lowest: floor };
}

const groups = spec.groups.map((g) => ({ ...g, frames: played(g) }));
const names = (await import('../src/motion/skeleton.js')).motionSkeleton(skeleton).names, pelvis = names[0];
for (const g of groups) {
  const m = measured(g.frames, names), end = g.frames.at(-1).states, ok = Object.entries(g.returns ?? {}).every(([l, s]) => end[l] === s);
  console.log(`${g.label}: ${Object.entries(m.path).map(([l, p]) => `${l} ${p.join(' > ')}`).join('; ')} | ${ok ? 'returns' : `ENDS ${JSON.stringify(end)}`} | slide ${m.slide.toFixed(2)} m/s | lowest foot ${(m.lowest * 100).toFixed(1)} cm | jolt ${m.jolt.toFixed(0)} (${m.joltJoint}), ${m.solid.toFixed(0)} without leaves, at ${m.joltAt.toFixed(2)} s ${JSON.stringify(m.joltState)}`);
}

if (NUMBERS) process.exit(0);
const { browser, page } = await realBrowser({ headless: true, size: [1940, 1200], viewport: { width: 1920, height: 1080 } });
try {
  await page.goto(`${ayaUrl()}/scripts/pose-sheet.html?model=${encodeURIComponent(spec.model)}`); await page.waitForFunction(() => window.poseReady, null, { timeout: 120000 });
  await page.evaluate((block) => window.poseOn(block), skeleton);
  if (spec.level?.boxes) await page.evaluate((boxes) => window.poseLevel(boxes), spec.level.boxes);
  for (const g of groups) {
    const every = Math.max(1, Math.floor(g.frames.length / SHOTS)), picked = g.frames.filter((_, k) => k % every === 0).slice(0, SHOTS);
    const cells = picked.map((f, k) => ({ ...f, label: `${(k * every * DT).toFixed(1)} s ${Object.values(f.states).join(', ')}`, placed: f.joints, look: [0, 0, 1], around: spec.around ?? 70, focus: pelvis, distance: 3.6, ahead: 0 }));
    const shots = await page.evaluate((frames) => window.poseShots(frames), cells);
    await page.evaluate(([s, columns, title]) => window.poseGrid(s, columns, title), [shots, 6, `${spec.character} (${spec.model}): ${g.label}`]);
    const file = join(OUT, `${spec.character}-${g.label.replace(/\W+/g, '-')}.png`);
    await page.locator('#out').screenshot({ path: file }); console.log(file);
  }
} finally { await browser.close(); }
process.exit(0);
