// A move's load-bearing contacts and how they meet the world once warped, as parkour systems check a clip's annotated
// contacts against the colliders after placing it (Kinematica's parkour demo, Horizon Zero Dawn's vault scoring). They are
// its labelled load-bearing contacts (obstacle labels), else its feet's contact channels and its hands' grips on a top
// (labels skip contacts on a wall, which no ground query reads). Each is carried through the warp's plan: its place along the face's way from where the move's face stands in
// its own frame, its height lifted as the warp lifts the move onto what it lands on, and the World asked what is under it.
import { ModelBody, CONTACT_POINTS, contactOf } from '../body.js';
import { marksOf } from '../methods/warp.js';

// (s between samples; m a move rises to land on a top, which is read ONTO m past the face; m from an ankle or toe joint to its sole and from a wrist to its palm, as src/corpus/obstacles has
// them; m along the way the surfaces about a contact are read, a grip on a lip or a foot against a face; m/s: a contact point's channel
// at or over DOWN is down)
const GRID = 1 / 30, UP = 0.1, ONTO = 0.3, SOLE = { Ankle: 0.11, Toe: 0.013 }, PALM = 0.03, LIP = [-0.15, 0, 0.15], DOWN = 0.5;
const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
const spans = (n, on) => { const out = []; for (let i = 0; i < n; i++) { if (!on(i)) continue; let j = i; while (j < n && on(j)) j++; out.push([i, j - 1]); i = j; } return out; };
const bodies = new WeakMap(), kept = new WeakMap();

// a move's poses every GRID s in its own frame (root starting at 0, running forward along +z): each joint's [x, y, z]
function posesOf(model, m) {
  const body = bodies.get(model) ?? bodies.set(model, Object.assign(new ModelBody(model.skeleton), { heading: 0, base: 0 })).get(model);
  const mark = marksOf(model, m), x = new Float64Array(model.channels), n = Math.floor(m.duration / GRID) + 1, frames = [];
  for (let i = 0; i < n; i++) { m.sample(Math.min(i * GRID, m.duration), x); frames.push({ at: body.fk(x, [0, 0, mark.at(i * GRID)]).at.map((p) => [...p]), down: CONTACT_POINTS.map((_, k) => x[contactOf(model.channels, k)] >= DOWN) }); }
  return frames;
}

// each load-bearing contact: { limb, from, to (s), surface, point(t): [x, y, z] the sole or palm in the move's frame }
export function contactsOf(model, m) {
  if (kept.has(m)) return kept.get(m);
  const frames = posesOf(model, m), names = model.skeleton.names, out = [];
  const joint = (name) => names.indexOf(name), sampled = (t) => frames[Math.max(0, Math.min(frames.length - 1, Math.round(t / GRID)))];
  const feet = Object.fromEntries(['Right', 'Left'].map((side) => {
    const points = CONTACT_POINTS.map((p, k) => [p, k]).filter(([p]) => p.startsWith(side)).map(([p, k]) => ({ k, j: joint(p), sole: SOLE[p.replace(side, '')] }));
    const sole = (f) => { const down = points.filter((p) => f.down[p.k]); return (down.length ? down : points).map((p) => [f.at[p.j][0], f.at[p.j][1] - p.sole, f.at[p.j][2]]).sort((a, b) => a[1] - b[1])[0]; };
    return [side, { points, point: (t) => sole(sampled(t)) }];
  }));
  const hand = (side, hangs) => { const j = joint(`${side}Wrist`); return (t) => { const p = sampled(t).at[j]; return [p[0], p[1] + (hangs ? PALM : -PALM), p[2]]; }; };
  const sideOf = (limb) => (limb.startsWith('right') ? 'Right' : 'Left');
  if (m.labels) for (const c of m.labels.contacts.filter((x) => x.surface !== 'wall')) out.push({ ...c, point: c.limb.endsWith('foot') ? feet[sideOf(c.limb)].point : hand(sideOf(c.limb), c.surface === 'edge') });
  else {
    for (const [side, { points, point }] of Object.entries(feet)) for (const [a, b] of spans(frames.length, (i) => points.some((p) => frames[i].down[p.k]))) out.push({ limb: `${side.toLowerCase()} foot`, from: a * GRID, to: b * GRID, surface: 'foot', point });
    (marksOf(model, m).grips ?? []).forEach((runs, w) => runs.forEach(([from, to]) => out.push({ limb: `${w ? 'right' : 'left'} hand`, from, to, surface: 'top', point: hand(w ? 'Right' : 'Left', false) })));
  }
  kept.set(m, out);
  return out;
}

