// The archer project's actions played in Node, no part of her body passing through another (the self check): drawing
// and loosing (aim held, fire pressed), letting down (aim let go), ahead and with the aim far round so she steps round
// on the spot; tapping aim, which reaches for an
// arrow and puts it back; letting go as the arrow is drawn out of the quiver, when it goes back; and picking up an arrow
// stuck in the ground, its hand on the shaft, and shooting it, or putting it back, one or two. Drawn and through the
// loose's follow-through,
// the string hand and forearm rest against her jaw and neck by design. Seated on the park's bench she shoots ahead, but
// not behind her: she will not draw there, and drawn as the aim swings round behind, she lets down without loosing.
// Each frame is held to Default's own pose under the same Intent, facing where she does (her Character without the
// archer's nodes), so what Default's moves already do, a sit's hands on the thighs, a turn's feet past each other, is
// not counted against the archer.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { setupOf } from './recordings.mjs';
import { readCollection } from '../server/blocks.js';
import { SETTINGS } from '../src/timeline/versions.js';
import { checks } from '../src/checks/registry.js';
import '../src/checks/index.js';
import { rigFromGltf, detectSkeleton } from '../src/motion/skeleton.js';
import { bindRetarget } from '../src/motion/skeleton-retarget.js';
import { worldPose } from '../src/motion/runtimes/pipeline.js';
import { toEngine } from '../src/motion/handedness.js';

// (DRAWN s held before the anchor, taking an arrow from the quiver, FROM_HAND nocking the one in hand; LOOSED s after
// letting go the hand follows through along the jaw)
const ROOT = fileURLToPath(new URL('../projects/archer', import.meta.url)), STEP = 1 / 60, LIMIT = 0.03, ANCHOR = 0.07, DRAWN = 0.9, FROM_HAND = 0.5, LOOSED = 0.6;
const data = Object.fromEntries(SETTINGS.map((c) => [c, readCollection(c, ROOT)]).filter(([, v]) => v && Object.keys(v).length));
// (her Character, and Default's: the same without the archer's nodes, in a level)
const { layers } = data.characters.archer, own = layers.findIndex((l) => l.name === 'Fire');
const PLAIN = { ...data, characters: { archer: { ...data.characters.archer, layers: layers.slice(0, own) } } };
const setupsIn = async (level) => [await setupOf({ version: 'test', data }, 'character:archer', level), await setupOf({ version: 'test', data: PLAIN }, 'character:archer', level)];
const [setup, plain] = await setupsIn('park'), { model } = setup;
// (an arrow stuck upright 1.1 m ahead of her, as the Arrow Item has it)
// (and two, the second beside it)
const arrowAt = (x, k) => ({ name: `arrow ${k + 1}`, item: 'arrow', x, z: 1.1, size: data.items.arrow.size });
const ARROW = { world: 'level', boxes: [], items: [arrowAt(0, 0)] }, ARROWS = { ...ARROW, items: [0, 0.4].map(arrowAt) };
const self = checks.get('self'), read = self.read(self.settings.parse({})), skeleton = { names: model.skeleton.names, parents: model.skeleton.parents };
const ahead = { from: [0, 2.2, -3], dir: [0, -0.148, 0.989] };
// (the bench, sat on facing -z; the view `turned` rad round from ahead of her, swinging at `swing` rad/s once she draws)
const BENCH = { at: [2.2, 0, -2.51], heading: -0.068 };
const seatedView = (turned, swing = 0) => (t) => { const a = Math.PI + turned + swing * Math.max(0, t - 6); return { from: [2.5, 1.6, -0.5], dir: [Math.sin(a), 0.05, Math.cos(a)] }; };
// (each: where she starts, the view at a time, [seconds, what the Intent asks], the arrows loosed; DRAWING s held takes an
// arrow from the quiver, draws it and holds a little)
const DRAWING = 2.6;
const round = (deg) => { const a = deg * Math.PI / 180; return () => ({ from: [-3 * Math.sin(a), 2.2, -3 * Math.cos(a)], dir: [0.989 * Math.sin(a), -0.148, 0.989 * Math.cos(a)] }); };
// (aim held for a span, `shot`: fire pressed on its last step)
const AIM = { actions: { aim: 1 } }, SHOT = { ...AIM, shoot: true };
const stand = (presses, looses, view = () => ahead) => ({ start: { at: [0, 0, 0], heading: 0 }, view, presses: presses.map(([s, aim]) => [s, aim === 2 ? SHOT : aim ? AIM : {}]), looses });
const USE = { actions: { use: 1 }, action: 'use', offer: 'pick' };
const sit = (view, looses) => ({ start: BENCH, view, presses: [[0.9, {}], [STEP, { actions: { use: 1 }, action: 'use', offer: 'sit' }], [4, {}], [DRAWING, SHOT], [2, {}]], looses });
const ACTIONS = {
  'draw and loose': stand([[1, 0], [DRAWING, 2], [2.5, 0]], 1),
  'draw and let down': stand([[1, 0], [DRAWING, 1], [2.5, 0]], 0),
  'tap aim twice': stand([[1, 0], [0.25, 1], [2, 0], [0.25, 1], [2, 0]], 0),
  'let go drawing it out of the quiver': stand([[1, 0], [1, 1], [2, 0]], 0),
  'let go as it leaves the quiver': stand([[1, 0], [1.25, 1], [2, 0]], 0),
  'drawn turned far round, stepping': stand([[1, 0], [DRAWING + 0.5, 2], [2.5, 0]], 1, round(120)),
  'picking up an arrow and shooting it': { ...stand([[0.5, 0]], 1), level: ARROW, drawn: FROM_HAND, presses: [[0.5, {}], [STEP, USE], [3.5, {}], [DRAWING, SHOT], [2, {}]] },
  'picking up an arrow and putting it back': { ...stand([[0.5, 0]], 0), level: ARROW, presses: [[0.5, {}], [STEP, USE], [6, {}]] },
  'putting back a second': { ...stand([[0.5, 0]], 0, round(-45)), level: ARROWS, presses: [[0.5, {}], [STEP, USE], [9, {}], [STEP, USE], [10, {}]] },
  'seated, shot ahead': sit(seatedView(0), 1),
  'seated, aimed behind': sit(seatedView(Math.PI), 0),
  'seated, swung round behind while drawn': sit(seatedView(0, Math.PI), 0),
  'seated, swung round the other way': sit(seatedView(0, -2 * Math.PI), 0),
};

