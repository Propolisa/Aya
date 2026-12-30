// Clip: a Clip (src/clips) played over the motion, its own program evaluated at the layer's clock: each bone it plays
// turned as the Clip's partial pose places it over the motion's by the one blend (clips/blend.js): replacing or adding as
// its influence says, each bone weighed by the layer's weight and its own, within the layer's mask. The
// compiled programs come with the frame (f.clips, by key), made again only when a Clip changes. A Clip's hips turn in
// its world; they play within the character's heading, the Clip's own facing taken off. Its face's blend shapes go to
// the frame's shapes (f.shapes, by name), which the Character's morph targets play; its face's points go to the frame's
// face (f.face, each point's offset from a neutral face), which the Character's face cage plays (clips/face-cage.js).
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { rotationOf } from '../body.js';
import { offHeading, qconj, qexp, qlog, qmul, qrot } from '../../corpus/analysis.js';
import { FACE_POINTS } from '../../clips/face-cage.js';
import { EXPRESSION_PARTS } from '../../clips/channels.js';
import { add, changeOf, identityOf, over, place } from '../../clips/blend.js';
import { Bindings, callOf } from '../interface.js';
import { reportCycle } from '../groups.js';
import { cycleThrough, usable, usesOf } from '../../core/cycles.js';
import { compileStack } from '../compile.js';
import { maskedBones, boneNamed } from '../bones.js';
import { smoothTo } from '../spring.js';
import { crossed, eventName } from '../../clips/markers.js';

// (programs bound by any Clip layer, so a frame's state knows the nodes it was made for across layers made again)
let binds = 0;

// (a hands part's name: its side, finger and bone, channels.js handPart)
const HAND_PART = /^(Right|Left)([A-Z][a-z]+)([123])$/;

// (s the Clip's facing is eased over, so the hips keep their sway about it as the corpus's tracks keep it: analysis.js)
const FACING = 0.5;
// (how far a charge's input falls before it looses; s its weight takes to ease half way in or out as its time map plays or rests)
const FALL = 0.05, ENVELOPE = 0.12, REST = 1e-3;

// A time map's step (clip.js TimeMap): its time and whether it plays, its state kept in `s`
function timeMapped({ input, span: [a, b], mode, halflife, release }, scope, s, dt, length) {
  const u = Math.max(0, Math.min(1, +(scope[input] ?? 0)));
  s.time ??= [a, 0]; s.charge ??= { peak: 0, loose: null, resting: true };
  const c = s.charge;
  let goal = a + u * (b - a), on = true;
  if (mode === 'charge') {
    if (c.resting && u > FALL) Object.assign(c, { resting: false, peak: 0, ended: false, let: false });
    // (let go, or its release given, it looses; drawn full, it plays on from its span's end, else it follows the input
    // back down, as let down; with a release, a falling input always lets it down)
    c.fired = !c.resting && !c.let && (release ? !!scope[release] : u < c.peak - FALL);
    if (c.fired) { c.let = true; if (c.peak >= 1 - FALL) c.loose = 0; }
    if ((c.let || release) && c.loose === null && u <= FALL) Object.assign(c, { resting: true, peak: 0, let: false });
    if (c.loose !== null) { c.loose += dt; goal = b + c.loose; }
    if (c.loose !== null && goal >= length) Object.assign(c, { loose: null, resting: true, peak: 0, ended: true });
    c.peak = Math.max(c.peak, u); on = !c.resting;
    // (played to its end, it holds its last frame while its weight eases out, then rests at its start)
    if (c.ended && (s.on?.[0] ?? 0) < REST) { c.ended = false; s.time = [a, 0]; s.timeLed = [a, 0]; }
    if (c.resting) goal = c.ended ? length : a;
  }
  if (halflife > 0) smoothTo(s.time, s.timeLed ??= [...s.time], goal, halflife, dt); else s.time = [goal, 0];
  smoothTo(s.on ??= [0, 0], s.onLed ??= [...s.on], +on, ENVELOPE, dt);
  return s.time[0];
}

