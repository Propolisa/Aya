// A swimmer in still water: the body moves only as its own limbs push it. The skin, in patches on the bones
// (water-skin.js), sweeps with the pose: a patch meeting the water takes pressure drag along its normal, every patch skin
// friction along itself, and each carries some of the water before it (added mass). The body floats, neither heavy nor
// light. Its place and turn follow from the momentum of body and water together, P' = the drag, so it surges on a pull or
// a kick, glides between, and slows as the water has it.
//
// A swimmer steers with the same strokes: feathering a limb, edge on or flat, grips the water less or more, and pitching
// its palm or sole sends the push aside, as a scull does (lift, square to the sweep and never more than a share of it).
// Each step the four limbs' grips and pitches are chosen, within reach, to push the body toward the way asked and turn it
// there, and nothing else does either. A limb pushes only while it sweeps back faster than the body already goes, so what carries a swimmer fast is
// strong strokes and quick ones; `power` exaggerates them as fins do, each limb pushing as if it swept that much faster,
// so the body still surges as the limb drives and never otherwise. How a recorded stroke turned the body is taken as made by that stroke, so only what the grips add, and the
// water's hold on the added turn, count beyond it.
import { SKIN } from './water-skin.js';
import { qconj, qexp, qlog, qmul, qrot } from '../corpus/analysis.js';
import { BODY_MASS, shareOf } from './masses.js';

// (kg/m3; pressure drag and skin friction coefficients; m of water a patch carries along its normal)
export const WATER = { density: 1000, drag: 1, friction: 0.004, carried: 0.04 };
// (the least a feathered limb still grips, the most lift a pitched one makes, as a share of its drag, s a hand or foot takes to turn half way, steps of the water in a frame)
const FEATHER = { least: 0.25, most: 1, lift: 0.6, ease: 0.05 }, STEPS = 4;
// (how fast a turn is asked, rad/s, how soon the asked speed, s; the force and torque one stroke can make, which weigh the
// two against each other)
const STEER = { turn: 5, speed: 0.4, force: 120, torque: 45 };
export const LIMBS = ['Right(Shoulder|Elbow|Wrist)', 'Left(Shoulder|Elbow|Wrist)', 'Right(Hip|Knee|Ankle|Toe)', 'Left(Hip|Knee|Ankle|Toe)'].map((r) => new RegExp(`^${r}$`));
const LIMB_COUNT = LIMBS.length;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// (a 3x3 symmetric system, m = [xx, yy, zz, xy, xz, yz])
function solved([a, d, f, b, c, e], [x, y, z]) {
  const A = d * f - e * e, B = c * e - b * f, D = b * e - c * d, k = 1 / (a * A + b * B + c * D);
  return [k * (A * x + B * y + D * z), k * (B * x + (a * f - c * c) * y + (b * c - a * e) * z), k * (D * x + (b * c - a * e) * y + (a * d - b * b) * z)];
}
const spread = (m, v, k) => { m[0] += k * v[0] * v[0]; m[1] += k * v[1] * v[1]; m[2] += k * v[2] * v[2]; m[3] += k * v[0] * v[1]; m[4] += k * v[0] * v[2]; m[5] += k * v[1] * v[2]; };