for (const [name, { start, view, presses, looses, level, drawn: anchored = DRAWN }] of Object.entries(ACTIONS)) {
  const [made, unmade] = level ? await setupsIn(level) : [setup, plain], { world } = made;
  const character = made.make(start.at, start.heading), base = unmade.make(start.at, start.heading);
  const through = (c) => read({ skeleton, joints: c.inspect().joints }).through;
  let t = 0, held = 0, free = Infinity, loosed = 0;
  for (const [span, asked] of presses) for (let s = 0; s < span; s += STEP) {
    const drawn = held > anchored || (free < LOOSED && held === 0);
    if (asked.actions?.aim) held += STEP; else { free = held > anchored ? 0 : free + STEP; held = 0; }
    const last = s + STEP >= span - 1e-9, actions = asked.shoot && last ? { ...asked.actions, fire: 1 } : asked.actions ?? {};
    const intent = { velocity: [0, 0], style: {}, camera: view(t), ...asked, actions }, { events = [] } = character.update(STEP, { intent, world }); t += STEP;
    base.update(STEP, { intent: { ...intent, facing: character.inspect().facing ?? undefined }, world });
    const already = Object.fromEntries(through(base).map((p) => [`${p.part}|${p.into}`, p.depth]));
    loosed += events.filter((e) => e.kind === 'output' && e.name === 'loose').length;
    for (const p of through(character)) {
      const pair = (a, b) => [p.part, p.into].some((x) => a.test(x)) && [p.part, p.into].some((x) => b.test(x));
      const allowed = Math.max(drawn && pair(/^(head|torso)$/, /^right (hand|forearm)$/) ? ANCHOR : LIMIT, (already[`${p.part}|${p.into}`] ?? 0) + LIMIT / 3);
      assert.ok(p.depth <= allowed, `${name}: ${p.part} ${(p.depth * 100).toFixed(1)} cm into ${p.into} at ${t.toFixed(2)} s`);
    }
  }
  assert.equal(loosed, looses, `${name}: ${loosed} arrows loosed, not ${looses}`);
  console.log(`ok ${name}: nothing through her body, ${looses} loosed`);
}

// Drawn as Akai, whose legs and arms are longer than the motion's: at full draw the arrow's tip, as her model draws it
// on her bow hand, is where her nodes place it, and the arc a loosed arrow flies starts there.
{
  const akai = detectSkeleton(rigFromGltf(new Uint8Array(readFileSync(new URL('../public/models/Akai.glb', import.meta.url)))), 'akai');
  const drawnData = { ...data, settings: { project: { model: 'akai' } }, skeletons: { akai } };
  const made = await setupOf({ version: 'test', data: drawnData }, 'character:archer', 'park'), character = made.make([0, 0, 0], 0);
  const host = bindRetarget(akai, model.skeleton), fresh = bindRetarget(akai, model.skeleton), wrist = model.skeleton.names.indexOf('LeftWrist'), at = [0, 0, 0];
  const gap = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
  let shown = null;
  for (const [span, aim] of [[1, 0], [DRAWING, 1]]) for (let s = 0; s < span; s += STEP) {
    const frame = character.update(STEP, { intent: { velocity: [0, 0], style: {}, camera: ahead, actions: aim ? { aim: 1 } : {} }, world: made.world });
    frame.root.delta.forEach((d, k) => (at[k] += d));
    const world = worldPose(model.skeleton, frame.pose, at, frame.root.heading), drawnWrist = host.pose(world, { ground: made.world.ground, contacts: frame.contacts ?? {}, dt: STEP }).joints[host.mapped[wrist]];
    shown = { world, drawnWrist };
  }
  // (the tip is held by the bow hand: drawn, it moves with the hand as the model has it rather than as the graph read it)
  const fed = character.fed(), tip = toEngine(fed['Bow Drawn.tip']), arc = toEngine(fed['Arc.points'][0]), read = fresh.drawn(shown.world, { ground: made.world.ground })[wrist];
  const drawnTip = tip.map((v, k) => v + shown.drawnWrist[k] - read[k]), motion = shown.world.joints[wrist];
  assert.ok(gap(drawnTip, tip) < 0.01, `drawn as Akai, the arrow's tip ${(gap(drawnTip, tip) * 100).toFixed(1)} cm from where her nodes place it`);
  assert.ok(gap(arc, drawnTip) < 0.01, `drawn as Akai, the arc starts ${(gap(arc, drawnTip) * 100).toFixed(1)} cm from the drawn tip`);
  console.log(`ok drawn as Akai: the tip ${(gap(drawnTip, tip) * 1000).toFixed(1)} mm from where her nodes place it, the arc's start ${(gap(arc, drawnTip) * 1000).toFixed(1)} mm (the motion's bow hand is ${(gap(motion, shown.drawnWrist) * 100).toFixed(1)} cm from the drawn one)`);
}
