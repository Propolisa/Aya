// The latent point a character is asked toward: the locomotion atoms nearest the asked control (forward, sideways and
// turning speed), their latent points mixed by a kernel that fades each out before it is dropped (neighbours.js), so the
// asked point moves continuously as the ask does. Shared by the builder (where a move leaves the body) and the runtime.

import { rowIndex, nearestRows } from './neighbours.js';

// (the spread of ask and data matched over: m/s, m/s, rad/s)
export const WIDTH = [0.35, 0.35, 0.6];
const NEAR = 12;

// the locomotion atoms' control (3 per atom, indexed for search) and latent point (dims per atom)
export function locomotion(atoms, dims) {
  return { dims, index: rowIndex(Float64Array.from(atoms.flatMap((a) => a.control)), 3, WIDTH), points: Float64Array.from(atoms.flatMap((a) => Array.from(a.point))) };
}

// the latent point for the asked control [forward, sideways, turn], into `out`
// (a control model's latent space is the control itself: the point is the ask)
export function targetFor({ identity, index, points, dims }, ask, out = new Float64Array(dims)) {
  if (identity) { out.set(ask); return out; }
  out.fill(0);
  for (const [j, w] of nearestRows(index, ask, NEAR)) for (let i = 0; i < dims; i++) out[i] += w * points[j * dims + i];
  return out;
}
