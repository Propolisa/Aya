// The cloth debug view: a value of the solve per particle, read from the store after a step, scaled 0 to 1 for a
// heat map. Forces are in the particle's own weights (m g); a stretch of the scale is logarithmic where it spans decades.
import { reactive } from 'vue';

const G = 9.81, SLOTS = 5;
const log = (low, high) => (v) => Math.min(1, Math.max(0, Math.log10(Math.max(v, low) / low) / Math.log10(high / low)));
const line = (high) => (v) => Math.min(1, Math.max(0, v / high));
export const PROBES = {
  speed: { label: 'Speed', unit: 'm/s', low: '0.001', high: '1', scale: log(1e-3, 1) },
  share: { label: 'Gravity Share', unit: 'of the first guess', low: '0', high: '1', scale: line(1) },
  unsolved: { label: 'Unsolved', unit: 'weights', low: '0.1', high: '1e6', scale: log(0.1, 1e6) },
  membrane: { label: 'Membrane Force', unit: 'weights', low: '0.1', high: '1e6', scale: log(0.1, 1e6) },
  contact: { label: 'Contact λ', unit: 'weights', low: '0.1', high: '1e6', scale: log(0.1, 1e6) },
  penalty: { label: 'Penalty', unit: 'of its inertia m/h²', low: '1', high: '1e7', scale: log(1, 1e7) },
  asleep: { label: 'Asleep', unit: '', low: 'awake', high: 'asleep', scale: line(1) },
};
// the value the viewport shows on cloth ('' none), as Blender's viewport shading choices: for the session only
export const clothProbe = reactive({ field: '' });

const at3 = (a, o) => [a[o], a[o + 1], a[o + 2]];
// the net of every force on point q at its solved place, in weights: what the iterations left unsolved
function forces(W, q) {
  const o = 3 * q, m = W.mass[q], dt = W.dt, x = at3(W.x, o), f = [0, 0, 0], membrane = [0, 0, 0];
  const add = (into, F) => { for (let e = 0; e < 3; e++) into[e] += F[e]; };
  add(f, x.map((xe, e) => (-m / (dt * dt)) * (xe - W.xi[o + e])));
  let kmax = 0;
  for (let a = W.adjStart[q]; a < W.adjStart[q + 1]; a++) kmax = Math.max(kmax, W.springK[W.adjRow[a]]);
  for (let a = W.adjStart[q]; a < W.adjStart[q + 1]; a++) {
    const r = W.adjRow[a], j = W.springA[r] === q ? W.springB[r] : W.springA[r], d = x.map((xe, e) => xe - W.x[3 * j + e]), len = Math.hypot(...d) || 1;
    const F = d.map((de) => (-W.springK[r] * (len - W.springRest[r]) * de) / len);
    add(f, F); if (W.springK[r] === kmax) add(membrane, F);
  }
  for (let k = 0; k < SLOTS - 1; k++) {
    const s = SLOTS * q + k, p = 3 * s; if (!W.slotPenalty[s]) continue;
    let J = at3(W.slotN, p);
    if (k === 0) { const d = x.map((xe, e) => xe - W.slotT[p + e]), len = Math.hypot(...d) || 1; J = d.map((de) => -de / len); }
    add(f, J.map((je) => -W.slotLambda[s] * je));
    add(f, at3(W.slotFriction, p).map((fe) => -fe));
  }
  return { unsolved: Math.hypot(...f) / (m * G), membrane: Math.hypot(...membrane) / (m * G) };
}
// One value a particle, `at` its points in the store W, scaled 0 to 1 into out; a pinned particle -1
export function probeValues(W, at, field, out) {
  const { scale } = PROBES[field], dt = W.dt;
  for (let i = 0; i < at.length; i++) {
    const q = at[i], o = 3 * q, m = W.mass[q];
    if (!(m > 0)) { out[i] = -1; continue; }
    let v = 0;
    if (field === 'speed') v = Math.hypot(...at3(W.v, o));
    else if (field === 'share') v = Math.min(1, Math.max(0, ((W.vWas[o + 1] - W.v[o + 1]) / dt) / G));
    else if (field === 'unsolved' || field === 'membrane') v = forces(W, q)[field];
    else if (field === 'contact') v = Math.max(Math.abs(W.slotLambda[SLOTS * q + 2]), Math.abs(W.slotLambda[SLOTS * q + 3])) / (m * G);
    else if (field === 'penalty') for (let k = 0; k < SLOTS - 1; k++) v = Math.max(v, W.slotPenalty[SLOTS * q + k] / (m / (dt * dt)));
    else if (field === 'asleep') v = W.instanceAsleep[W.instance[q]];
    out[i] = scale(v);
  }
  return out;
}
