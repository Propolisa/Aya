// State Machine: the Character's states and how it moves between them, as Unity's Animator and Unreal's state machines
// have them. Each state plays a Clip, or a 1D blend of Clips by a parameter (a blend space: idle, walk, jog and sprint by
// speed) kept in step on one normalised clock. A transition leaves its state (or any state) for another once all its
// conditions hold, and at its Clip's end when it waits for it, cross-fading over its blend time. Conditions read the
// Character's parameters (speed, grounded, airborne, clearance, rising, pitch, water), its actions (held or pressed) and the graph's inputs,
// by name. A state that plays nothing leaves the pose to the nodes below, so a node masked to the arms plays its actions
// over the legs' and fades them in and out. Its Clips' hips stand where they have them over the floor the body stands
// on, in place (as Unity's root baked into the pose); a state with root motion moves the body as its Clip's root
// travels and holds it there (frame move), as Unreal plays root motion; one that launches sends the body up into the
// air as it is entered (frame launch), as a jump does, to fall on the flight's gravity; one that floats stands the body
// in water under its surface (frame float), as a swimmer; one may cap how fast the body goes (frame fastest), as a crouch. A node whose mask leaves out the hips moves only its bones.
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { rotationOf, ROOT } from '../body.js';
import { qconj, qlog, qmul } from '../../corpus/analysis.js';
import { boneNamed, chainOf } from '../bones.js';
import { twoBoneIk } from '../kinematics.js';
import { springTo } from '../spring.js';
import { legsOf, legSettings, placeLegs } from './legs.js';

const Clip = z.string().default('').meta({ ref: 'clips', description: 'The Clip it plays' });
export const Condition = z.object({
  if: z.string().default('speed').meta({ title: 'If', description: "What it reads: speed, grounded, airborne (seconds in the air), clearance (the lower foot's height over the ground) or rising (below 0 falling) from the Character, an action's name, or an input's" }),
  is: z.enum(['above', 'below', 'true', 'false', 'pressed', 'released', 'held for', 'within reach']).default('above').meta({ description: 'How it reads it',
    descriptions: { above: 'More than the value', below: 'Less than the value', 'within reach': "Less than how far ahead the Clip of the state it leads to takes hold of an edge, measured from the Clip", true: 'On, or held', false: 'Off, or not held', pressed: 'Pressed this step', released: 'Let go this step', 'held for': 'Held at least the value, in seconds' } }),
  value: z.number().default(0),
}).meta({ description: 'What must hold' });
export const State = z.object({
  name: z.string().default('State'),
  clip: Clip,
  blend: z.object({
    by: z.string().default('speed').meta({ description: 'The parameter it blends by' }),
    points: z.array(z.object({ clip: Clip, at: z.number().nullable().default(null).meta({ description: "Where along the parameter it plays alone (none: by speed, its Clip's own speed, as fast as its planted feet move back)" }) })).default([]),
    pace: z.boolean().default(false).meta({ description: "By speed, the Clips play at the speed asked as Unreal's speed warping has it: each alone over its rates, faster or slower, blended to the next between, and the stride warped for the rest, so the feet keep their place on the ground" }),
    rates: z.tuple([z.number().positive(), z.number().positive()]).default([0.8, 1.3]).meta({ description: 'Paced, the slowest and fastest a Clip plays, as a share of its own speed' }),
    stride: z.boolean().default(true).meta({ description: 'Paced, past its rates the strides are scaled along the way the body goes, the cadence kept, as stride warping does' }),
  }).optional().meta({ title: 'Blend', description: 'In place of one Clip, Clips blended by a parameter, each alone at its point, kept in step' }),
  loop: z.boolean().default(true).meta({ description: 'Whether it plays again from its start when it ends' }),
  speed: z.number().positive().default(1).meta({ description: 'How fast it plays' }),
  root: z.enum(['place', 'motion']).default('place').meta({ title: 'Root', description: 'How its Clip\'s root moves the Character', descriptions: { place: 'In place: the body moves as its movement asks', motion: "Root motion: the body moves as the Clip's root does" } }),
  launch: z.number().min(0).default(0).meta({ unit: 'm/s', description: 'How fast the body leaves the ground upward as the state is entered, as a jump does (0: it stays on the ground)' }),
  fastest: z.number().min(0).nullable().default(null).meta({ unit: 'm/s', description: 'The fastest the Character moves while it plays, as a crouch is slower than a run (none: as fast as asked)' }),
  pin: z.boolean().default(true).meta({ title: 'Pin Hand', description: "Warped, the hand its Clip holds the edge with kept where it takes hold, by the arm's IK, until it lets go" }),
  warp: z.string().default('').meta({ title: 'Warp To', description: "With root motion, a sensor node by name (Obstacle Ahead) whose height and distance it is fitted to as it is entered, as motion warping does: its Clip's rise scaled to the height, and its travel up to where a hand holds the top stretched so the hand lands on the edge (none: as its Clip has it)" }),
  floats: z.number().nullable().default(null).meta({ unit: 'm', description: "In water, how far under its surface the body's floor lies while it plays, as a swimmer floats (none: on the ground under it)" }),
}).meta({ description: 'A state: what plays while the Character is in it' });
export const Transition = z.object({
  id: z.string().default('').meta({ description: "What it is known by, whatever its states are renamed: a linked State Machine's edits find it by this" }),
  from: z.string().default('Any').meta({ description: 'The state it leaves: one, an alias of several, or Any' }),
  to: z.string().default('').meta({ description: 'The state it enters' }),
  when: z.array(Condition).default([]).meta({ description: 'Its conditions, all of which must hold' }),
  end: z.boolean().default(false).meta({ title: 'At End', description: "Taken only once the state's Clip has played to its end" }),
  blend: z.number().min(0).default(0.2).meta({ unit: 's', description: 'How long it cross-fades' }),
}).meta({ description: 'A way from one state to another' });
export const Alias = z.object({
  name: z.string().default('Alias'),
  states: z.array(z.string()).default([]).meta({ description: 'The states it stands for' }),
}).meta({ description: "Several states a transition may leave from as one, as Unreal's state aliases" });
// transitions each with an id, one without given "<from>-<to>", numbered after the first of its pair
export const withIds = (transitions) => {
  const taken = new Set(transitions.map((t) => t.id).filter(Boolean));
  return transitions.map((t) => {
    if (t.id) return t;
    let id = `${t.from}-${t.to}`;
    for (let n = 2; taken.has(id); n++) id = `${t.from}-${t.to}-${n}`;
    taken.add(id);
    return { ...t, id };
  });
};

