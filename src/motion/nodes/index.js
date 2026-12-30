// The built-in nodes (nodes.js defineNode), general parts a user wires into behaviours of their own: the action layer and
// the player's view, the scene asked, values eased and charged, the Character turned, and things thrown or held.
import { defineNode } from '../nodes.js';
import { springTo } from '../spring.js';
import { CANONICAL_RIGHT } from '../handedness.js';
import { bool, event, list, number, point, props, rotation, text, vector } from '../interface.js';

const GRAVITY = 9.81, DEG = Math.PI / 180;
const add = (a, b, s = 1) => a.map((v, k) => v + b[k] * s), sub = (a, b) => a.map((v, k) => v - b[k]);
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

defineNode({
  kind: 'action', category: 'input', label: 'Action', role: 'input',
  describe: "A named action of the action layer, as keys, a pad or touch ask it: its value, whether it is held, pressed or released this step and for how long held; with a prompt, it is offered while the node runs, its prompt saying what it does now",
  interface: {
    inputs: { action: text({ default: 'jump', description: 'The action, by id' }), prompt: text({ description: 'What it does while not held, shown as its prompt; none: not offered' }), promptHeld: text({ description: 'What letting it go does while it is held' }) },
    outputs: { value: number(), held: bool(), pressed: event(), released: event(), heldFor: number({ description: 's' }) },
  },
  impl: { js: ({ actions, prompt }, i) => {
    const held = actions.held(i.action);
    if (i.prompt) prompt(i.action, held && i.promptHeld ? i.promptHeld : i.prompt);
    return { value: actions.value(i.action), held, pressed: actions.pressed(i.action) ? 1 : null, released: actions.released(i.action) ? 1 : null, heldFor: actions.heldFor(i.action) };
  } },
});

defineNode({
  kind: 'view-ray', category: 'input', label: 'View Ray', role: 'input',
  describe: "The player's view as a ray: where the camera is and the way it looks; without a player's view, from the Character's eyes the way it faces. With `past`, it starts level with the Character, as a third-person aim does, so nothing between the camera and the Character is aimed at",
  interface: { inputs: { past: bool({ default: false, description: 'Start the ray level with the Character rather than at the camera' }) }, outputs: { from: point(), dir: vector() } },
  impl: { js: ({ view, character: c }, { past }) => {
    if (!view) return { from: add(c.at, [0, 1.6, 0]), dir: [Math.sin(c.heading), 0, Math.cos(c.heading)] };
    const d = unit(view.dir), level = Math.max(0, dot(sub(c.at, view.from), d));
    return past ? { from: add(view.from, d, level), dir: d } : view;
  } },
});

defineNode({
  kind: 'raycast', category: 'input', label: 'Scene Raycast',
  describe: 'A ray cast into the scene: whether it hits, where (its far end when it does not), the surface there and its tags',
  interface: {
    inputs: { from: point(), dir: vector({ default: [0, 0, 1] }), far: number({ min: 0, default: 80, description: 'm' }) },
    outputs: { hit: bool(), at: point(), normal: vector(), tags: list(text()) },
  },
  impl: { js: ({ world, see, seeing }, { from, dir, far }) => {
    const d = unit(dir), hit = world?.ray(from, d, far), at = hit?.at ?? add(from, d, far);
    if (seeing) see({ kind: 'ray', at: [...from], to: [...at], normal: hit?.normal, role: hit ? 'hit' : 'probe' });
    return { hit: !!hit, at: [...at], normal: hit?.normal ?? [0, 1, 0], tags: hit?.tags ?? [] };
  } },
});

