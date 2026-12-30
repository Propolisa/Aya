// SPDX-License-Identifier: CC0-1.0
// A small picture of a scene in clay, drawn on the CPU from its distances: what a preset or a slider does, seen on the very
// character it is for.
import { compile, distanceOf } from '@propolisa/sdf';
import { shapesOf } from './settle.js';
import { add, cross, dot, norm, scale } from './vec.js';

const NEAR = 4e-4, BLOCK = 8, CLAY = [226, 204, 190], SUIT = [62, 66, 78], IRIS = [92, 62, 44], WHITE = [236, 233, 226], GUM = [196, 112, 108], LIGHT = norm([-0.45, 0.55, 0.75]), FILL = norm([0.8, 0.1, 0.5]);
/** { width, height, data } RGBA, clear where nothing is: looking at `at`, `tall` high, from `turn` radians off straight ahead, in a frame { right, up, forward }; the shapes `dressed` names in
 * plain clothes */
export function portrait(scene, { at, tall, frame, turn = 0, width = 96, height = 96, dressed = null }) {
  const every = shapesOf(scene), nearest = (about) => { const some = every.filter(about); return some.length ? distanceOf(compile({ op: 'opUnion', args: {}, material: {}, modifiers: [], children: some })) : () => Infinity; }, solid = (n) => !/Opening|Socket|Cavity|Nostril|Bowl|Philtrum/.test(n.name ?? ''), iris = nearest((n) => /Cornea/.test(n.name)), white = nearest((n) => /Eye$|Teeth$/.test(n.name)), gum = nearest((n) => /Gums$|^Tongue$/.test(n.name)), suit = nearest((n) => dressed?.test(n.name ?? '')), skin = nearest((n) => solid(n) && !dressed?.test(n.name ?? ''));
  // (what a point of the skin is of: the shape that lies nearest it)
  const paint = (p) => { const [i, w] = [iris(...p), white(...p)]; if (Math.min(i, w) < 6e-4) return i < w ? IRIS : WHITE; if (gum(...p) < 6e-4) return GUM; return dressed && suit(...p) < skin(...p) ? SUIT : CLAY; };
  const f = distanceOf(compile(scene)), px = tall / height, out = new Uint8ClampedArray(4 * width * height), toward = norm(add(scale(frame.forward, Math.cos(turn)), scale(frame.right, Math.sin(turn)))), up = frame.up, side = cross(up, toward), aside = dot(side, frame.right) < 0 ? scale(side, -1) : side, deep = 0.75 * Math.max(tall, 0.5);
  const place = (x, y, z) => { const a = (x - width / 2) * px, b = (height / 2 - y) * px; return [0, 1, 2].map((e) => at[e] + a * aside[e] + b * up[e] + z * toward[e]); }, on = (p) => f(p[0], p[1], p[2]);
  // (a block marched as one, as far as nothing in it could be met, and each of its pixels on from there)
  for (let by = 0; by < height; by += BLOCK) for (let bx = 0; bx < width; bx += BLOCK) {
    const slack = px * BLOCK * 0.75; let from = deep; for (let i = 0; i < 40 && from > -deep; i++) { const d = on(place(bx + BLOCK / 2, by + BLOCK / 2, from)); if (d < 1.2 * slack) break; from -= d - slack; } if (from <= -deep) continue;
    for (let y = by; y < Math.min(height, by + BLOCK); y++) for (let x = bx; x < Math.min(width, bx + BLOCK); x++) {
      let z = from, d = 1; for (let i = 0; i < 48 && z > -deep; i++) { d = on(place(x + 0.5, y + 0.5, z)); if (d < NEAR) break; z -= d; } if (d >= NEAR) continue;
      const p = place(x + 0.5, y + 0.5, z), h = Math.max(4e-4, 0.4 * px), n = norm([0, 1, 2].map((e) => { const a = [...p], b = [...p]; a[e] += h; b[e] -= h; return on(a) - on(b); })), v = [dot(n, aside), dot(n, up), dot(n, toward)], lit = 0.2 + 0.78 * Math.max(0, dot(v, LIGHT)) + 0.16 * Math.max(0, dot(v, FILL)) + 0.1 * (1 - Math.max(0, v[2])) ** 3, i = 4 * (y * width + x);
      paint(p).forEach((c, e) => (out[i + e] = c * lit)); out[i + 3] = 255;
    }
  }
  return { width, height, data: out };
}
