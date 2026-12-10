// What every engine's World answers on the same level, in the game API's axes: the contract's asserts and a seeded batch of queries whose answers are compared with the reference's (level.js). An engine
// that cannot run JS answers the batch (queries) and is compared on that alone.
export const LEDGE = { name: 'ledge 1.2', x: 0, z: 4, width: 2, depth: 8, height: 1.2, yaw: 0, tags: ['ledge', 'mantle'] };
export const TURNED = { name: 'crate turned', x: -4, z: 1, width: 1, depth: 0.6, height: 0.8, yaw: 0.6, tags: ['vault'] };
export const LEVEL = { boxes: [LEDGE, TURNED] };
// props a Character lays (shapes.js laidProps): a rock, a tipped target, a ring and a turned crate
const tipped = (a, axis) => [Math.cos(a / 2), ...axis.map((v) => v * Math.sin(a / 2))];
const prop = (id, asset, at, scale, tags, rotation = [1, 0, 0, 0], data = null) => ({ id, name: id, tags, data, shape: SHAPES[asset], at, rotation, scale });
export const PROPS = [prop('Rock 1', 'sphere', [-3, 0.5, 2], [1, 1, 1], ['item', 'rock']), prop('Gold', 'cylinder', [3, 1, 5], [1, 0.2, 1], ['target'], tipped(1, [1, 0, 0.3].map((v) => v / Math.hypot(1, 0.3))), { points: 10 }),
  prop('Ring', 'torus', [-2, 1, 6], [2, 2, 2], ['ring']), prop('Crate', 'box', [4, 0.4, -2], [1, 0.8, 0.6], ['item', 'crate'], tipped(0.5, [0, 1, 0]))];

import { SHAPES } from '../../src/motion/shapes.js';

const near = (a, b, e = 1e-6) => a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < e);

export function conform(world, assert) {
  assert.equal(+world.ground(0, 4).toFixed(6), 1.2);
  assert.equal(+world.ground(5, 4).toFixed(6), 0);
  const hit = world.ray([0, 0.5, -2], [0, 0, 1], 5);
  assert.ok(near(hit.at, [0, 0.5, 0]) && near(hit.normal, [0, 0, -1])); assert.deepEqual(hit.tags, ['ledge', 'mantle']);
  assert.equal(world.ray([3, 0.5, -2], [0, 0, 1], 5), null);
  assert.equal(world.ray([1.2, 0.5, -2], [0, 0, 1], 5), null);
  assert.ok(world.sweep(0.3, [1.2, 0.5, -2], [1.2, 0.5, 3]));
  const mark = world.markup([0, 0, -1], 1.5).find((m) => m.tags.includes('ledge'));
  assert.ok(near(mark.at, [0, 0, 0])); assert.deepEqual(mark.tags, ['ledge', 'mantle']);
  assert.equal(world.markup([0, 0, -3], 1.5).filter((m) => m.tags.includes('ledge')).length, 0);
  const [top, back] = [world.surface(0, 4), world.surface(0.5, 7)];
  assert.ok(Math.abs(top.height - 1.2) < 1e-6 && top.id === back.id); assert.deepEqual(top.tags, ['ledge', 'mantle']); assert.deepEqual(world.surface(5, 4).tags, ['ground']);
  const into = world.overlap([0, 0.5, 0.005], [0, 0.9, 0.005], 0.1);
  assert.ok(Math.abs(into.depth - 0.105) < 1e-6 && into.into === 'ledge 1.2' && near(into.normal, [0, 0, -1]));
  assert.ok(near(world.overlap([0, 1.25, 2], [0, 1.25, 3], 0.1).normal, [0, 1, 0])); assert.equal(world.overlap([0, 0.5, -0.3], [0, 0.9, -0.3], 0.1), null);
  const crate = { at: [0, 0.2, -1], yaw: 0, size: [0.7, 0.4, 0.45] };
  assert.equal(world.overlap([0, 0.1, -1], [0, 0.3, -1], 0.05, { crate }).into, 'crate');
  world.props(PROPS);
  const rock = world.ray([-3, 0.5, -2], [0, 0, 1], 5);
  assert.deepEqual(rock.tags, ['item', 'rock']); assert.ok(rock.normal[2] < -0.9 && Math.abs(rock.at[2] - 1.5) < 0.02);
  assert.deepEqual(world.ray([3, 3, 5], [0, -1, 0], 5).data, { points: 10 });
  assert.equal(world.ground(-3, 2), 1);
  assert.ok(world.markup([-3, 0, 0.5], 2).some((m) => m.name === 'Rock 1' && near(m.centre, [-3, 0.5, 2])));
  assert.equal(world.overlap([-3, 0.2, 1.4], [-3, 0.8, 1.4], 0.2).into, 'Rock 1');
  world.props([]);
  assert.equal(world.ray([-3, 0.5, -2], [0, 0, 1], 5), null);
}

// a seeded batch of queries over the level: [name, ...args]; points over the region's x and z, `y` m over its ground
export function queries(n = 200, seed = 7, { x = [-6, 6], z = [-4, 8], y = [0, 2], ground = () => 0 } = {}) {
  let s = seed; const r = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  const within = ([lo, hi]) => lo + r() * (hi - lo), spot = () => [within(x), within(z)];
  const point = () => { const [a, b, c] = [within(x), within(y), within(z)]; return [a, ground(a, c) + b, c]; }, dir = () => { const d = [r() - 0.5, r() - 0.7, r() - 0.5], l = Math.hypot(...d); return d.map((v) => v / l); };
  return [['props', PROPS], ...PROPS.flatMap(aimed), ...Array.from({ length: n }, (_, i) => [
    () => ['ground', ...spot()], () => ['surface', ...spot()], () => ['ray', point(), dir(), 8],
    () => ['sweep', 0.1 + r() * 0.3, point(), point()], () => ['markup', point(), 0.5 + r() * 1.5], () => ['overlap', point(), point(), 0.05 + r() * 0.2],
  ][i % 6]())];
}
// rays at a prop from around it, a little off its centre, and the ground over it
const aimed = ({ at: [x, y, z] }) => [[-2, 1, -2], [2.5, 0.3, 0.5], [0.4, 3, 0.2], [-0.5, -0.2, 2.5]].map((o, k) => {
  const to = [x + 0.07 * k + 0.031, y + 0.05, z - 0.04 * k + 0.017], from = o.map((v, i) => [x, y, z][i] + v), d = to.map((v, i) => v - from[i]), l = Math.hypot(...d);
  return ['ray', from, d.map((v) => v / l), 6];
}).concat([['ground', x + 0.1, z + 0.05], ['surface', x - 0.05, z]]);
// (markup's order is the scene's own: answers list it by name, then by where its centre is)
const order = (m) => `${m.name} ${m.centre.map((v) => v.toFixed(3)).join(' ')}`;
const byName = (list) => [...list].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b)));
export const answer = (world, batch) => batch.map(([name, ...args]) => (name === 'markup' ? byName(world.markup(...args)) : world[name](...args) ?? null));
export const sorted = (batch, answers) => answers.map((a, i) => (batch[i][0] === 'markup' ? byName(a) : a));

// two answers alike: numbers within `e`, tags and names equal, ids and frames left out (each scene names its own)
export function alike(a, b, e = 1e-4) {
  if (a === null || b === null || typeof a !== 'object') return typeof a === 'number' ? Math.abs(a - b) < e : a === b;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, k) => alike(v, b[k], e));
  return Object.keys(a).filter((k) => k !== 'id' && k !== 'frame').every((k) => alike(a[k], b[k], e));
}