// (m: SAMPLE between the ground's samples ahead; RISER, the least rise that is a face, not a slope or a step walked;
// FALL, the least fall that is an edge; DEEP, the least fall under an edge that is a gap's; FOOTING, how far under the
// ground here a gap's far side may lie; ACROSS, the widest gap looked over; ROOF, the highest headroom measured)
const OBSTACLE = { SAMPLE: 0.05, RISER: 0.25, FALL: 0.4, DEEP: 0.9, FOOTING: 0.5, ACROSS: 4, ROOF: 3 };
defineNode({
  kind: 'obstacle-ahead', category: 'input', label: 'Obstacle Ahead', role: 'input',
  describe: "What lies ahead along the way the Character goes (else faces), from the World's ground: the first face's height over the ground here, its distance and its depth (thin to vault, deep to climb onto), the width of a gap past an edge with footing across, the drop past an edge with none, and the least headroom over the way; each 0 when there is none",
  interface: {
    inputs: { far: number({ min: 0, default: 2.5, description: 'How far ahead it looks, m' }) },
    outputs: { height: number({ description: 'm' }), distance: number({ description: 'm' }), depth: number({ description: 'm' }), gap: number({ description: 'm' }), drop: number({ description: 'm' }), headroom: number({ description: 'm, at most 3' }) },
  },
  impl: { js: ({ world, character: c, see, seeing }, { far }) => {
    const out = { height: 0, distance: 0, depth: 0, gap: 0, drop: 0, headroom: OBSTACLE.ROOF };
    if (!world?.ground) return out;
    const { SAMPLE, RISER, FALL, DEEP, FOOTING, ACROSS, ROOF } = OBSTACLE, [vx, , vz] = c.velocity ?? [0, 0, 0], moving = Math.hypot(vx, vz) > 0.3;
    const h = moving ? Math.atan2(vx, vz) : c.heading, at = (d) => [c.at[0] + Math.sin(h) * d, c.at[2] + Math.cos(h) * d];
    const here = world.ground(c.at[0], c.at[2]) ?? 0, rise = (d) => (world.ground(...at(d)) ?? -Infinity) - here;
    const first = (from, to, hit) => { for (let d = from; d <= to; d += SAMPLE) if (hit(d)) return d; return null; };
    const face = first(SAMPLE, far, (d) => rise(d) - rise(d - SAMPLE) > RISER && rise(d) > RISER);
    const edge = first(SAMPLE, face ?? far, (d) => rise(d - SAMPLE) - rise(d) > FALL);
    if (face !== null) {
      out.height = rise(face + SAMPLE); out.distance = face;
      out.depth = (first(face, face + ACROSS, (d) => rise(d) < out.height - RISER) ?? face + ACROSS) - face;
    } else if (edge !== null) {
      const across = -rise(edge + SAMPLE) > DEEP ? first(edge, edge + ACROSS, (d) => rise(d) > -FOOTING) : null;
      out.distance = edge;
      if (across !== null) out.gap = across - edge; else out.drop = -rise(edge + SAMPLE);
    }
    if (world.ray) for (let d = 0; d <= far; d += 4 * SAMPLE) { const [x, z] = at(d), g = world.ground(x, z) ?? here, hit = world.ray([x, g + SAMPLE, z], [0, 1, 0], ROOF); if (hit) out.headroom = Math.min(out.headroom, hit.at[1] - g); }
    if (seeing) { const [x, z] = at(out.distance); see({ kind: 'ray', at: [c.at[0], here + 0.3, c.at[2]], to: [x, here + 0.3 + out.height, z], role: out.distance ? 'hit' : 'probe' }); }
    return out;
  } },
});

defineNode({
  kind: 'smooth', category: 'utility', label: 'Smooth',
  describe: 'A point eased toward its input on a critically damped spring: it follows without ever jumping',
  interface: { inputs: { value: point(), halflife: number({ min: 0, default: 0.1, description: 's it takes to follow half way' }) }, outputs: { value: point() }, state: { at: null } },
  impl: { js: ({ time }, { value, halflife }, s) => {
    s.at ??= value.map((v) => [v, 0]);
    if (halflife > 0) s.at.forEach((xv, k) => springTo(xv, value[k], halflife, time.dt)); else s.at = value.map((v) => [v, 0]);
    return { value: s.at.map(([v]) => v) };
  } },
});

