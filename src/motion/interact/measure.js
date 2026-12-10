// What an everyday move did, measured from its own channels by forward kinematics, so a situation can line the body up
// to play it where the world needs it: where a reach's hand got to, where a pick's hands went lowest, how high a sit
// leaves the hips. Positions are from where the body stood as the move began: m ahead, up over its ground, and out to
// its left.
import { ModelBody, ROOT } from '../body.js';
import { boneNamed } from '../bones.js';

// (GRID: s between samples)
const GRID = 1 / 30;
const bodies = new WeakMap(), tracks = new WeakMap();
const bodyOf = (model) => bodies.get(model) ?? bodies.set(model, Object.assign(new ModelBody(model.skeleton), { heading: 0, base: 0 })).get(model);

// the move sampled every GRID s: its time, the joints (ahead is z, left is x) and the root's travel
function trackOf(model, m) {
  if (tracks.has(m)) return tracks.get(m);
  const body = bodyOf(model), x = new Float64Array(model.channels), out = [], at = [0, 0];
  for (let t = 0; t <= m.duration + 1e-9; t += GRID) {
    m.sample(t, x);
    if (t) { at[0] += x[ROOT.side] * GRID; at[1] += x[ROOT.forward] * GRID; }
    out.push({ t, joints: body.fk(x, [at[0], 0, at[1]]).at, root: [...at] });
  }
  tracks.set(m, out);
  return out;
}
const local = ([x, y, z]) => [z, y, x];
const named = (model, n) => boneNamed(model.skeleton, n);

// a reach: the hand that reached (its wrist's part), the time its arm was straightest in the flight and where its
// wrist and shoulder were then
export function reachOf(model, m) {
  const flight = trackOf(model, m).filter((f) => f.t >= m.lead && f.t <= m.lead + m.flight);
  const best = ['Right', 'Left'].map((side) => {
    const shoulder = named(model, `${side}Shoulder`), wrist = named(model, `${side}Wrist`);
    const out = (f) => Math.hypot(...f.joints[wrist].map((v, k) => v - f.joints[shoulder][k])) + f.joints[wrist][1] - f.joints[shoulder][1];
    const peak = flight.reduce((a, f) => (out(f) > out(a) ? f : a), flight[0]);
    return { part: `${side}Wrist`, peak: peak.t, at: local(peak.joints[wrist]), shoulder: local(peak.joints[shoulder]), out: out(peak) };
  });
  return best[0].out >= best[1].out ? best[0] : best[1];
}

// a pick or a put: where the wrists' midpoint (of those `parts`) went lowest in the flight, and when
export function liftOf(model, m, parts = ['RightWrist', 'LeftWrist']) {
  const wrists = parts.map((n) => named(model, n)), mid = (f) => [0, 1, 2].map((k) => wrists.reduce((sum, w) => sum + f.joints[w][k], 0) / wrists.length);
  const low = trackOf(model, m).filter((f) => f.t >= m.lead && f.t <= m.lead + m.flight).reduce((a, f) => (mid(f)[1] < mid(a)[1] ? f : a));
  return { at: local(mid(low)), t: low.t };
}

// how far the wrists have gone down toward their lowest in the flight, 0 to 1, at t s into a move (a pick's or put's
// hands on their way to the thing or the ground)
const lowerings = new WeakMap();
export function loweredOf(model, m) {
  if (lowerings.has(m)) return lowerings.get(m);
  const wrists = ['RightWrist', 'LeftWrist'].map((n) => named(model, n)), track = trackOf(model, m), y = track.map((f) => (f.joints[wrists[0]][1] + f.joints[wrists[1]][1]) / 2);
  const { t: low } = liftOf(model, m), top = y[0], bottom = Math.min(...y.filter((_, i) => track[i].t <= low)), span = Math.max(top - bottom, 1e-3);
  const at = (t) => (t >= low ? 1 : Math.max(0, Math.min(1, (top - y[Math.min(y.length - 1, Math.round(t / GRID))]) / span)));
  lowerings.set(m, at);
  return at;
}

// how far short a move's head comes of STOOP m over its hips at its lowest: 0 for a squat, more the more it stoops
const STOOP = 0.3;
export const stoopOf = (model, m) => { const head = named(model, 'Head'); return Math.max(0, STOOP - Math.min(...trackOf(model, m).map((f) => f.joints[head][1] - f.joints[0][1]))); };

// a sit: how high it leaves the hips over the ground it began on, how far it carries the body ahead (back, below 0), the
// least a foot point ends ahead of the hips (feet) and the most one starts behind them (back)
const FOOT_POINTS = ['RightAnkle', 'RightToe', 'LeftAnkle', 'LeftToe'];
export function seatOf(model, m) {
  const track = trackOf(model, m), last = track.at(-1), points = FOOT_POINTS.map((n) => named(model, n)), ahead = (f) => points.map((p) => f.joints[p][2] - f.joints[0][2]);
  return { hips: last.joints[0][1], travel: last.root[1], feet: Math.min(...ahead(last)), back: Math.max(0, -Math.min(...ahead(track[0]))) };
}

// the shoulders' height over the soles at rest
export function shoulderHeight(model) {
  const { names, parents, rest } = model.skeleton, y = [];
  names.forEach((_, b) => { y[b] = parents[b] < 0 ? 0 : y[parents[b]] + rest[b][1]; });
  return y[named(model, 'RightShoulder')] - Math.min(...y);
}