// a skeleton's swimmer, `kg` heavy: its skin and masses on its bones; `pose(x)`: where they are in the hips' frame for channel
// values, { at, normal, masses } (flat x, y, z)
export function swimmerOf({ names, parents, rest, offsets = rest, meanQ }, kg = BODY_MASS) {
  const skin = names.flatMap((n, b) => (SKIN[n] ?? []).map((p) => ({ b, at: p.slice(0, 3), normal: p.slice(3, 6), area: p[6], limb: LIMBS.findIndex((r) => r.test(n)) })));
  const child = names.map((_, b) => parents.indexOf(b)), masses = names.flatMap((n, b) => { const m = shareOf(n); return m ? [{ b, m: m[0] * kg, at: child[b] < 0 ? [0, 0, 0] : offsets[child[b]].map((v) => v * m[1]) }] : []; });
  const all = masses.reduce((a, { m }) => a + m, 0), n = skin.length, turns = new Float64Array(9 * names.length), places = new Float64Array(3 * names.length), rots = names.map(() => [1, 0, 0, 0]);
  const place = (list, to, k, v, from) => { const b = list[k].b, m = 9 * b, a = 3 * b; for (let e = 0; e < 3; e++) to[3 * k + e] = (from ? places[a + e] : 0) + turns[m + 3 * e] * v[0] + turns[m + 3 * e + 1] * v[1] + turns[m + 3 * e + 2] * v[2]; };
  function pose(x, out = { at: new Float64Array(3 * n), normal: new Float64Array(3 * n), masses: new Float64Array(3 * masses.length) }) {
    for (let b = 0; b < names.length; b++) {
      const p = parents[b], m = 9 * b; if (b) { const o = offsets[b], r = 9 * p; for (let e = 0; e < 3; e++) places[3 * b + e] = places[3 * p + e] + turns[r + 3 * e] * o[0] + turns[r + 3 * e + 1] * o[1] + turns[r + 3 * e + 2] * o[2]; rots[b] = qmul(rots[p], qmul(meanQ[b], qexp([x[4 + 3 * b], x[5 + 3 * b], x[6 + 3 * b]]))); }
      const [w, i, j, k] = rots[b]; turns[m] = 1 - 2 * (j * j + k * k); turns[m + 1] = 2 * (i * j - w * k); turns[m + 2] = 2 * (i * k + w * j); turns[m + 3] = 2 * (i * j + w * k); turns[m + 4] = 1 - 2 * (i * i + k * k); turns[m + 5] = 2 * (j * k - w * i); turns[m + 6] = 2 * (i * k - w * j); turns[m + 7] = 2 * (j * k + w * i); turns[m + 8] = 1 - 2 * (i * i + j * j);
    }
    for (let k = 0; k < n; k++) { place(skin, out.at, k, skin[k].at, true); place(skin, out.normal, k, skin[k].normal, false); }
    for (let k = 0; k < masses.length; k++) place(masses, out.masses, k, masses[k].at, true);
    return out;
  }
  // (a pose `f` of the way from one to another, kept until the next but one is asked)
  const blank = () => ({ at: new Float64Array(3 * n), normal: new Float64Array(3 * n), masses: new Float64Array(3 * masses.length) }), pair = [blank(), blank()]; let turnOf = 0;
  function between(a, b, f) {
    const out = pair[turnOf]; turnOf = 1 - turnOf;
    for (let k = 0; k < 3 * n; k++) { out.at[k] = a.at[k] + (b.at[k] - a.at[k]) * f; out.normal[k] = a.normal[k] + (b.normal[k] - a.normal[k]) * f; }
    for (let k = 0; k < 3 * masses.length; k++) out.masses[k] = a.masses[k] + (b.masses[k] - a.masses[k]) * f;
    return out;
  }
  return { kg, pose, between, count: n, bone: Int32Array.from(skin, (p) => p.b), far: skin.map((p) => /(Wrist|Ankle)$/.test(names[p.b])), area: Float64Array.from(skin, (p) => p.area), limb: Int32Array.from(skin, (p) => (p.limb < 0 ? LIMB_COUNT : p.limb)), mass: Float64Array.from(masses, (p) => p.m * kg / all), about: new Float64Array(3 * n), swept: new Float64Array(3 * n), pushes: new Float64Array(6 * (LIMB_COUNT + 1)) };
}

// a swimmer's state: q, its hips' turn in the world; momentum and spin, of body and water and of the turn it steers by;
// velocity, its hips'; grips and lifts, each limb's (N, in the hips' frame). Plain lists, as a saved state keeps them
export const afloat = (q, velocity = [0, 0, 0], kg = BODY_MASS) => ({ q, velocity: [...velocity], momentum: velocity.map((v) => v * kg), spin: [0, 0, 0], turning: [0, 0, 0], grips: new Array(LIMB_COUNT).fill(1), lifts: new Array(3 * LIMB_COUNT).fill(0), pose: null });