// (a charge's amount settles half way onto the steady draw in its time over SETTLE)
const SETTLE = 8;
defineNode({
  kind: 'charge', category: 'utility', label: 'Charge',
  describe: 'An amount drawn up while pulled, as far as it is pulled (a key all the way over its time, a trigger as far as it is pressed), eased back once let go: a throw wound up, a jump charged. Raised while held and for a while after',
  interface: {
    inputs: { pull: number({ min: 0, max: 1 }), time: number({ min: 0.01, default: 0.8, description: 's a full charge takes' }), letGo: number({ min: 0, max: 1, default: 0.1, description: 'The pull under which it is let go' }),
      fall: number({ min: 0.01, default: 0.2, description: 's it eases back over' }), follow: number({ min: 0, default: 1.1, description: 's it stays raised after it is let go' }) },
    outputs: { amount: number(), power: number({ description: 'The amount, or as it was let go' }), held: bool(), raised: bool(), released: event() },
    state: { amount: 0, rate: 0, drawn: 0, peak: 0, held: false, since: 1e9 },
  },
  impl: { js: ({ time: { dt } }, i, s) => {
    let released = null;
    if (i.pull > i.letGo) {
      if (!s.held) Object.assign(s, { held: true, drawn: s.amount, rate: 0 });
      s.drawn += Math.max(0, Math.min(i.pull - s.drawn, dt / i.time));
      // (the amount follows the steady draw on a short spring, so it starts and settles without a corner)
      const xv = [s.amount, s.rate]; springTo(xv, s.drawn, i.time / SETTLE, dt); [s.amount, s.rate] = xv;
    } else {
      if (s.held) { Object.assign(s, { held: false, since: 0, peak: s.amount }); released = s.peak; }
      s.since += dt;
      const u = Math.min(1, s.since / i.fall);
      s.amount = s.peak * (1 - u * u * (3 - 2 * u));
    }
    return { amount: s.amount, power: s.held ? s.amount : s.peak, held: s.held, raised: s.held || s.since < i.follow, released };
  } },
});

defineNode({
  kind: 'angles', category: 'utility', label: 'Angles',
  describe: "Which way a point lies from the Character: its yaw from the way the Character faces (to the right positive) and its pitch (up positive), degrees, measured from a height over its feet",
  interface: { inputs: { target: point(), height: number({ default: 1.4, description: 'm over its feet it is measured from' }) }, outputs: { yaw: number({ description: 'degrees' }), pitch: number({ description: 'degrees' }) } },
  impl: { js: ({ character: { at, heading } }, { target, height }) => {
    const d = sub(target, add(at, [0, height, 0]));
    return { yaw: wrap(Math.atan2(d[0], d[2]) - heading) / DEG * CANONICAL_RIGHT, pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) / DEG };
  } },
});

defineNode({
  kind: 'map-range', category: 'utility', label: 'Map Range',
  describe: "A number from one range into another, as Blender's Map Range: a Clip's time from an angle, a weight from a distance",
  interface: {
    inputs: { value: number(), fromMin: number({ default: 0 }), fromMax: number({ default: 1 }), toMin: number({ default: 0 }), toMax: number({ default: 1 }), clamp: bool({ default: true, description: 'Kept within the range it maps into' }) },
    outputs: { result: number() },
  },
  impl: { js: (_, i) => {
    const u = i.fromMax === i.fromMin ? 0 : (i.value - i.fromMin) / (i.fromMax - i.fromMin);
    return { result: i.toMin + (i.toMax - i.toMin) * (i.clamp ? Math.max(0, Math.min(1, u)) : u) };
  } },
});

// (BACK: degrees a seated aim comes back inside its reach before it is within it again; FACED: rad past its slack that still reads as faced)
const BACK = 10, FACED = 0.1;
defineNode({
  kind: 'face-toward', category: 'gameplay', label: 'Face Toward',
  describe: 'While on, the Character turns toward a point only as far as its spine cannot: the spine takes the first part of the turn (its slack), the feet the rest, from the next step. With an offset it faces that far to the right of the point, side on (an archer). `within` is the point turned about the Character into `reach` of its facing, so what aims along it comes round as the body turns rather than reaching behind it. Seated, it cannot turn: past `reach` the point is out of reach',
  interface: { inputs: { target: point(), on: bool({ default: true }), slack: number({ min: 0, max: 180, default: 70, description: 'Degrees the spine turns before the feet do' }),
    offset: number({ min: -180, max: 180, default: 0, description: 'Degrees to the right of the point it faces' }),
    reach: number({ min: 0, max: 180, default: 90, description: 'Degrees off its facing the upper body reaches the point by turning' }) },
    outputs: { faced: bool({ description: 'Facing the point within its slack, the turn done; seated, the point within reach' }), reaches: bool({ description: 'The point within reach: always when it can turn, seated within reach' }), within: point({ description: 'The point, turned about the Character into reach of its facing' }) }, state: { reaches: true, side: 1 } },
  impl: { js: ({ character: { at, heading, seated }, faceTo }, { target, on, slack, offset, reach }, s) => {
    const aim = Math.atan2(target[0] - at[0], target[2] - at[2]) + offset * DEG * CANONICAL_RIGHT, d = wrap(aim - heading), limit = slack * DEG;
    // (back within reach only BACK degrees inside it, so an aim at the edge does not flicker)
    s.reaches = !seated || Math.abs(d) < (reach - (s.reaches ? 0 : BACK)) * DEG;
    if (on) faceTo(Math.abs(d) <= limit ? heading : aim - Math.sign(d) * limit);
    // (held at the edge of reach on the side it left by, so an aim swung round behind does not jump across)
    if (Math.abs(d) <= reach * DEG) s.side = Math.sign(d) || 1;
    const past = Math.abs(d) <= reach * DEG ? 0 : d - s.side * reach * DEG, x = target[0] - at[0], z = target[2] - at[2];
    const within = [at[0] + x * Math.cos(past) - z * Math.sin(past), target[1], at[2] + x * Math.sin(past) + z * Math.cos(past)];
    return { faced: seated ? s.reaches : Math.abs(d) <= limit + FACED, reaches: s.reaches, within };
  } },
});