// the Character's parameters a condition or a blend reads by name
export const PARAMETERS = {
  speed: 'How fast it goes, m/s', grounded: 'Whether it stands on the ground', airborne: 'Seconds in the air',
  clearance: "The lower foot's height over the ground, m", rising: 'How fast it rises, m/s (below 0 falling)', pitch: 'How far the view looks up, radians', water: 'How deep the water it stands in is, m',
};
// the names a State Machine reads, each with how its conditions read it ('blend' for a blend's parameter)
// (what a state warped to a sensor node reads of it)
const WARPED = ['height', 'distance'];
export function namesRead({ states = [], transitions = [] }) {
  const names = new Map(), note = (name, how) => name && (names.get(name) ?? names.set(name, new Set()).get(name)).add(how);
  for (const t of transitions) for (const c of t.when) note(c.if, c.is);
  for (const s of states) if (s.blend?.points.length) note(s.blend.by, 'blend');
  for (const s of states) if (s.warp) for (const k of WARPED) note(`${s.warp}.${k}`, 'warp');
  return names;
}
// (a parameter by name: the movement's, an action's or an input's)
function read(f, name) {
  const c = f.character?.() ?? {};
  if (name in c && typeof c[name] !== 'object') return c[name];
  if (f.inputs && name in f.inputs) return f.inputs[name];
  return f.actions?.value(name) ?? 0;
}
const pressedWithin = (st, buffer, dt) => (name) => st.clock - (st.presses?.[name] ?? -Infinity) <= Math.max(buffer, dt / 2);
const holds = (f, pressedAgo) => ({ if: name, is, value }) => {
  if (is === 'pressed') return pressedAgo(name);
  if (is === 'released') return !!f.actions?.released(name);
  if (is === 'held for') return (f.actions?.heldFor(name) ?? 0) >= value;
  const v = read(f, name);
  return is === 'above' ? +v > value : is === 'below' ? +v < value : is === 'true' ? !!v && v !== 0 : is === 'false' && !v;
};
/** whether a condition holds at frame `f`, a press this step's own */
export const holding = (f) => holds(f, (name) => !!f.actions?.pressed(name));
// (each Clip a state plays and its weight at parameter value v: the two points either side, linearly)
export function weightsAt(points, v) {
  if (points.length < 2) return points.map((p) => [p.clip, 1]);
  const sorted = [...points].sort((a, b) => a.at - b.at), i = sorted.findIndex((p) => p.at > v);
  if (i <= 0) return [[sorted[i === 0 ? 0 : sorted.length - 1].clip, 1]];
  const a = sorted[i - 1], b = sorted[i], u = (v - a.at) / (b.at - a.at);
  return [[a.clip, 1 - u], [b.clip, u]];
}