// each limb's push and turn about the centre of mass (six to a limb, the trunk's last), the body going at v and turning at w
function pushed({ area, limb, count, about: r, swept: u, pushes: out }, n, v, w) {
  const press = -0.5 * WATER.density * WATER.drag, rub = -0.5 * WATER.density * WATER.friction; out.fill(0);
  for (let k = 0, i = 0; k < count; k++, i += 3) {
    const rx = r[i], ry = r[i + 1], rz = r[i + 2], nx = n[i], ny = n[i + 1], nz = n[i + 2];
    const x = v[0] + u[i] + w[1] * rz - w[2] * ry, y = v[1] + u[i + 1] + w[2] * rx - w[0] * rz, z = v[2] + u[i + 2] + w[0] * ry - w[1] * rx, into = x * nx + y * ny + z * nz;
    const tx = x - into * nx, ty = y - into * ny, tz = z - into * nz, a = area[k], p = into > 0 ? press * a * into * into : 0, f = rub * a * Math.sqrt(tx * tx + ty * ty + tz * tz);
    const fx = p * nx + f * tx, fy = p * ny + f * ty, fz = p * nz + f * tz, o = 6 * limb[k];
    out[o] += fx; out[o + 1] += fy; out[o + 2] += fz; out[o + 3] += ry * fz - rz * fy; out[o + 4] += rz * fx - rx * fz; out[o + 5] += rx * fy - ry * fx;
  }
  return out;
}
// (where a limb pushes: its hand or foot's middle, about the centre of mass)
function centreOf({ about, limb, far, count }, l) {
  const at = [0, 0, 0]; let n = 0; for (let k = 0; k < count; k++) if (limb[k] === l && far[k]) { at[0] += about[3 * k]; at[1] += about[3 * k + 1]; at[2] += about[3 * k + 2]; n++; }
  return at.map((c) => c / n);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const capped = (a, most) => { const l = Math.hypot(a[0], a[1], a[2]); return l > most ? [a[0] * most / l, a[1] * most / l, a[2] * most / l] : a; };

// one frame of `dt` s: the pose now (swimmerOf's pose), the turn the stroke itself makes (`turn`, rad/s in the hips' frame),
// what is asked ({ velocity: m/s or null to be left to glide; toward: the turn still wanted, a rotation vector in the
// world }) and `power` (1: a person's). Moves `s` on and answers how far the hips went. Worked out in the hips' frame mid
// way through the frame's own turn
export function swim(body, s, pose, turn, asked, dt, power = 1) {
  const { area, limb, mass, count, about, swept } = body, was = s.pose ?? pose, M = body.kg, n = pose.normal, q = qmul(s.q, qexp([turn[0] * dt / 2, turn[1] * dt / 2, turn[2] * dt / 2])), into = qconj(q), per = 1 / dt;
  const com = [0, 0, 0], drift = [0, 0, 0], linear = [M, M, M, 0, 0, 0], angular = [0, 0, 0, 0, 0, 0], carried = [0, 0, 0];
  for (let k = 0, i = 0; k < mass.length; k++, i += 3) {
    const x = pose.masses[i], y = pose.masses[i + 1], z = pose.masses[i + 2], m = mass[k] / M;
    com[0] += m * x; com[1] += m * y; com[2] += m * z;
    drift[0] += m * ((x - was.masses[i]) * per + turn[1] * z - turn[2] * y); drift[1] += m * ((y - was.masses[i + 1]) * per + turn[2] * x - turn[0] * z); drift[2] += m * ((z - was.masses[i + 2]) * per + turn[0] * y - turn[1] * x);
  }
  // (what body and water weigh to a push and to a turn, and how each patch lies about the centre of mass and sweeps)
  for (let k = 0, i = 0; k < mass.length; k++, i += 3) { const r = [pose.masses[i] - com[0], pose.masses[i + 1] - com[1], pose.masses[i + 2] - com[2]], l = mass[k] * (dot(r, r) + 0.006); angular[0] += l; angular[1] += l; angular[2] += l; spread(angular, r, -mass[k]); }
  for (let k = 0, i = 0; k < count; k++, i += 3) {
    const x = pose.at[i], y = pose.at[i + 1], z = pose.at[i + 2], sx = (x - was.at[i]) * per, sy = (y - was.at[i + 1]) * per, sz = (z - was.at[i + 2]) * per, more = limb[k] === LIMB_COUNT ? 0 : power - 1;
    const ux = sx + turn[1] * z - turn[2] * y - drift[0], uy = sy + turn[2] * x - turn[0] * z - drift[1], uz = sz + turn[0] * y - turn[1] * x - drift[2], nx = n[i], ny = n[i + 1], nz = n[i + 2];
    const rx = about[i] = x - com[0], ry = about[i + 1] = y - com[1], rz = about[i + 2] = z - com[2]; swept[i] = ux + more * sx; swept[i + 1] = uy + more * sy; swept[i + 2] = uz + more * sz;
    const water = WATER.density * WATER.carried * area[k], c = water * (nx * ux + ny * uy + nz * uz), ax = ry * nz - rz * ny, ay = rz * nx - rx * nz, az = rx * ny - ry * nx;
    linear[0] += water * nx * nx; linear[1] += water * ny * ny; linear[2] += water * nz * nz; linear[3] += water * nx * ny; linear[4] += water * nx * nz; linear[5] += water * ny * nz;
    angular[0] += water * ax * ax; angular[1] += water * ay * ay; angular[2] += water * az * az; angular[3] += water * ax * ay; angular[4] += water * ax * az; angular[5] += water * ay * az;
    carried[0] += c * nx; carried[1] += c * ny; carried[2] += c * nz;
  }
  const momentum = qrot(into, s.momentum), spin = qrot(into, s.spin), moving = () => solved(linear, [momentum[0] - carried[0], momentum[1] - carried[1], momentum[2] - carried[2]]);
  let v = moving(), w = solved(angular, spin);
  // the grips: the push toward the asked velocity and the turn toward the asked one, each as far as a stroke can make it
  const still = pushed(body, n, v, [0, 0, 0]), held = [0, 0, 0]; for (let l = 0; l <= LIMB_COUNT; l++) for (let e = 0; e < 3; e++) held[e] += still[6 * l + 3 + e];
  const now = pushed(body, n, v, w), hips = qrot(into, s.velocity), way = asked.velocity && qrot(into, asked.velocity), to = qrot(into, asked.toward);
  const F = way ? capped([M * (way[0] - hips[0]) / STEER.speed, M * (way[1] - hips[1]) / STEER.speed, M * (way[2] - hips[2]) / STEER.speed], STEER.force) : [0, 0, 0], a = [0, 1, 2].map((e) => STEER.turn ** 2 * to[e] - 2 * STEER.turn * w[e]);
  const T = capped([angular[0] * a[0] + angular[3] * a[1] + angular[4] * a[2], angular[3] * a[0] + angular[1] * a[1] + angular[5] * a[2], angular[4] * a[0] + angular[5] * a[1] + angular[2] * a[2]], STEER.torque), grips = [...s.grips], KEEP = 0.02;
  // (a push counts by the most a stroke makes, and a twist by the turning it would make: a body rolls about its spine far more easily than it pitches)
  const stiff = Math.max(angular[0], angular[1], angular[2]), each = [STEER.force, STEER.force, STEER.force, STEER.torque * angular[0] / stiff, STEER.torque * angular[1] / stiff, STEER.torque * angular[2] / stiff];
  const left = [0, 1, 2, 3, 4, 5].map((e) => { let l = e < 3 ? F[e] - now[6 * LIMB_COUNT + e] : T[e - 3] + held[e - 3] - now[6 * LIMB_COUNT + e]; for (let o = 0; o < LIMB_COUNT; o++) l -= grips[o] * now[6 * o + e]; return l / each[e]; });
  for (let pass = 0; pass < 8; pass++) for (let l = 0; l < LIMB_COUNT; l++) {
    let up = KEEP, down = KEEP; for (let e = 0; e < 6; e++) { const r = now[6 * l + e] / each[e]; up += (left[e] + grips[l] * r) * r; down += r * r; }
    const g = Math.max(FEATHER.least, Math.min(FEATHER.most, up / down)); for (let e = 0; e < 6; e++) left[e] -= (g - grips[l]) * now[6 * l + e] / each[e]; grips[l] = g;
  }
  const ease = 1 - Math.exp(-dt * Math.LN2 / FEATHER.ease), lift = [0, 0, 0, 0, 0, 0];
  for (let l = 0; l < LIMB_COUNT; l++) {
    s.grips[l] += (grips[l] - s.grips[l]) * ease;
    // (what is still wanted, met by the limb's lift: square to its push, where it pushes, no more than its share)
    const o = 6 * l, f = [now[o], now[o + 1], now[o + 2]], size = Math.hypot(...f) || 1, along = f.map((c) => c / size), r = centreOf(body, l), want = cross([left[3] / each[3], left[4] / each[4], left[5] / each[5]], r).map((c, e) => c + left[e] / STEER.force), aside = want.map((c, e) => c - dot(want, along) * along[e]), a = Math.hypot(...aside) || 1, to = aside.map((c) => c / a), twist = cross(r, to);
    const best = dot(want, to) / (1 / STEER.force ** 2 + (twist[0] / each[3]) ** 2 + (twist[1] / each[4]) ** 2 + (twist[2] / each[5]) ** 2 + 1e-9), by = Math.min(best, FEATHER.lift * size * grips[l]);
    for (let e = 0; e < 3; e++) { left[e] -= by * to[e] / STEER.force; left[3 + e] -= by * twist[e] / each[3 + e]; s.lifts[3 * l + e] += (by * to[e] - s.lifts[3 * l + e]) * ease; }
    const now3 = [s.lifts[3 * l], s.lifts[3 * l + 1], s.lifts[3 * l + 2]], turn3 = cross(r, now3); for (let e = 0; e < 3; e++) { lift[e] += now3[e]; lift[3 + e] += turn3[e]; }
  }
  // the water, in steps
  const h = dt / STEPS, gone = [0, 0, 0], turned = [0, 0, 0];
  for (let step = 0; step < STEPS; step++) {
    const f = pushed(body, n, v, w);
    for (let e = 0; e < 3; e++) { let push = lift[e], twist = lift[3 + e] - held[e]; for (let l = 0; l <= LIMB_COUNT; l++) { const g = l < LIMB_COUNT ? s.grips[l] : 1; push += g * f[6 * l + e]; twist += g * f[6 * l + 3 + e]; } momentum[e] += h * push; spin[e] += h * twist; }
    v = moving(); w = solved(angular, spin);
    gone[0] += h * (v[0] - drift[0] - w[1] * com[2] + w[2] * com[1]); gone[1] += h * (v[1] - drift[1] - w[2] * com[0] + w[0] * com[2]); gone[2] += h * (v[2] - drift[2] - w[0] * com[1] + w[1] * com[0]);
    for (let e = 0; e < 3; e++) turned[e] += h * w[e];
  }
  const went = qrot(q, gone); s.momentum = qrot(q, momentum); s.spin = qrot(q, spin); s.velocity = [went[0] / dt, went[1] / dt, went[2] / dt];
  const by = qrot(q, turned); s.turning = [by[0] / dt, by[1] / dt, by[2] / dt]; s.q = qmul(qexp(by), qmul(s.q, qexp([turn[0] * dt, turn[1] * dt, turn[2] * dt]))); s.pose = pose;
  return went;
}
// a swimmer's state on its own, for swimming on from without moving the one it is of
export const copied = (s) => ({ ...s, velocity: [...s.velocity], momentum: [...s.momentum], spin: [...s.spin], grips: [...s.grips], lifts: Object.values(s.lifts) });
// the water stopping the hips along a unit way `n`, at a wall, the floor or the surface: no speed left into it
export function stopped(s, n, kg = BODY_MASS) {
  const into = dot(s.velocity, n); if (into <= 0) return;
  for (let e = 0; e < 3; e++) { s.velocity[e] -= into * n[e]; s.momentum[e] -= into * n[e] * kg; }
}

const DRIFTS = 1.5;
// What a stroke can do: swum on and on from rest, its turn held as recorded and its limbs steering head first, and the way
// it drifts left alone, whichever carries it faster (head first unless the other is DRIFTS times as fast): where it carries the body in the frame it was recorded in ({ way: a unit vector, speed: m/s }). `channels(phase)`: its
// channel values; `period`, s; `hips(x)`: the hips' recorded turn of channel values
export function reachOf(body, channels, period, hips, heading, { loops = 3, fps = 30, power = 1 } = {}) {
  const n = Math.max(8, Math.round(period * fps)), dt = period / n, poses = [], turns = [];
  for (let i = 0; i < n; i++) { const x = channels(2 * Math.PI * i / n); poses.push({ pose: body.pose(x), q: hips(x) }); }
  for (let i = 0; i < n; i++) turns.push(qlog(qmul(qconj(poses[(i + n - 1) % n].q), qmul(qexp([0, heading * dt, 0]), poses[i].q))).map((c) => c / dt));
  const run = (way) => {
    const s = afloat(poses[n - 1].q), sum = [0, 0, 0]; s.pose = poses[n - 1].pose; let yaw = 0;
    for (let i = 0; i < loops * n; i++) {
      const k = i % n, ahead = way && qrot(qexp([0, yaw, 0]), way); yaw += heading * dt;
      const kept = qmul(qexp([0, yaw, 0]), poses[k].q);
      swim(body, s, poses[k].pose, turns[k], { velocity: ahead && ahead.map((c) => 3 * c), toward: [0, 0, 0] }, dt, power);
      s.q = kept; s.spin = [0, 0, 0];
      if (i >= (loops - 1) * n) { const v = qrot(qexp([0, -yaw, 0]), s.velocity); for (let e = 0; e < 3; e++) sum[e] += v[e] / n; }
    }
    return sum;
  };
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((c) => c / l); }, head = unit(poses.reduce((a, { q }) => { const u = qrot(q, [0, 1, 0]); return a.map((c, e) => c + u[e]); }, [0, 0, 0]));
  const led = run(head), drifts = run(unit(run(null))), fast = Math.hypot(...drifts) > DRIFTS * Math.max(0, dot(led, head)) ? drifts : led;
  return { way: unit(fast), speed: Math.hypot(...fast) };
}
