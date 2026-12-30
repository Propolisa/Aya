// node src/motion/sensed-ground.test.mjs: slopes are kept however steep, steps stay steps
import assert from 'node:assert/strict';
import { sensedGround } from './contracts.js';

const asksOf = (land) => { let asks = 0, off = 0; const { at } = sensedGround((x, z) => (asks++, land(x, z)), () => 0); for (let k = 0; k < 4000; k++) { const x = (k * 0.618034) % 1, z = (k * 0.414214) % 1; off = Math.max(off, Math.abs(at(x, z) - land(x, z))); } return { asks, off }; };
for (const steep of [0.3, 1, 1.7]) { const { asks, off } = asksOf((x, z) => steep * (0.8 * x + 0.6 * z)); assert.ok(asks < 1000 && off < 1e-9, `a slope of ${steep} kept: ${asks} asked, ${off} off`); }
for (const high of [0.04, 0.08, 0.2, 1]) for (const [a, b] of [[1, 0], [0, 1], [0.8, 0.6]]) { const { off } = asksOf((x, z) => (a * x + b * z > 0.4321 ? high : 0)); assert.ok(off < 1e-9, `a step of ${high} stays one: ${off} off`); }
// ground that moves is asked again after a while, ground that stands still only once it is said to be another
{ let asks = 0, high = 0, t = 0, still = 0; const { at } = sensedGround(() => (asks++, high), () => t, () => still), after = (s) => { t += s; const was = asks, h = at(0.31, 0.42); return [h, asks - was]; }; after(0); high = 1; assert.deepEqual(after(0.1), [0, 0]); assert.equal(after(1)[0], 1); still = 1; after(0); high = 2; assert.deepEqual(after(100), [1, 0]); still = 2; assert.equal(after(0)[0], 2); }
console.log('sensed ground: ok');
