// The trunk of people, from MakeHuman's average young man and woman (CC0), as src/geometry/aya/trunk-people.js keeps it: by
// height under the shoulder joints, how far its front and back lie from the joints' line at each of ACROSS, and half its breadth,
// all in shares of the body's height. Usage: node --import ./scripts/node-vite.mjs scripts/aya-trunk.mjs
import { writeFileSync } from 'node:fs';
import { person } from './makehuman.mjs';
import { ACROSS, DOWN } from '../src/geometry/aya/trunk.js';

const TRUNK = /Spine|Hips|Shoulder$/, out = {};
for (const [who, mix] of [['man', { male: { young: 1 } }], ['woman', { female: { young: 1 } }]]) {
  const { meshes, skeleton } = await person(mix), joint = skeleton.at[skeleton.names.findIndex((n) => n.endsWith('LeftArm'))], heights = meshes.flatMap((m) => Array.from(m.positions).filter((_, i) => i % 3 === 1)), low = heights.reduce((a, b) => Math.min(a, b)), H = heights.reduce((a, b) => Math.max(a, b)) - low;
  const faces = [], places = [];
  for (const m of meshes) {
    const per = m.weights.length / (m.positions.length / 3), at = (v) => [0, 1, 2].map((e) => (m.positions[3 * v + e] - joint[e] * (e > 0)) / H), own = (v) => { let s = 0; for (let e = 0; e < per; e++) if (TRUNK.test(skeleton.names[m.joints[per * v + e]] ?? '')) s += m.weights[per * v + e]; return s; };
    for (let t = 0; t < m.indices.length; t += 3) { const f = [0, 1, 2].map((e) => m.indices[t + e]); if (f.every((v) => own(v) > 0.6)) faces.push(f.map(at)); }
    for (let v = 0; v < m.positions.length / 3; v++) if (own(v) > 0.6) places.push(at(v));
  }
  const meets = (x, y) => faces.flatMap(([a, b, c]) => { const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(d) < 1e-12) return []; const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d, v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d; return u >= 0 && v >= 0 && u + v <= 1 ? [a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])] : []; });
  const round = (v) => (Number.isFinite(v) ? +v.toFixed(4) : null), rows = (pick) => ACROSS.map((x) => DOWN.map((d) => round(pick(...meets(x, -d)))));
  out[who] = { front: rows((...z) => (z.length ? Math.max(...z) : NaN)), back: rows((...z) => (z.length ? Math.min(...z) : NaN)), half: DOWN.map((d) => round(Math.max(...places.filter((p) => Math.abs(p[1] + d) < 0.008).map((p) => p[0])))) };
}
writeFileSync(new URL('../src/geometry/aya/trunk-people.js', import.meta.url), `// SPDX-License-Identifier: CC0-1.0\n// (written by scripts/aya-trunk.mjs from MakeHuman's average people)\nexport const PEOPLE = ${JSON.stringify(out)};\n`);
console.log(Object.entries(out).map(([k, v]) => `${k}: half breadth ${v.half.join(' ')}`).join('\n'));