defineLayer({
  kind: 'state-machine', category: 'animation', stage: 'pose', label: 'State Machine',
  describe: 'States, each playing a Clip or Clips blended by a parameter, and the transitions between them, as Unity\'s Animator has them',
  settings: z.object({
    states: z.array(State).default([]).meta({ description: 'Its states; the first is where it starts' }),
    transitions: z.array(Transition).default([]).overwrite(withIds).meta({ description: 'Its transitions, the first that holds taken' }),
    aliases: z.array(Alias).default([]).meta({ description: 'Names for sets of its states, for transitions to leave from' }),
    buffer: z.number().min(0).default(0.25).meta({ unit: 's', description: 'How long a press waits for a transition to take it, as action games buffer one made just before a move ends' }),
  }),
  // what the Node Editor shows of its state (st) at frame f, read when asked: its states playing, the presses waiting,
  // each name's value and each condition's now, and the transition taken last
  inside: (settings, st, f) => {
    const { states = [], transitions = [], buffer = 0.25 } = settings, ok = holds(f, pressedWithin(st, buffer, f.dt ?? 0));
    return { runs: st.runs ?? [], presses: st.presses ?? {}, clock: st.clock ?? 0, taken: st.taken ?? null, takenAt: st.takenAt ?? 0,
      values: Object.fromEntries([...namesRead({ states, transitions }).keys()].map((name) => [name, +read(f, name)])), holds: transitions.map((t) => (t.when ?? []).map((c) => ok({ is: 'above', value: 0, ...c }))) };
  },
  clips: ({ states }) => states.flatMap((s) => [s.clip, ...(s.blend?.points ?? []).map((p) => p.clip)]).filter(Boolean),
  make: ({ states, transitions, aliases, buffer }, { skeleton }, { bones: masked, name: machine } = {}) => {
    // (each state's weight, and each alias's as its states' sum, read by the nodes after it as "<machine>.<name>")
    const keysOf = new Map(states.map((s) => [s.name, [s.name, ...aliases.filter((a) => a.states.includes(s.name)).map((a) => a.name)].map((k) => `${machine}.${k}`)]));
    const published = [...new Set([...keysOf.values()].flat())];
    const pressable = [...new Set(transitions.flatMap((t) => t.when.filter((c) => c.is === 'pressed').map((c) => c.if)))];
    // (whether a transition leaves the state it is in: its own, one of its alias's or any but the one it enters)
    const within = new Map(aliases.map((a) => [a.name, new Set(a.states)]));
    const leaves = (t, name) => t.from === name || ((t.from === 'Any' || within.get(t.from)?.has(name)) && t.to !== name);
    const byName = new Map(states.map((s) => [s.name, s])), bound = new WeakMap(), n = skeleton.names.length;
    const sum = new Float64Array(4 * n), weights = new Float64Array(n), rooted = !masked || masked.includes(skeleton.names[0]);
    // (a program's body parts as the skeleton's bones, found once)
    const bind = (p) => bound.get(p) ?? bound.set(p, (() => {
      const k = p.layout.kinds.get('body'); if (!k) return null;
      const r = k.parts.indexOf('root');
      return { k, acc: p.accumulator(), base: new Float64Array(k.size), out: new Float64Array(k.size), root: r >= 0 ? k.at[r] : null,
        bones: k.parts.map((name, o) => ({ b: skeleton.names.indexOf(name), at: k.at[o] })).filter((x) => x.b >= 0 && k.types[k.parts.indexOf(skeleton.names[x.b])].size === 4) };
    })()).get(p);
    // (a Clip posed at time t, or null)
    const posedAt = (f, clip, t) => { const p = f.clips?.get(clip), b = p && bind(p); if (!b) return null; p.evaluate(t, b.acc); p.poseOver(b.acc, 'body', b.base, b.out); return b; };
    const rootOf = (b) => (b.root === null ? null : Array.from(b.out.subarray(b.root, b.root + 3)));
    // (a Clip at time t: its bones' turns added into the sum by weight w, its root returned)
    const sample = (f, clip, t, w) => {
      const b = w ? posedAt(f, clip, t) : null; if (!b) return null;
      for (const { b: i, at } of b.bones) {
        const q = b.out.subarray(at, at + 4), s = sum[4 * i] * q[0] + sum[4 * i + 1] * q[1] + sum[4 * i + 2] * q[2] + sum[4 * i + 3] * q[3] < 0 ? -w : w;
        for (let e = 0; e < 4; e++) sum[4 * i + e] += q[e] * s;
        weights[i] += w;
      }
      return rootOf(b);
    };
    const lengthOf = (f, clip) => f.clips?.get(clip)?.length ?? 0;
    // (a state's Clips now and their weights, and its length: one Clip's, or a blend's weighted)
    // (a Clip posed at time t, as the body's joints, and its root)
    const jointsAt = (f, clip, t) => {
      const b = posedAt(f, clip, t), x = Float64Array.from(f.x), root = rootOf(b);
      for (const { b: i, at } of b.bones) { const q = Array.from(b.out.subarray(at, at + 4)), l = Math.hypot(...q); x.set(qlog(qmul(qconj(skeleton.meanQ[i]), q.map((c) => c / l))), rotationOf(i)); }
      x[ROOT.height] = root[1];
      return { at: f.body.fk(x, [0, 0, 0]).at, root };
    };
    // (a Clip's own speed, measured once by posing it every GRID s: how fast the toe of the lower foot moves back under
    // the hips while it lies within PLANTED m of its lowest, the median; 0 for one standing (under STANDING m/s) or
    // whose feet never plant)
    const GRID = 1 / 60, PLANTED = 0.02, STANDING = 0.1, toes = ['LeftToe', 'RightToe'].map((n) => boneNamed(skeleton, n)), speeds = new WeakMap();
    const speedOf = (f, clip) => {
      const p = f.clips?.get(clip); if (!p || !f.body || toes.includes(undefined)) return 0;
      if (speeds.has(p)) return speeds.get(p);
      const H = f.body.heading, frames = Array.from({ length: Math.floor(p.length / GRID) + 1 }, (_, k) => {
        const { at, root } = jointsAt(f, clip, k * GRID);
        return toes.map((t) => [at[t][0] * Math.sin(H) + at[t][2] * Math.cos(H) + root[2], at[t][1]]);
      });
      const lows = [0, 1].map((t) => Math.min(...frames.map((fr) => fr[t][1]))), back = [];
      for (let i = 1; i < frames.length; i++) {
        const t = frames[i][0][1] - lows[0] < frames[i][1][1] - lows[1] ? 0 : 1;
        if (frames[i][t][1] < lows[t] + PLANTED && frames[i - 1][t][1] < lows[t] + PLANTED) back.push((frames[i - 1][t][0] - frames[i][t][0]) / GRID);
      }
      back.sort((a, b) => a - b);
      const median = back[back.length >> 1] ?? 0, speed = median > STANDING ? median : 0;
      speeds.set(p, speed);
      return speed;
    };
    // (a Clip's own ledge, measured once by posing it every GRID s: how far its toes rise from its start to its end (rise),
    // when a wrist first holds still within HOLD m of that top (u, a share of its length), how far ahead of its root that
    // wrist is then (hand) and of its root's start (reach), how high over its start's toes (grip) and where its root is
    // (root), which wrist (wrist) and when it has gone LEAVE m from there (until); none for a Clip that rises onto nothing)
    const wrists = ['LeftWrist', 'RightWrist'].map((n) => boneNamed(skeleton, n)), ledges = new WeakMap(), HOLD = 0.12, STILL = 1, LEAVE = 0.15;
    const ledgeOf = (f, clip) => {
      const p = f.clips?.get(clip); if (!p || !f.body || [...wrists, ...toes].includes(undefined)) return null;
      if (ledges.has(p)) return ledges.get(p);
      const H = f.body.heading, ahead = (q, root) => q[0] * Math.sin(H) + q[2] * Math.cos(H) + root[2];
      const frames = Array.from({ length: Math.floor(p.length / GRID) + 1 }, (_, k) => {
        const { at, root } = jointsAt(f, clip, Math.min(p.length, k * GRID));
        return { root, wrists: wrists.map((w) => [ahead(at[w], root), at[w][1]]), toe: Math.min(...toes.map((t) => at[t][1])) };
      });
      const [start, end] = [frames[0], frames.at(-1)], rise = end.toe - start.toe, top = end.toe;
      const k = frames.findIndex((fr, i) => i && fr.wrists.some(([a, y], w) => Math.abs(y - top) < HOLD && Math.hypot(a - frames[i - 1].wrists[w][0], y - frames[i - 1].wrists[w][1]) / GRID < STILL));
      const w = k > 0 ? frames[k].wrists.findIndex(([, y]) => Math.abs(y - top) < HOLD) : -1, held = w >= 0 && frames[k].wrists[w];
      const gone = held ? frames.findIndex((fr, i) => i > k && Math.hypot(fr.wrists[w][0] - held[0], fr.wrists[w][1] - held[1]) > LEAVE) : -1;
      const ledge = rise > 0.2 && held ? { rise, u: (k * GRID) / p.length, until: gone > 0 ? (gone * GRID) / p.length : 1, wrist: w, hand: held[0] - frames[k].root[2], root: frames[k].root[2], reach: held[0] - start.root[2], grip: held[1] - start.toe } : null;
      ledges.set(p, ledge);
      return ledge;
    };
    // (paced, a blend by speed at speed v: each Clip alone within its rates of its own speed, blended to the next over FADE
    // either side of where their rates meet, and from standing evenly up to the first's slowest; the rate it plays at, and
    // the stride scale left)
    const FADE = 1.15;
    const paced = (f, points, v, [slow, fast]) => {
      const sorted = points.map((p) => ({ clip: p.clip, s: p.at ?? speedOf(f, p.clip) })).sort((a, b) => a.s - b.s);
      const fades = sorted.slice(1).map((b, k) => { const a = sorted[k]; if (!a.s) return [0, b.s * slow]; const m = Math.sqrt(a.s * fast * b.s * slow); return [m / FADE, m * FADE]; });
      let i = 0; while (i < fades.length && v >= fades[i][1]) i++;
      const k = i < fades.length && v > fades[i][0] ? (v - fades[i][0]) / (fades[i][1] - fades[i][0]) : 0, u = sorted[i].s ? smooth(k) : k, list = [[sorted[i], 1 - u], ...(u ? [[sorted[i + 1], u]] : [])];
      const own = list.reduce((a, [c, w]) => a + w * c.s, 0), moving = list.reduce((a, [c, w]) => a + (c.s ? w : 0), 0);
      const rate = moving && own ? Math.max(slow, Math.min(fast, v / (own / moving))) : 1;
      return { list: list.map(([c, w]) => [c.clip, w]), rate, stride: own > 0.05 ? v / (own * rate) : 1 };
    };
    const playing = (f, state) => {
      const { points = [], by, pace, rates = [0.8, 1.3] } = state.blend ?? {}, v = points.length ? +read(f, by) : 0;
      const { list, rate = 1, stride = 1 } = pace ? paced(f, points, v, rates) : { list: points.length ? weightsAt(points.map((p) => ({ ...p, at: p.at ?? 0 })), v) : [[state.clip, 1]] };
      return { list, length: list.reduce((a, [clip, w]) => a + w * lengthOf(f, clip), 0), rate, stride };
    };
    // (eased out: at once from the start, as a warp taken from a stand begins at once)
    const easeOut = (t) => { const v = Math.max(0, Math.min(1, t)); return v * (2 - v); };
    const smooth = (t) => { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v); };
    // (stride warping: each foot's reach ahead of or behind the hips along the way the body goes scaled, the legs solved)
    const legs = legsOf(skeleton), goals = legs.map(() => new Float64Array(3)), down = new Float64Array(legs.length), legging = z.object(legSettings).parse({});
    const STRIDE = [0.6, 1.5];
    const warpStride = (f, scale) => {
      const pose = f.pose.update(f.x, f.body), [vx, vz] = f.travel ?? [0, 0], speed = Math.hypot(vx, vz), ux = speed > 0.1 ? vx / speed : Math.sin(f.body.heading), uz = speed > 0.1 ? vz / speed : Math.cos(f.body.heading);
      const hips = pose.joint[0], stretch = (scale - 1) * f.weight;
      legs.forEach((leg, i) => { const a = pose.joint[leg.ankle], ahead = (a[0] - hips[0]) * ux + (a[2] - hips[2]) * uz; goals[i].set(a); goals[i][0] += ux * ahead * stretch; goals[i][2] += uz * ahead * stretch; });
      placeLegs(f, legs, goals, down, null, legging, (f.state.legs ??= {}));
    };
    // (a warped state's holding hand kept where it took hold, by its arm's IK bending the elbow as its Clip does, eased in
    // over PIN_EASE[0] s from the hold and out over PIN_EASE[1] s once its Clip lets go, never quite straight (SOFT))
    const arms = ['left_arm', 'right_arm'].map((c) => chainOf(skeleton, c).slice(-3)), PIN_EASE = [0.1, 0.2], SOFT = 0.04;
    const pinHand = (f, run) => {
      const state = byName.get(run.name), fit = run.fit.height > 0 && ledgeOf(f, state.clip), [a, b, c] = fit ? arms[fit.wrist] : [];
      const L = lengthOf(f, state.clip);
      if (c === undefined || run.u < fit.u || (run.u - fit.until) * L > PIN_EASE[1]) { run.pin = null; return; }
      const pose = f.pose.update(f.x, f.body), at = (run.pin ??= [...pose.joint[c]]);
      const weight = smooth(Math.max(0, Math.min(1, (run.u - fit.u) * L / PIN_EASE[0], 1 - (run.u - fit.until) * L / PIN_EASE[1]))) * run.w * f.weight;
      twoBoneIk(pose, f.x, a, b, c, at, [0, 1, 2].map((k) => pose.joint[b][k] - (pose.joint[a][k] + at[k]) / 2), SOFT, weight);
    };
    const reachOf = (f, name) => { const clip = byName.get(name)?.clip; return clip ? ledgeOf(f, clip)?.reach : undefined; };
    const ended = (run) => !byName.get(run.name).loop && run.u >= 1;
    return (f) => {
      const out = f.outputs && !Object.isFrozen(f.outputs) ? f.outputs : null;
      if (out) for (const key of published) out[key] = 0;
      if (!states.length || !f.weight) return;
      const st = f.state;
      // (each press kept until a transition takes it or it is older than the buffer)
      st.clock = (st.clock ?? 0) + f.dt; st.presses ??= {};
      for (const name of pressable) if (f.actions?.pressed(name)) st.presses[name] = st.clock;
      const ok = holds(f, pressedWithin(st, buffer, f.dt));
      st.runs ??= [{ name: states[0].name, u: 0, w: 1, fade: 0 }];
      // (the first transition that holds from the state it is in, or from any, entered over its blend)
      const now = st.runs[0];
      const met = (t) => (c) => (c.is === 'within reach' ? +read(f, c.if) < (reachOf(f, t.to) ?? -Infinity) : ok(c));
      const next = transitions.find((t) => leaves(t, now.name) && byName.has(t.to) && (!t.end || ended(now)) && t.when.every(met(t)));
      // (the transition taken last and when, for the Node Editor)
      if (next) { st.taken = transitions.indexOf(next); st.takenAt = st.clock; }
      if (next) for (const c of next.when) if (c.is === 'pressed') delete st.presses[c.if];
      const along = () => { const c = f.character?.(); return c ? c.at[0] * Math.sin(c.heading) + c.at[2] * Math.cos(c.heading) : 0; };
      const groundUnder = (f) => { const c = f.character?.(); return (c && f.world?.ground?.(c.at[0], c.at[2])) ?? f.body?.base ?? 0; };
      const fitOf = (state) => state.warp && state.root === 'motion' ? { height: +read(f, `${state.warp}.height`), edge: along() + +read(f, `${state.warp}.distance`), floor: groundUnder(f) } : null;
      if (next) { st.runs.unshift({ name: next.to, u: 0, w: next.blend > 0 ? 0 : 1, fade: next.blend, fit: fitOf(byName.get(next.to)) }); if (rooted && byName.get(next.to).launch) f.launch?.(byName.get(next.to).launch); }
      // (the state entered fades in, the others out by as much, each gone once it weighs nothing)
      const lead = st.runs[0];
      lead.w = lead.fade > 0 ? Math.min(1, lead.w + f.dt / lead.fade) : 1;
      let left = 1 - lead.w;
      for (const run of st.runs.slice(1)) { run.w = Math.min(run.w, left); left -= run.w; }
      st.runs = st.runs.filter((run, i) => i === 0 || run.w > 1e-3);
      if (out) for (const run of st.runs) for (const key of keysOf.get(run.name)) out[key] += run.w * f.weight;
      sum.fill(0); weights.fill(0);
      let height = 0, weighed = 0, moved = [0, 0], moving = 0, strides = 0, over = false, at = [0, 0], placing = 0, floats = null;
      for (const run of st.runs) {
        const state = byName.get(run.name), { list, length, rate, stride } = playing(f, state);
        if (state.blend?.stride !== false) strides += (stride - 1) * run.w;
        const was = run.u; run.u = length > 0 ? run.u + f.dt * state.speed * rate / length : 1;
        if (state.loop) run.u %= 1; else run.u = Math.min(1, run.u);
        if (state.floats !== null && run === st.runs[0]) floats = state.floats;
        if (state.fastest !== null && run === st.runs[0]) f.fastest?.(state.fastest);
        for (const [clip, w] of list) {
          const L = lengthOf(f, clip), share = w * run.w, root = sample(f, clip, run.u * L, share); if (!root) continue;
          // (warped: lifted up to its hold so the hand's grip meets the height over the floor it was entered from, whatever
          // the floor under it now, then on so its toes' rise does; its travel up to its hold stretched, a share each step of
          // what is left, so the hand lands on the edge)
          const fit = run.fit?.height > 0 && ledgeOf(f, clip), left = fit && was < fit.u ? 1 - easeOut(was / fit.u) : 0;
          const stretch = left > 1e-6 ? (run.fit.edge - fit.hand - along() - (fit.root - root[2])) * (easeOut(run.u / fit.u) - easeOut(was / fit.u)) / left : 0;
          const lift = !fit ? 0 : run.u < fit.u ? smooth(run.u / fit.u) * (run.fit.height - fit.grip) : run.fit.height - fit.grip + smooth((run.u - fit.u) / (1 - fit.u)) * (fit.grip - fit.rise);
          if (fit) { over = true; root[1] += lift + run.fit.floor - (f.body?.base ?? 0); }
          height += root[1] * share; weighed += share;
          // (root motion: the body moved by the root's travel since the step before, none across a loop; in place, where
          // the Clip has the hips)
          if (state.root === 'motion') {
            moving += share;
            if (run.u > was) { const before = rootOf(posedAt(f, clip, was * L)); moved = [moved[0] + (root[0] - before[0]) * share, moved[1] + (root[2] - before[2] + stretch) * share]; }
          } else { at = [at[0] + root[0] * share, at[1] + root[2] * share]; placing += share; }
        }
      }
      // (the bones blended over the pose below, as far as the states playing cover them, by the node's weight)
      for (let b = 0; b < n; b++) {
        if (!weights[b]) continue;
        const q = sum.subarray(4 * b, 4 * b + 4), l = Math.hypot(...q), v = qlog(qmul(qconj(skeleton.meanQ[b]), Array.from(q, (c) => c / l))), r = rotationOf(b), k = f.weight * Math.min(1, weights[b]);
        for (let e = 0; e < 3; e++) f.x[r + e] += (v[e] - f.x[r + e]) * k;
      }
      st.state = st.runs[0].name;
      // (water carries the body whatever the state plays: a state of no Clip floats the motion below it)
      if (floats !== null) f.float?.(floats);
      if (!rooted || !weighed) return;
      // (the hips at the height the Clips have over the body's floor; the body moved as their hips move in place, and as
      // the root travels in root motion, held where it is while that stands still)
      const placed = placing ? [at[0] / placing, at[1] / placing] : st.at ?? [0, 0], shift = st.at ? [(placed[0] - st.at[0]) * f.weight, (placed[1] - st.at[1]) * f.weight] : [0, 0];
      st.at = placed;
      f.hips?.(f.x[ROOT.height] + (height / weighed - f.x[ROOT.height]) * f.weight * Math.min(1, weighed), shift);
      if (moving) f.move?.(moved, f.weight * moving / weighed, over);
      // (the stride scale eased, warped once it is off 1)
      const scale = (st.stride ??= [1, 0]); springTo(scale, Math.max(STRIDE[0], Math.min(STRIDE[1], 1 + strides)), legging.halflife, f.dt);
      if (Math.abs(scale[0] - 1) > 1e-3 && legs.length === 2 && f.pose) warpStride(f, scale[0]);
      for (const run of st.runs) if (run.fit && byName.get(run.name).pin && f.pose) pinHand(f, run);
    };
  },
});