// a point in a Clip's space placed in the world as the Clip plays there now: its offset from the Clip's root, less its
// facing's turn, turned to the Character's heading from its root at the layer (space: f.state.played.space)
function clipToWorld(out, [px, py, pz], { root, from: [fx, fz], off }) {
  if (!root) return null;
  const { at: [x, y, z], heading } = root, [co, so, cH, sH] = [Math.cos(off), Math.sin(off), Math.cos(heading), Math.sin(heading)];
  const dx = px - fx, dz = pz - fz, a = co * dx - so * dz, b = so * dx + co * dz;
  out[0] = x + b * sH + a * cH; out[1] = y + py; out[2] = z + b * cH - a * sH;
  return out;
}

defineLayer({
  kind: 'clip', category: 'animation', stage: 'pose', clips: ({ clip }) => [clip],
  describe: "A Clip played over the motion: its bones replace or add to the motion's where it plays, as its strips place it",
  // (named after its Clip: its key's name, less its dataset and file type, capitalised)
  nameOf: ({ clip }) => { const n = clip?.split('/').at(-1).replace(/\.\w+$/, ''); return n ? n[0].toUpperCase() + n.slice(1) : ''; },
  settings: z.object({
    clip: z.string().default('').meta({ ref: 'clips', description: 'The Clip it plays' }),
    speed: z.number().positive().default(1),
    loop: z.boolean().default(true).meta({ description: 'Whether it plays again from its start when it ends' }),
    follow: z.boolean().default(false).meta({ description: "Whether it plays the Clip editor's Clip: its time the stage's, moved where the Clip editor's playhead is moved to (a seek in the frame's input)" }),
    rest: z.boolean().default(false).meta({ description: "Whether it plays alone, as its data has it: over the rest pose, after every other layer, its own facing kept" }),
    root: z.enum(['origin', 'travel', 'place']).default('origin').meta({ title: 'Root Motion', description: "How a root it animates moves the Character: in the space it was recorded in, or in place, relative to its root (played alone, the Character stands; over a motion, the motion moves it)", names: { origin: 'Recorded', travel: 'Travel', place: 'In Place' },
      descriptions: { origin: 'As recorded, from where the Character was as it started: each loop and play starts there again', travel: 'As recorded, going on from where each loop ended', place: "Relative to its root: played alone, held where it is with only the hips' height playing; over a motion, where the motion has it" } }),
    inputs: Bindings,
    facing: z.enum(['character', 'clip']).default('character').meta({ description: "Whose facing the hips keep: the Character's (the Clip's own turned off), or the Clip's", descriptions: { character: "The Character's", clip: "The Clip's own" } }),
    morphs: z.record(z.string(), z.record(z.string(), z.number())).default({})
      .meta({ description: "The model's morph targets each made of the face's blend shapes, weighted (target: { shape: weight }); every shape also plays the target of its own name" }),
  }),
  make: ({ clip, speed, loop, follow, rest, root: motion, facing: asked, morphs, inputs: bindings }, model, { within = [] } = {}) => {
    const { skeleton } = model;
    // (alone, its path is the Character's as its data has it: its own facing kept)
    const facing = rest ? 'clip' : asked;
    // (each bone's rest as the motion's coefficients: its turn off the mean pose; the hips upright, keeping only the
    // Character's facing, their turn about the vertical)
    const atRest = rest ? skeleton.names.map((_, b) => b && qlog(qconj(skeleton.meanQ[b]))) : [];
    const upright = (x) => { const q = qmul(skeleton.meanQ[0], qexp(x)), n = Math.hypot(q[0], q[2]) || 1; return qlog(qmul(qconj(skeleton.meanQ[0]), [q[0] / n, 0, q[2] / n, 0])); };
    let root = null;
    const mapped = Object.entries(morphs).map(([target, from]) => [target, Object.entries(from)]);
    let program = null, bones = null, base = null, out = null, acc = null, shapes = null, face = null, expression = null, hands = null, points = null, body = null, call = null;
    const across = ['RightHip', 'LeftHip'].map((n) => skeleton.rest?.[boneNamed(skeleton, n)]), axis = across.every(Boolean) ? across[0].map((v, k) => v - across[1][k]) : [-1, 0, 0];
    // the hips' turn within the Clip's facing, eased toward the facing the hips show now
    const facingOff = (q, state, dt) => {
      const a = qrot(q, axis), now = Math.atan2(a[2], -a[0]), was = state.facing ?? now, d = Math.atan2(Math.sin(now - was), Math.cos(now - was));
      state.facing = Math.abs(d) > 1 || !dt ? now : was + d * Math.min(1, dt / FACING);
      return offHeading(q, state.facing);
    };
    // (alone, its root's place in the Clip: the runtime sets the body there from where it started)
    const placeRoot = (f, [rx, ry, rz]) => f.place([rx, rz], ry, motion);
    // (alone with no root of its own, the body stands where it started at the height it stands)
    const standing = [0, null, 0];
    // (the program's body parts as the skeleton's bones, found once per program)
    const bind = (p) => {
      const k = p.layout.kinds.get('body'), s = p.layout.kinds.get('shapes'); program = p; acc = p.accumulator();
      const { inputs, layers, time } = p.graph, pk = p.layout.kinds.get('points'), keyed = {}, called = { inputs, bindings, keyed };
      points = pk && { k: pk, keyed, base: new Float64Array(pk.size), out: new Float64Array(pk.size) };
      const nodes = layers.length ? compileStack(model, layers.map((l) => ({ ...l, bones: maskedBones(skeleton, l.mask), calls: [called, ...(l.calls ?? [])] })), { within: [...within, clip] }) : null;
      call = { scope: callOf(inputs, bindings, skeleton), nodes, levels: nodes?.start(), time: !follow && time, id: ++binds };
      shapes = s && { names: s.parts, base: new Float64Array(s.size), out: new Float64Array(s.size) };
      // (the face's points as they lie in the frame's face: 3 values a point, p0 to p477)
      const fk = p.layout.kinds.get('face'); face = fk && { at: fk.parts.map((n, o) => [3 * Number(n.slice(1)), fk.at[o]]), base: new Float64Array(fk.size), out: new Float64Array(fk.size), offsets: new Float32Array(FACE_POINTS * 3) };
      const ek = p.layout.kinds.get('expression'); expression = ek && { at: ek.parts.map((n, o) => [EXPRESSION_PARTS.indexOf(n), ek.at[o]]).filter(([i]) => i >= 0), base: new Float64Array(ek.size), out: new Float64Array(ek.size), values: new Float32Array(EXPRESSION_PARTS.length) };
      // (each finger bone's way: its side, finger and bone, where it lies in the data)
      const hk = p.layout.kinds.get('hands');
      hands = hk && { at: hk.parts.map((n, o) => [...HAND_PART.exec(n).slice(1), hk.at[o]]).filter(([, , , at]) => at !== undefined), base: new Float64Array(hk.size), out: new Float64Array(hk.size) };
      if (!k) { bones = []; root = null; return; }
      const r = k.parts.indexOf('root'); root = r >= 0 && k.types[r].size === 3 ? k.at[r] : null;
      bones = k.parts.map((name, o) => ({ b: skeleton.names.indexOf(name), o, at: k.at[o], quat: k.types[o].size === 4, w: p.influence.weights[o] })).filter((x) => x.b >= 0 && x.quat);
      base = identityOf(k); out = new Float64Array(k.size);
      // (alone, it plays over the rest pose as its data has it: it replaces)
      body = { k, adds: !rest && p.influence.blend === 'add', mix: { V: new Float64Array(k.size), c: new Float64Array(k.parts.length), D: new Float64Array(k.dsize) }, identity: identityOf(k), alone: new Float64Array(k.size), blended: new Float64Array(k.size), d: [0, 0, 0] };
    };
    // (a Clip within Clips that would play itself, A uses B uses A, plays its inputs' defaults there: nothing)
    const cyclic = (clips) => {
      const graphs = { clips: Object.fromEntries([...clips].map(([id, p]) => [id, { layers: p.graph.layers }])) }, from = `clips/${within.at(-1)}`, path = `clips/${clip}`;
      if (!within.length || usable(graphs, from, path)) return false;
      reportCycle({ name: clip }, cycleThrough(path, (at) => usesOf(graphs, at)));
      return true;
    };
    return (f) => {
      const p = f.clips?.get(clip); f.state.played = null; if (!p || !f.weight) return;
      if (p !== program && cyclic(f.clips)) return;
      if (p !== program) bind(p);
      if (!bones.length && root == null && !shapes && !face && !expression && !hands && !points && !call.nodes) return;
      const scope = call.scope(f), own = f.state;
      // (its own time, kept with the runtime's state so a replay plays it again: a frame that seeks shows the time it
      // asks, any other plays on from there; or its time map's)
      if (call.time) f.state.t = timeMapped(call.time, scope, f.state, f.dt, p.length);
      else if (follow && f.seek) f.state.t = f.seek.at; else f.state.t = (f.state.t ?? 0) + f.dt * speed;
      // (an event output it fires as it looses)
      if (call.time?.looses && f.state.charge.fired) f.events?.push({ kind: 'output', name: call.time.looses, part: clip, value: f.state.charge.peak, at: [...f.body.position] });
      // (at rest it plays nothing, and its nodes start afresh when it plays again)
      if (call.time && f.state.on[0] < REST) { if (f.state.nodes) f.reset('nodes'); return; }
      if (call.time) f.weight *= Math.min(1, f.state.on[0]);
      const t = f.state.t, at = loop && p.length > 0 && !call.time ? t % p.length : t;
      fire(f, p, at, follow && f.seek);
      atRest.forEach((v, b) => { if (v) { const r = rotationOf(b); for (let e = 0; e < 3; e++) f.x[r + e] += (v[e] - f.x[r + e]) * f.weight; } });
      if (rest) { const r = rotationOf(0), v = upright([f.x[r], f.x[r + 1], f.x[r + 2]]); for (let e = 0; e < 3; e++) f.x[r + e] += (v[e] - f.x[r + e]) * f.weight; }
      for (const { b, at: o } of bones) { const r = rotationOf(b), q = qmul(skeleton.meanQ[b], qexp([f.x[r], f.x[r + 1], f.x[r + 2]])); base.set(q, o); }
      // (what it plays, for the frame's readout, and where its space is: the Character's root at this layer, the Clip's
      // own root then (x, z) and the turn its facing takes off; the Onion Skins' motion curves place it so)
      f.state.played = { clip, at, space: { off: 0, from: [0, 0] } };
      p.evaluate(at, acc);
      if (shapes) {
        const now = (f.shapes ??= {});
        shapes.names.forEach((n, i) => (shapes.base[i] = now[n] ?? 0));
        p.poseOver(acc, 'shapes', shapes.base, shapes.out);
        shapes.names.forEach((n, i) => (now[n] = shapes.base[i] + (shapes.out[i] - shapes.base[i]) * f.weight));
        for (const [target, from] of mapped) now[target] = from.reduce((a, [n, w]) => a + w * (now[n] ?? 0), 0);
      }
      if (face) {
        p.poseOver(acc, 'face', face.base, face.out);
        const was = f.face?.length ? f.face : null, into = face.offsets;
        if (was && was !== into) into.set(was); else if (!was) into.fill(0);
        for (const [i, o] of face.at) for (let e = 0; e < 3; e++) into[i + e] += (face.out[o + e] - into[i + e]) * f.weight;
        f.face = into;
      }
      // (a GNM expression plays where no face's points do, blended as they are)
      if (expression && !face) {
        p.poseOver(acc, 'expression', expression.base, expression.out);
        const was = f.face?.values, into = expression.values;
        if (was && was !== into) into.set(was); else if (!was) into.fill(0);
        for (const [i, o] of expression.at) into[i] += (expression.out[o] - into[i]) * f.weight;
        f.face = { expression: into.subarray(0, 383), eyes: into.subarray(383, 387), gaze: into.subarray(387, 389), values: into };
      }
      if (hands) handsPosed(f, p);
      if (bones.length || root != null) posed(f, p);
      if (points) pointsPlaced(f, p);
      if (!call.nodes || !f.weight) return;
      // (its own nodes, after its tracks, reading its inputs, within its weight)
      const weight = f.weight;
      // (its nodes' states, made again when it binds another program and so other nodes)
      if (own.bound !== call.id || !own.nodes) Object.assign(own, { bound: call.id, nodes: call.nodes.ops.map(() => ({})) });
      // (they step in the Clip's own time: its Time Warp slows or quickens their dt as it does its motion)
      const dt = f.dt; if (p.warp) f.dt = dt / p.warp.scale(p.warp.content(at));
      // (and see its time and ranges, and its space in the world)
      const space = f.state.played.space; space.root ??= f.root?.();
      f.clip = { at, ranges: p.ranges, toWorld: (out, v) => clipToWorld(out, v, space) };
      call.nodes.pose(f.x, call.levels, own.nodes, f, null, weight);
      f.dt = dt; f.clip = undefined;
      Object.assign(f, { state: own, weight });
    };
    // the events of the markers its time passed since the frame before (none on a seek, where it jumps)
    function fire(f, p, at, sought) {
      const was = f.state.marker ?? -1e-9; f.state.marker = at;
      if (sought || !p.firing?.length || !f.events) return;
      if (at < was && (call.time || !loop)) return;
      for (const { marker: m, value } of crossed(p.firing, was, at, p.length)) {
        f.events.push({ kind: m.event.kind, name: eventName(m), part: m.event.part || clip, value, at: [...f.body.position] });
      }
    }
    // its keyed points in the world, placed as its body is: their offset from its root, less its facing's turn, turned to
    // the Character's heading from its root at this layer (as the Onion Skins' motion curves place them)
    function pointsPlaced(f, p) {
      const { k, keyed, base: zero, out: at } = points, space = f.state.played.space;
      space.root ??= f.root?.();
      if (!space.root) { k.parts.forEach((n) => delete keyed[n]); return; }
      p.poseOver(acc, 'points', zero, at);
      k.parts.forEach((n, o) => clipToWorld((keyed[n] ??= new Float64Array(3)), at.subarray(k.at[o], k.at[o] + 3), space));
    }
    // its fingers' ways into the frame's hands, mixed over any the frame has by its weight
    function handsPosed(f, p) {
      p.poseOver(acc, 'hands', hands.base, hands.out);
      for (const [side, finger, k, o] of hands.at) {
        const hand = ((f.hands ??= {})[side] ??= { weight: 0, fingers: {}, seen: {} }), ways = (hand.fingers[finger.toLowerCase()] ??= []), was = ways[k - 1];
        const way = [0, 1, 2].map((e) => (was ? was[e] + (hands.out[o + e] - was[e]) * f.weight : hands.out[o + e])), n = Math.hypot(...way) || 1;
        ways[k - 1] = way.map((v) => v / n); hand.weight = Math.max(hand.weight, f.weight);
      }
    }
    // its bones placed over the motion's by the one blend
    function posed(f, p) {
      p.poseOver(acc, 'body', base, out);
      if (root != null) f.state.played.space.from = [out[root], out[root + 2]];
      // (alone, or over a motion with a root of its own and its root motion as recorded)
      if (f.place && (rest || (root != null && motion !== 'place'))) placeRoot(f, root != null ? out.subarray(root, root + 3) : standing);
      f.state.played.space.root = f.root?.();
      const { k, adds, mix, identity, alone, blended, d } = body;
      mix.V.set(base); mix.c.fill(1); mix.D.fill(0);
      if (adds) over(acc.get('body'), k, identity, alone);
      for (const { b, o, at, w } of bones) {
        if (adds) { add(mix, k, o, changeOf(k, o, p.reference().get('body'), alone, d), 0, f.weight * w); continue; }
        if (b === 0 && facing === 'character') { out.set(facingOff([out[at], out[at + 1], out[at + 2], out[at + 3]], f.state, f.dt), at); f.state.played.space.off = f.state.facing; }
        place(mix, k, o, out, at, f.weight * w);
      }
      over(mix, k, base, blended);
      for (const { b, at } of bones) {
        const v = qlog(qmul(qconj(skeleton.meanQ[b]), [blended[at], blended[at + 1], blended[at + 2], blended[at + 3]])), r = rotationOf(b);
        for (let e = 0; e < 3; e++) f.x[r + e] = v[e];
      }
    }
  },
});