const fits = new WeakMap();
// each contact's worst miss once warped onto what the rule found: { limb, surface, t, gap } (gap: m above the surface
// under it, below 0 into it); none when the warp plans no face
export function contactFit(m, { fit, warp, now, found }) {
  const seen = fits.get(now) ?? fits.set(now, new Map()).get(now);
  if (seen.has(m)) return seen.get(m);
  const misses = found && warp.marks ? missesOf(m, fit, warp, now, found) : [];
  seen.set(m, misses);
  return misses;
}

// a move carried onto the face the rule found: where a point of its own frame lands in the world ([x, z]), the height of
// what it lands on, and the ground under the body before it
function placed(m, fit, warp, now, found) {
  const ledge = { ...found, exact: found.exact?.() ?? found.distance }, mark = marksOf(fit.model, m), plan = warp.marks(fit, m, ledge);
  const [fx, fz, ux, uz] = fit.faceAt(ledge.exact), face = mark.takeoff + plan.takeoff, base = now.base ?? fit.ground(now.at[0], now.at[2]);
  const world = ([x, , z]) => { const along = z - face; return [fx + ux * along + uz * x, fz + uz * along - ux * x]; };
  // (a move up lands on the top just past its face, however deep that top; any other where it lands)
  const onto = m.rise > UP ? ONTO : plan.landing;
  return { mark, world, base, landing: fit.ground(fx + ux * onto, fz + uz * onto), along: [ux, uz] };
}

// (where a move's hips end as recorded, read once: its frames unpack slowly, and every candidate is asked each frame by a ledge)
const ends = new WeakMap(), endOf = (model, m) => ends.get(m) ?? ends.set(m, posesOf(model, m).at(-1).at[0]).get(m);
// how far under what the move lands on the ground is where its recorded run-out ends (its hips at its last frame), once
// warped: over 0 when the run-out leaves the top past its far side or off its sides; null when the warp plans no face
export function runOutOf(m, { fit, warp, now, found }) {
  if (!found || !warp.marks) return null;
  const { world, landing } = placed(m, fit, warp, now, found), [x, z] = world(endOf(fit.model, m));
  return landing - fit.ground(x, z);
}

function missesOf(m, fit, warp, now, found) {
  const { mark, world, base, landing, along: [ux, uz] } = placed(m, fit, warp, now, found), lift = (t) => (landing - base - (m.rise > UP ? mark.floor : m.rise)) * mark.rose(t);
  // (a contact between the surfaces about it, a hand on a lip or a foot against a face, meets them: no gap)
  const gapAt = (p, y) => {
    const [x, z] = world(p), near = LIP.map((d) => fit.ground(x + ux * d, z + uz * d)), [low, high] = [Math.min(...near), Math.max(...near)];
    return y > high ? y - high : y < low ? y - low : 0;
  };
  return contactsOf(fit.model, m).map((c) => {
    let worst = null;
    for (const t of [c.from, (c.from + c.to) / 2, c.to]) {
      const p = c.point(t), gap = gapAt(p, base + p[1] + lift(t));
      if (!worst || Math.abs(gap) > Math.abs(worst.gap)) worst = { limb: c.limb, surface: c.surface, t, gap };
    }
    return worst;
  });
}
