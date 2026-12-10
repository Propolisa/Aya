// A pose drawn small, as the Pose Library and the Library show it: the body from the front, each line marked whether
// the pose keys its bone, or each hand's fingers fanned from its palm.
import { worldPose } from '../motion/runtimes/pipeline.js';

// lines [x1, y1, x2, y2, keyed] of `skeleton` posed by `body` (rotations [w, x, y, z] by bone, the rest elsewhere), fit
// to a `size` px square
export function bodyLines(skeleton, body = {}, size = 64) {
  if (!skeleton) return [];
  const pose = new Float32Array(skeleton.names.flatMap((n) => { const q = body[n] ?? [1, 0, 0, 0]; return [q[1], q[2], q[3], q[0]]; }));
  const { joints } = worldPose(skeleton, pose, [0, 0, 0], 0), ys = joints.map((j) => j[1]), top = Math.max(...ys), low = Math.min(...ys), scale = (size - 8) / Math.max(0.5, top - low);
  const at = (j) => [size / 2 + j[0] * scale, 4 + (top - j[1]) * scale];
  return skeleton.parents.flatMap((p, b) => (p < 0 ? [] : [[...at(joints[p]), ...at(joints[b]), skeleton.names[b] in body]]));
}

// lines [x1, y1, x2, y2, true] of each hand's fingers, the right hand on the left, by their ways (hands kind values)
export function handLines(hands, size = 64) {
  const lines = [];
  for (const [side, cx, mirror] of [['Right', size * 0.27, 1], ['Left', size * 0.73, -1]]) {
    for (const [f, finger] of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].entries()) {
      let at = [cx + mirror * (f - 2) * 4, size * 0.7];
      for (let k = 1; k <= 3; k++) {
        const way = hands?.[`${side}${finger}${k}`]; if (!way) break;
        const next = [at[0] + mirror * way[0] * 8, at[1] - way[1] * 8 + way[2] * 4];
        lines.push([...at, ...next, true]); at = next;
      }
    }
  }
  return lines;
}