// ---- flight under gravity
// where a body leaving `from` at `velocity` is after `t` s
const flown = (from, velocity, t, g) => [from[0] + velocity[0] * t, from[1] + velocity[1] * t - g * t * t / 2, from[2] + velocity[2] * t];
const towards = (world, a, b) => { const d = sub(b, a), far = Math.hypot(...d); return far > 0 ? world?.ray(a, d.map((x) => x / far), far) : null; };
// (what a ray from a to b meets past the bodies named in `own`: one of a node's arrows flies through those it shot before)
function clearOf(world, a, b, own) {
  let from = a;
  for (let k = 0; k < 8; k++) {
    const hit = towards(world, from, b);
    if (!hit || !own.has(hit.data?.name)) return hit;
    if (Math.hypot(...sub(b, hit.at)) < 2e-3) return null;
    from = add(hit.at, unit(sub(b, from)), 1e-3);
  }
  return null;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const qmul = ([aw, ax, ay, az], [bw, bx, by, bz]) => [aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw];
// (a point turned by q [w, x, y, z], and q undone)
const qrot = (q, v) => qmul(qmul(q, [0, ...v]), [q[0], -q[1], -q[2], -q[3]]).slice(1), undo = (q) => [q[0], -q[1], -q[2], -q[3]];
const spun = (q, w, dt) => { const a = Math.hypot(...w) * dt; if (a < 1e-9) return q; const s = Math.sin(a / 2) / (a / dt); const r = qmul([Math.cos(a / 2), w[0] * s, w[1] * s, w[2] * s], q), l = Math.hypot(...r); return r.map((v) => v / l); };

// ---- a rolling body: a ball of `radius` thrown, bouncing off what it meets and rolling on the ground until it rests
// (STAYS m/s: a bounce slower than this stays on the ground; REST m/s: slower on the ground, it lies still; STRIKE m/s:
// a hit at least this fast is reported; FOOT m: a kicking bone's reach; SLOP m it may sit into the ground; SETTLES m/s: one
// glancing off slower than this lies where it is, on a surface facing up past FLOOR)
const STAYS = 0.6, REST = 0.06, STRIKE = 1.5, FOOT = 0.07, SLOP = 0.02, SETTLES = 1.5, FLOOR = 0.7;
// a hit of the body moving at `v` on a surface of normal `n`: bounced back by `bounce`, sliding on less by its scrape
// v glancing off a surface of normal n: `bounce` of its speed into it kept away from it, and its speed along it slowed by
// as much as the hit's whole push into it, as by friction
// (a velocity turned by yaw about up and pitch up from level, radians, its speed kept and never past straight up or down)
function turned(v, yaw, pitch) {
  const speed = Math.hypot(...v), level = Math.hypot(v[0], v[2]), y = Math.atan2(v[0], v[2]) + yaw;
  const up = Math.max(-1.5, Math.min(1.5, Math.atan2(v[1], level) + pitch));
  return [Math.sin(y) * Math.cos(up) * speed, Math.sin(up) * speed, Math.cos(y) * Math.cos(up) * speed];
}
function glanced(v, n, bounce) {
  const into = Math.min(0, dot(v, n)), along = sub(v, n.map((x) => x * into)), slide = Math.hypot(...along), slowed = Math.max(0, slide + (1 + bounce) * into);
  return add(along.map((x) => (slide > 0 ? x * slowed / slide : 0)), n, -bounce * into);
}
function bounced(v, n, bounce) {
  const into = dot(v, n); if (into >= 0) return v;
  const kept = into * -bounce < STAYS ? 0 : -bounce * into, along = sub(v, n.map((x) => x * into));
  return add(along.map((x) => x * (1 - 0.2 * Math.min(1, -into / 5))), n, kept);
}
// one body moved `dt` s: under gravity, through the scene a ray at a time, onto and along the ground; what it struck, if hard
function rolled(world, p, i, r, dt) {
  const own = (hit) => hit && hit.data?.name !== p.name && hit;
  p.velocity[1] -= i.gravity * dt;
  const step = p.velocity.map((v) => v * dt), far = Math.hypot(...step);
  let struck = null;
  const hit = far > 1e-9 && own(world?.ray(p.at, step.map((x) => x / far), far + r));
  if (hit) {
    const n = hit.normal ?? [0, 1, 0], speed = -dot(p.velocity, n);
    if (speed > STRIKE) struck = { at: [...hit.at], tags: hit.tags ?? [], data: hit.data ?? null, momentum: p.velocity.map((v) => v * i.mass) };
    p.at = add(hit.at, n, r); p.velocity = bounced(p.velocity, n, i.bounce);
  } else p.at = add(p.at, step);
  // (on the ground: kept on it, slowed by rolling, turning as it rolls)
  const below = own(world?.ray(p.at, [0, -1, 0], r + SLOP)), n = below?.normal ?? [0, 1, 0];
  if (below) {
    p.at = add(below.at, n, r); p.velocity = bounced(p.velocity, n, i.bounce);
    const speed = Math.hypot(...p.velocity), slowed = Math.max(0, speed - i.rolling * i.gravity * dt);
    p.velocity = p.velocity.map((v) => (speed > 0 ? v * slowed / speed : 0));
    p.spin = cross(n, p.velocity).map((v) => v / r);
    if (slowed < REST && dot(n, [0, 1, 0]) > 0.8) Object.assign(p, { velocity: [0, 0, 0], spin: [0, 0, 0], resting: true });
  }
  p.turn = spun(p.turn, p.spin, dt);
  return struck;
}
// the kicking bones' pushes on a body lying or rolling: each bone a ball of FOOT moving as it has since the step before
function kicked(p, feet, r, bounce) {
  for (const { at, velocity } of feet) {
    const d = sub(p.at, at), gap = Math.hypot(...d); if (gap > r + FOOT || gap < 1e-6) continue;
    const n = d.map((x) => x / gap), closing = dot(sub(velocity, p.velocity), n); if (closing <= 0) continue;
    p.velocity = add(p.velocity, n, (1 + bounce) * closing); p.at = add(at, n, r + FOOT); p.resting = false;
  }
}

defineNode({
  kind: 'ballistic', category: 'gameplay', label: 'Ballistic',
  describe: "A throw toward a target under gravity: the velocity it leaves at, as fast as its power gives within its speeds, aimed on the lower arc that lands on the target at full power (a weaker throw falls short), or along the way given (an arrow leaves where it points), with where to point for that arc; traced through the scene a ray a step, its arc and where it hits",
  interface: {
    inputs: { from: point(), target: point(), slowest: number({ min: 0, default: 12, description: 'm/s at no power' }), fastest: number({ min: 0, default: 55, description: 'm/s at full power' }),
      power: number({ min: 0, max: 1, default: 1 }), along: vector({ description: 'The way it leaves, as an arrow leaves where it points; none (zero): on the arc to the target' }), gravity: number({ default: GRAVITY }), trace: bool({ default: true, description: 'Whether it traces its arc' }),
      flight: number({ min: 0, default: 6, description: 's it traces at most' }), step: number({ min: 0.005, default: 1 / 15, description: 's between its points' }) },
    outputs: { velocity: vector(), aim: point({ description: 'Where to point for the arc to the target: as far as the target, raised by its pitch' }), points: list(point()), hit: bool(), at: point(), normal: vector(),
      time: number({ description: 's it flies to where it lands (its flight, landing nowhere)' }) },
  },
  impl: { js: ({ world, see, seeing }, i) => {
    const { from, target, gravity: g } = i, full = i.fastest, v = i.slowest + (full - i.slowest) * i.power, d = sub(target, from), x = Math.hypot(d[0], d[2]), y = d[1];
    const root = full ** 4 - g * (g * x * x + 2 * y * full * full);
    const pitch = root >= 0 && x > 1e-6 ? Math.atan((full * full - Math.sqrt(root)) / (g * x)) : Math.atan2(y, x);
    const way = [d[0] / (x || 1) * Math.cos(pitch), Math.sin(pitch), d[2] / (x || 1) * Math.cos(pitch)], aim = add(from, way, Math.hypot(...d));
    const length = Math.hypot(...i.along), velocity = (length > 1e-6 ? i.along.map((c) => c / length) : way).map((c) => c * v);
    if (!i.trace) return { velocity, aim, points: [], hit: false, at: [...target], normal: [0, 1, 0], time: 0 };
    const points = [[...from]], count = Math.ceil(i.flight / i.step);
    let hit = null, time = i.flight;
    for (let k = 1; k <= count && !hit; k++) {
      const next = flown(from, velocity, k * i.step, g), was = points.at(-1);
      hit = towards(world, was, next);
      if (hit) time = (k - 1 + Math.hypot(...sub(hit.at, was)) / (Math.hypot(...sub(next, was)) || 1)) * i.step;
      points.push(hit ? [...hit.at] : next);
    }
    // (a fixed count, the rest at its end, so what draws it moves in place)
    while (points.length <= count) points.push([...points.at(-1)]);
    if (seeing) { see({ kind: 'line', points: points.map((p) => [...p]), role: 'probe' }); if (hit) see({ kind: 'circle', at: [...hit.at], normal: hit.normal ?? [0, 1, 0], radius: 0.06, role: 'hit' }); }
    return { velocity, aim, points, hit: !!hit, at: hit ? [...hit.at] : [...points.at(-1)], normal: hit?.normal ?? [0, 1, 0], time };
  } },
});

defineNode({
  kind: 'projectiles', category: 'gameplay', label: 'Projectiles',
  describe: 'Bodies thrown on an event at a velocity, flying under gravity through the scene, each a prop along its flight. One sticks where it hits, as an arrow does, until its time is up; rolling, it bounces off what it meets and rolls along the ground until it lies still, and the kicking bones push it as they touch it. Kept, one lies where it stopped as an item until a Character picks it up and takes it',
  interface: {
    inputs: { fire: event(), from: point(), velocity: vector(), gravity: number({ default: GRAVITY }), life: number({ min: 0, default: 6, description: 's one flies at most' }),
      stuck: number({ min: 0, default: 4, description: 's one stays where it hit' }), keep: bool({ description: 'Whether one stays where it stopped until taken' }),
      mass: number({ min: 0, default: 0.03, description: 'kg each, what a hit pushes with' }),
      roll: bool({ description: 'Whether one bounces and rolls, as a stone does, instead of sticking where it hits; a ball of its size\'s first' }),
      bounce: number({ min: 0, max: 1, default: 0.35, description: 'The share of its speed into what it meets a rolling one keeps bouncing off' }),
      rolling: number({ min: 0, default: 0.25, description: 'How hard the ground holds back a rolling one, as a share of its weight: low on stone, high in grass' }),
      kickers: list(text(), { default: [], description: 'The bones whose touch pushes a rolling one, as feet kick a stone' }),
      into: { type: 'unknown', default: { target: 65, ground: 88 }, description: "What one that does not roll sticks into, by tag, and how many degrees off square it still sticks: a target squarely, turf at almost any angle; off anything else it glances, as off stone" },
      pushes: { type: 'unknown', description: "What another node's projectiles struck (its struck): one of these it struck is pushed by the momentum it struck with" },
      lying: list(point(), { default: [], description: 'Rolling ones lying still when it starts, kept as ones that landed' }),
      item: text({ default: '', description: 'The Item a kept one is laid as where it stopped, for a pick to find and a node to take' }),
      turn: { type: 'unknown', description: 'One steered in flight: { name, yaw, pitch }, radians it turns by this step, its speed kept (an arrow guided by the view)' },
      look: { type: 'unknown', description: 'How one looks, as it was when fired: props laid along it by their two points, from its tail toward its tip (an arrow of pieces of the model); else its asset' }, asset: text({ default: 'cylinder' }), size: vector({ default: [0.02, 0.75, 0.02], description: 'Its prop\'s scale; its length the y' }), colour: text({ default: '#c9a36b' }) },
    outputs: { props: props(), hit: event(), landed: point({ description: 'Where the last one hit' }), from: point({ description: 'Where one leaves from now, as what holds it is drawn: for an aim to start from' }),
      flying: { type: 'unknown', description: 'Each one now, newest last: { name, at, velocity, age, stuck }: stuck once it stopped where it hit or lies, age its s since fired, or since it stopped; for a camera to follow' },
      struck: { type: 'unknown', description: 'What the last one hit this step, else null: { at, tags, data } as the World answers a ray, and the momentum it hit with (kg m/s)' },
      collected: event({ description: 'Kept ones taken this step, how many' }) },
    state: { flying: [], landed: [0, 0, 0], next: 0, feet: null, laid: false },
  },
  impl: { js: ({ world, time: { dt }, name, things, pose }, i, s) => {
    let hit = null, struck = null, collected = 0;
    const r = i.size[0] / 2, body = (at, velocity, more) => ({ name: `${name} ${s.next++}`, at: [...at], velocity: [...velocity], turn: [1, 0, 0, 0], spin: [0, 0, 0], age: 0, ...more });
    if (!s.laid) { s.laid = true; if (i.roll) s.flying.push(...i.lying.map((at) => body(at, [0, 0, 0], { resting: true }))); }
    if (i.fire !== null && i.fire !== undefined) s.flying.push(body(i.from, i.velocity, { from: [...i.from], launched: [...i.velocity], flown: 0, stuck: false, look: i.look ?? null }));
    // (one struck by another's: pushed by the momentum it struck with, as heavy as this one is)
    // (one steered turns from where it is, flying on from there)
    const steered = i.turn?.name && s.flying.find((p) => p.name === i.turn.name && !p.stuck && !p.on && p.launched);
    if (steered) { const v = turned(steered.velocity, i.turn.yaw, i.turn.pitch); Object.assign(steered, { from: [...steered.at], launched: v, flown: 0, velocity: v }); }
    const pushed = i.pushes?.data?.name && s.flying.find((p) => p.name === i.pushes.data.name);
    if (pushed) Object.assign(pushed, { velocity: add(pushed.velocity, i.pushes.momentum, 1 / i.mass), resting: false });
    // (each kicking bone where it is and how fast it moves)
    const feet = i.kickers.map((bone, k) => { const at = pose.at(bone), was = s.feet?.[k]; return at && { at, velocity: was && dt > 0 ? sub(at, was).map((v) => v / dt) : [0, 0, 0] }; }).filter(Boolean);
    s.feet = i.kickers.map((bone) => pose.at(bone));
    const taken = (p) => (p.stuck || p.resting) && things[p.name]?.taken, own = new Set(s.flying.map((p) => p.name));
    s.flying = s.flying.filter((p) => {
      p.age += dt;
      if (taken(p)) { collected++; return false; }
      if (i.roll) {
        kicked(p, feet, r, i.bounce);
        if (p.resting) return true;
        const into = rolled(world, p, i, r, dt);
        if (into) { s.landed = [...into.at]; hit = 1; struck = into; }
        return i.keep || p.age < i.life;
      }
      // (one stuck into something moves with it, held in its frame, while it is there)
      const on = p.on && world?.frame?.(p.on.id);
      if (on) Object.assign(p, { at: add(on.at, qrot(on.turn, p.on.at)), velocity: qrot(on.turn, p.on.way) });
      else if (p.on && world?.frame) p.on = null;
      if (p.stuck) return i.keep || p.age < i.stuck;
      if (p.age > i.life) return false;
      p.flown += dt;
      const at = flown(p.from, p.launched, p.flown, i.gravity);
      p.velocity = [p.launched[0], p.launched[1] - i.gravity * p.flown, p.launched[2]];
      const into = clearOf(world, p.at, at, own);
      if (!into) { p.at = at; return true; }
      // (it sticks into what it can, met squarely enough; else it glances off, the surface dragging on it as hard as it was
      // driven in, and once too slow to fly on lies where it is on a floor, or falls from a wall)
      const n = into.normal ?? [0, 1, 0], square = -dot(unit(p.velocity), n), tags = into.tags ?? [];
      const sticks = tags.some((t) => t in i.into && square >= Math.cos(i.into[t] * DEG)), after = sticks ? [0, 0, 0] : glanced(p.velocity, n, i.bounce);
      s.landed = [...into.at]; hit = 1; struck = { at: [...into.at], tags, data: into.data ?? null, momentum: sub(p.velocity, after).map((v) => v * i.mass) };
      const along = sub(after, n.map((x) => x * dot(after, n)));
      const held = (f) => f && into.id !== undefined && { id: into.id, at: qrot(undo(f.turn), sub(into.at, f.at)), way: qrot(undo(f.turn), p.velocity) };
      if (sticks) Object.assign(p, { at: [...into.at], stuck: true, age: 0, on: held(into.frame) });
      else if (Math.hypot(...after) < SETTLES && n[1] > FLOOR) Object.assign(p, { at: add(into.at, n, r), stuck: true, age: 0, velocity: Math.hypot(...along) > 1e-6 ? along : sub(p.velocity, n.map((x) => x * dot(p.velocity, n))) });
      else { const from = add(into.at, n, r); Object.assign(p, { at: from, from, launched: after, flown: 0, velocity: after }); }
      return true;
    });
    // (each along its flight, its tip where it is; a rolling one at its centre, turned as it has rolled)
    const laid = (p) => (p.stuck || p.resting) && i.keep && i.item && { name: p.name, tags: ['item', i.item], data: { name: p.name } };
    // (one stuck into something drawn in its frame, as it is drawn)
    const props = s.flying.flatMap((p) => {
      // (a rolling one in the scene as it moves, for another's to strike)
      if (i.roll) return { id: p.name, asset: i.asset, at: [...p.at], rotation: [...p.turn], scale: [...i.size], colour: i.colour, tags: ['projectile'], data: { name: p.name }, ...laid(p) };
      const tip = p.on ? p.on.at : p.at, d = unit(p.on ? p.on.way : p.velocity), on = p.on && { on: p.on.id };
      // (its look as it was held, its points now in the scene or the thing it stuck in rather than the hand's bone)
      if (p.look?.length) return p.look.map(({ bone, ...look }, k) => ({ ...look, id: `${p.name}:${k}`, ...on, points: [add(tip, d, -i.size[1]), [...tip]], ...(k === 0 && laid(p)) }));
      return { id: p.name, asset: i.asset, ...on, at: add(tip, d, -i.size[1] / 2), rotation: fromUp(d), scale: [...i.size], colour: i.colour, ...laid(p) };
    });
    const flying = s.flying.map((p) => ({ name: p.name, at: [...p.at], velocity: [...p.velocity], age: p.age, stuck: !!(p.stuck || p.resting) }));
    return { props, flying, hit, landed: [...s.landed], from: [...i.from], struck, collected: collected || null };
  } },
});

defineNode({
  kind: 'attach-prop', category: 'gameplay', label: 'Attach Prop',
  describe: 'An asset held by a bone: placed in its frame each step, as a sword in a hand or a hat on a head',
  interface: {
    inputs: { asset: text({ default: 'box' }), bone: text({ default: 'RightWrist', description: 'The bone that holds it, by its own name or a canonical one; RightGrip or LeftGrip, a hand\'s grip socket: x along the closed fist, y along the fingers, z out of the palm' }), at: vector({ description: 'm, in the bone\'s frame' }), rotation: rotation(), scale: vector({ default: [0.05, 0.05, 0.05] }), colour: text({ default: '#888888' }), on: bool({ default: true }) },
    outputs: { props: props() },
  },
  impl: { js: (ctx, i) => ({ props: i.on ? [{ asset: i.asset, ...placed(ctx, i), scale: [...i.scale], colour: i.colour }] : [] }) },
});

// a prop's place in its bone's frame: in a hand's grip socket (RightGrip, LeftGrip), the hand's, the prop placed in it
function placed(ctx, { bone, at, rotation }) {
  const side = /^(Right|Left)Grip$/.exec(bone)?.[1], grip = side && ctx.pose.grip(side);
  if (!grip) return { bone: ctx.pose.name(bone), at: [...at], rotation: [...rotation] };
  return { bone: grip.bone, at: add(grip.at, qrot(grip.rotation, at)), rotation: qmul(grip.rotation, rotation) };
}

// the turn [w, x, y, z] taking up (0, 1, 0) to the unit `d`
function fromUp(d) {
  const w = 1 + d[1];
  if (w < 1e-6) return [0, 1, 0, 0];
  const q = [w, d[2], 0, -d[0]], l = Math.hypot(...q);
  return q.map((v) => v / l);
}
