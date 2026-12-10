// The standard scenarios: a few seconds each on a fixed level, in the game API's axes, asked as a player's input asks
// (input/intent.js): velocity, the styles and actions held, the action pressed and the view's ray. packages.js names
// the ones that fit each package.
import { LEVEL } from './world-conformance.js';

const view = { from: [0, 1.6, -3], dir: [0, -0.2, 1] }, walk = { velocity: [0, 1.4], camera: view }, run = { velocity: [3.5, 0], camera: view }, still = { velocity: [0, 0], camera: view };
const go = (velocity) => ({ velocity, camera: view });
const press = (intent, action) => ({ ...intent, action, actions: { ...intent.actions, [action]: 1 } });
// (actions held, as intentOf holds them: freerun and sneak also as styles)
const hold = (intent, ...actions) => ({ ...intent, actions: { ...intent.actions, ...Object.fromEntries(actions.map((a) => [a, 1])) },
  style: { ...intent.style, ...Object.fromEntries(actions.filter((a) => a === 'freerun' || a === 'sneak').map((a) => [a, 1])) } });
const steps = (...list) => list.map(([frames, intent]) => ({ frames, intent }));
// (an action held for `frames`, then let go)
const tap = (intent, action, frames = 2) => [frames, press(intent, action)];
const box = (name, x, z, width, depth, height, tags = []) => ({ name, x, z, width, depth, height, yaw: 0, tags });
// (the park's 0.8 m block of its staircase of blocks, scenes/park.js)
const BLOCK = { boxes: [box('block 0.8', 7.4, 4, 1.4, 3, 0.8)] };
export const LEVELS = {
  flat: { boxes: [] }, ledge: LEVEL, block: BLOCK,
  // (two 1 m platforms along +z, 1.5 m apart)
  gap: { boxes: [box('near', 0, 2, 3, 5, 1), box('far', 0, 8, 3, 5, 1)] },
  // (a 3 m wall across +z, 3 m ahead)
  wall: { boxes: [box('wall', 0, 3.2, 6, 0.4, 3)] },
  // (a 0.8 m barrier 0.3 m deep, 3 m ahead, to vault)
  barrier: { boxes: [box('barrier', 0, 3, 3, 0.3, 0.8, ['vault'])] },
};
const fast = go([0, 3.5]), back = go([0, -3.5]);
const guard = hold(still, 'facing'), aim = hold(still, 'aim'), shot = hold(aim, 'fire');
export const SCENARIOS = {
  'walk-turn-stop': { level: 'flat', steps: [{ frames: 45, intent: walk }, { frames: 45, intent: run }, { frames: 30, intent: still }] },
  jump: { level: 'flat', steps: [{ frames: 20, intent: walk }, { frames: 2, intent: press(walk, 'jump') }, { frames: 50, intent: walk }] },
  // (runs +z at 3 m/s from in front of the block, jumps at 1.1 s and lands on it)
  'jump-onto-block': { level: 'block', start: [7.4, -0.3], heading: 0, steps: [{ frames: 33, intent: { velocity: [0, 3], camera: view } },
    { frames: 2, intent: press({ velocity: [0, 3], camera: view }, 'jump') }, { frames: 30, intent: { velocity: [0, 3], camera: view } }, { frames: 25, intent: still }] },
  // (the Upper Body, masked from the chest, jabs and crosses over a walk)
  attack: { level: 'flat', steps: [{ frames: 15, intent: walk }, { frames: 2, intent: press(walk, 'attack') }, { frames: 20, intent: walk },
    { frames: 2, intent: press(walk, 'attack') }, { frames: 30, intent: walk }] },
  // (runs +z at 3 m/s at the park's 0.8 m block, freerun held: a Character that freeruns climbs onto it)
  'freerun-climb': { level: 'block', start: [7.4, 0.3], heading: 0, steps: [{ frames: 75, intent: { velocity: [0, 3], camera: view, actions: { freerun: 1 } } }, { frames: 25, intent: still }] },
  'run-at-ledge': { level: 'ledge', steps: [{ frames: 90, intent: { velocity: [0, 3.5], camera: view } }, { frames: 30, intent: still }] },
  // (on Aya's levels as exported to GLB, scenes/scenes.mjs, by `scene` in place of `level`: the park's 10 degree ramp, its
  // staircase of 15 cm risers, the 1.2 m block at the stairs' top run off, a 0.5 m barrier run into and its rolling
  // terrain run across, park.js)
  'park-ramp': { scene: 'park', start: [-2.25, 1], heading: 0, steps: [{ frames: 150, intent: walk }, { frames: 20, intent: still }] },
  'park-stairs': { scene: 'park', start: [2.25, 2.5], heading: 0, steps: [{ frames: 150, intent: walk }, { frames: 20, intent: still }] },
  'park-ledge': { scene: 'park', start: [2.25, 7.0], heading: 0, steps: [{ frames: 45, intent: go([0, 3.5]) }, { frames: 30, intent: still }] },
  'park-barrier': { scene: 'park', start: [-6, 3], heading: 0, steps: [{ frames: 60, intent: go([0, 3.5]) }, { frames: 20, intent: still }] },
  'park-hills': { scene: 'park', start: [20, -30], heading: 0, steps: [{ frames: 120, intent: go([2.5, 2.5]) }, { frames: 20, intent: still }] },

  // Default's own: a run turned back on itself and sharply aside, a jump off a running footfall, a gap leapt, a wall run
  // into, and standing idle
  'run-back': { level: 'flat', steps: steps([40, fast], [35, back], [25, go([3.5, 0])], [25, go([-3.5, 0.5])], [20, still]) },
  'jump-running': { level: 'flat', steps: steps([30, fast], tap(fast, 'jump'), [45, fast], [15, still]) },
  'leap-gap': { level: 'gap', start: [0, 0.5], heading: 0, steps: steps([60, hold(fast, 'freerun')], [25, still]) },
  'run-at-wall': { level: 'wall', steps: steps([50, fast], [25, go([3.5, 1])], [20, still]) },
  idle: { level: 'flat', steps: steps([150, still]) },
  // (freerun held through the town's east yard, town.js: its three rails hurdled, the loading dock mantled and the
  // rooftops north of it leapt to, 1.5 m then 2 m across)
  'town-yard': { scene: 'town', start: [14, -4], heading: 0, steps: steps([240, hold(fast, 'freerun')], [30, still]) },

  // Action Pack's own: actions off the wheel (dance, throw an item, chop with a tool, sit), the sword's combo and the
  // shield raised, bashed with and dashed from, and a barrier vaulted
  wheel: { level: 'flat', steps: steps([10, still], tap(still, 'dance'), [40, still], tap(still, 'dance'), [10, still], [15, hold(still, 'item')], [35, still],
    [20, hold(still, 'tool')], [25, still], tap(still, 'sit'), [40, still]) },
  'sword-shield': { level: 'flat', steps: steps([10, still], tap(still, 'heavy'), [12, still], tap(still, 'heavy'), [12, still], tap(still, 'heavy'), [30, still],
    [75, guard], tap(guard, 'attack'), [25, guard], tap(guard, 'down'), [25, guard], [20, still]) },
  vault: { level: 'barrier', steps: steps([50, hold(fast, 'freerun')], [20, still]) },
  // (the park's two barriers beside the start vaulted, then the sword's combo, the shield raised and bashed with, and a dance)
  'park-actions': { scene: 'park', start: [-6, 0], heading: 0, steps: steps([110, hold(fast, 'freerun')], [15, still], tap(still, 'heavy'), [12, still],
    tap(still, 'heavy'), [12, still], tap(still, 'heavy'), [25, still], [30, guard], tap(guard, 'attack'), [25, guard], [10, still], tap(still, 'dance'), [60, still]) },

  // the Archer's own: an arrow drawn, aimed and loosed standing, then walking while aimed, and a stone picked up and thrown
  shoot: { level: 'flat', steps: steps([10, still], [80, aim], [2, shot], [25, aim], [20, still]) },
  'walk-aimed': { level: 'flat', steps: steps([20, walk], [80, hold(walk, 'aim')], [2, hold(walk, 'aim', 'fire')], [30, hold(go([1.2, 0]), 'aim')], [15, still]) },
  // (her stones lie in an arc to her left, rocks.js, the first 2 m off at 0.6 rad round from ahead: she walks to it, asks
  // to pick it up, then draws and looses among them)
  stones: { level: 'flat', steps: steps([50, go([0.66, 0.96])], [3, { ...press(still, 'use'), offer: 'pick' }], [40, still], [40, aim], [2, shot], [30, still]) },
};
