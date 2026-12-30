// A Character compiled into the program the runtime plays each frame, as Unreal compiles an AnimGraph: its frame stages'
// methods made once, its rules, and its layer stack as a flat list of operations. Each operation is its layer's kind made
// once with its settings and the skeleton (so it names no bone a frame), its blend, and its mask resolved to the indices
// it must leave as they were, with a buffer to keep them in. Layers that can never apply (disabled, or of no weight) are
// left out. A frame runs one loop over the operations, reusing one frame object, and the body solves with FastBody.
// Recompiled on every edit (createCharacter's configure). `interpret: true` runs the stack as it ran before it was
// compiled (each layer's frame a copy, its mask kept by a set), for debugging and for checking the program against.
import { layerKinds, methodFor } from './stages.js';
import { CURVES, duringWeight } from './stack.js';
import { slotsOf, channelsOf } from './layers.js';
import { ModelBody } from './body.js';
import { FastBody } from './fast-body.js';
import { scopeOf } from './interface.js';

export const FRAME_STAGES = ['travel', 'synthesis', 'balance', 'transition', 'ground', 'flight', 'warp', 'steer', 'plausibility', 'select'];

// a node's state started afresh (`keys`: only those), its count of resets kept: the editors flash a node whose count rises
export function resetState(state, keys = Object.keys(state)) {
  const n = (state.resets ?? 0) + 1;
  for (const k of keys) delete state[k];
  state.resets = n;
}
// what a layer's frame offers it to start its state afresh: f.reset() or f.reset('nodes')
export const resetting = { reset(...keys) { resetState(this.state, keys.length ? keys : undefined); } };

const keyOf = (l) => `${l.rule ?? ''}/${l.name ?? l.kind}`;
const ALL = () => true;
// a layer as both programs run it: its kind made, its blend, its rule, and the indices its mask lets it change
// (`calls`: the Groups or Clip it is inlined from, outermost first, whose inputs are its scope; `within`: the Clips it plays in)
function operation(model, l, index, within) {
  const kind = layerKinds.get(l.kind); if (!kind) throw new Error(`no layer kind ${l.kind}`);
  const bones = l.bones && l.bones.length < model.skeleton.names.length ? l.bones : null;
  return {
    key: keyOf(l), kind: l.kind, layer: index, stage: kind.stage, solves: !!kind.solves, run: kind.make(kind.settings.parse(l.settings ?? {}), model, { bones, within, name: l.name || l.kind }), name: l.name || l.kind,
    scope: scopeOf(l.calls, model.skeleton), input: l.input || null, held: l.held || null, during: l.during ?? null,
    weight: l.weight ?? 1, enabled: l.enabled ?? true, rule: l.rule, ease: CURVES[l.blend?.curve ?? 'linear'].ease, time: l.blend?.time ?? 0,
    keep: bones && (kind.stage === 'coefficients' ? slotsOf(model, bones) : channelsOf(model, bones)),
  };
}
// a layer's blend after dt: in while it is on (a rule's layer while `ruleOn` says its rule is, any while `kept` keeps it
// in what is isolated), out otherwise
const level = (op, was, dt, ruleOn, kept) => {
  const on = +(op.enabled && (op.rule === undefined || ruleOn(op.rule)) && kept(op.key));
  return op.time > 0 ? Math.max(0, Math.min(1, was + Math.sign(on - was) * dt / op.time)) : on;
};

// The compiled stack. `levels` are the layers' blends (0 to 1) and `memory` their state, one each, both kept in the
// character's saved state. `hooks` (optional): extra(op, frame), which writes a layer's own frame fields (what its rule found), and
// after(key), called as each layer leaves the pose.
// (`reuse`: the ops a stack before made, by layer: a layer unchanged but for its weight, enabling and blend keeps its op)
export function compileStack(model, layers, { fading = new Set(), within = [], reuse = new Map() } = {}) {
  const applies = (l) => (l.weight ?? 1) > 0 && ((l.enabled ?? true) || fading.has(keyOf(l))), made = new Map();
  const opOf = (l, i) => {
    const { weight = 1, enabled = true, blend, ...shape } = l, key = `${i} ${JSON.stringify([shape, within])}`, op = reuse.get(key) ?? operation(model, l, i, within);
    made.set(key, op);
    return Object.assign(op, { weight, enabled, ease: CURVES[blend?.curve ?? 'linear'].ease, time: blend?.time ?? 0 });
  };
  const ops = layers.flatMap((l, i) => (applies(l) ? [opOf(l, i)] : []));
  for (const op of ops) {
    const size = op.stage === 'coefficients' ? model.cycles.stride : model.channels, inside = new Set(op.keep ?? []);
    op.outside = op.keep && Int32Array.from({ length: size }, (_, i) => i).filter((i) => !inside.has(i));
    op.kept = op.outside && new Float64Array(op.outside.length);
  }
  const part = (stage) => Int32Array.from(ops.flatMap((op, i) => (op.stage === stage ? [i] : [])));
  const coefficientOps = part('coefficients'), poseOps = part('pose');
  const weightOf = (i, levels) => ops[i].weight * ops[i].ease(levels[i]);
  // (`scale`: the weight of the call it runs in)
  function run(order, values, levels, memory, frame, hooks, scale = 1) {
    const outer = frame.inputs;
    for (const i of order) {
      const op = ops[i], { outside, kept } = op;
      frame.weight = weightOf(i, levels) * scale * entered(op, frame, outer); frame.state = memory[i];
      hooks?.extra?.(op, frame);
      if (outside) for (let k = 0; k < outside.length; k++) kept[k] = values[outside[k]];
      frame.outputs = outer; const fired = frame.events?.length;
      // (an event lasts its step: what the layer fired before reads as not fired until it fires again)
      if (op.fired && outer && !Object.isFrozen(outer)) for (const key of op.fired) outer[key] = null;
      if (op.solves && frame.solving) frame.solving(frame, () => op.run(frame), op.kind); else op.run(frame);
      if (outside) for (let k = 0; k < outside.length; k++) values[outside[k]] = kept[k];
      if (frame.events?.length > fired) firedInto(outer, op, frame.events, fired);
      frame.inputs = outer;
      hooks?.after?.(op.key);
    }
  }
  const dropped = layers.filter((l) => !applies(l)).map(keyOf);
  return {
    ops, made, keys: ops.map((op) => op.key),
    start: () => ops.map((op) => +(op.enabled && op.rule === undefined)),
    blend(levels, dt, ruleOn, kept = ALL) { for (let i = 0; i < ops.length; i++) levels[i] = level(ops[i], levels[i], dt, ruleOn, kept); },
    posing(levels) { for (const i of poseOps) if (weightOf(i, levels)) return true; return false; },
    // each layer's weight now, by key, its Slot's share in it (from `inputs`) included, those left out at 0
    weights: (levels, inputs) => [...ops.map((op, i) => [op.key, weightOf(i, levels) * (op.held ? share(inputs?.[op.held]) : 1)]), ...dropped.map((key) => [key, 0])],
    coefficients: (coeffs, levels, memory, frame, hooks) => run(coefficientOps, coeffs, levels, memory, frame, hooks),
    pose: (x, levels, memory, frame, hooks, scale) => run(poseOps, x, levels, memory, frame, hooks, scale),
  };
}
// the output events a layer fired, as values in the scope by "<layer name>.<event>" for the layers after it, each
// marked with the layer's name
function firedInto(scope, op, events, from) {
  if (!scope || Object.isFrozen(scope)) return;
  for (let i = from; i < events.length; i++) {
    if (events[i].kind !== 'output') continue;
    const key = `${op.name}.${events[i].name}`; scope[key] = events[i].value ?? 1; (op.fired ??= new Set()).add(key); events[i].layer = op.name;
  }
}
// a layer's frame given the scope of the call it is inlined from; the share of its weight its input gives, and its range
// in the Clip it plays in (frame.clip: the Clip's time and its ranges by marker; none outside a Clip)
function entered(op, frame, outer) {
  if (op.scope) frame.inputs = op.scope(frame);
  const range = op.during && frame.clip?.ranges[op.during.marker], during = !op.during ? 1 : range ? duringWeight(range, op.during.ease, frame.clip.at) : 0;
  return during && during * (op.input ? share(frame.inputs?.[op.input]) : 1) * (op.held ? share(frame.inputs?.[op.held]) : 1);
}
// (a share an input gives, 0 to 1)
const share = (v) => Math.max(0, Math.min(1, +(v ?? 0)));

// The stack as it ran before it was compiled: every layer, its frame a copy, what lies outside its mask kept in a fresh
// array and put back by a set
export function interpretStack(model, layers) {
  const stack = layers.map((l, i) => operation(model, l, i)), weightOf = (i, levels) => stack[i].weight * stack[i].ease(levels[i]);
  const go = (layer, frame) => (layer.solves && frame.solving ? frame.solving(frame, () => layer.run(frame), layer.kind) : layer.run(frame));
  function runMasked(layer, values, frame) {
    if (!layer.keep) return go(layer, frame);
    const before = Float64Array.from(values), kept = new Set(layer.keep);
    go(layer, frame);
    for (let i = 0; i < values.length; i++) if (!kept.has(i)) values[i] = before[i];
  }
  const run = (stage, values, levels, memory, frame, hooks) => stack.forEach((l, i) => {
    if (l.stage !== stage) return;
    const own = { ...frame, outputs: frame.inputs }, share = entered(l, own, frame.inputs), fired = frame.events?.length;
    Object.assign(own, { weight: weightOf(i, levels) * share, state: memory[i] });
    hooks?.extra?.(l, own);
    runMasked(l, values, own);
    if (frame.events?.length > fired) firedInto(frame.inputs, l.name, frame.events, fired);
    hooks?.after?.(l.key);
  });
  return {
    ops: stack, keys: stack.map((l) => l.key),
    start: () => stack.map((l) => +(l.enabled && l.rule === undefined)),
    blend(levels, dt, ruleOn, kept = ALL) { stack.forEach((l, i) => { levels[i] = level(l, levels[i], dt, ruleOn, kept); }); },
    posing: (levels) => stack.some((l, i) => l.stage === 'pose' && weightOf(i, levels)),
    weights: (levels) => stack.map((l, i) => [l.key, weightOf(i, levels)]),
    coefficients: (coeffs, levels, memory, frame, hooks) => run('coefficients', coeffs, levels, memory, frame, hooks),
    pose: (x, levels, memory, frame, hooks) => run('pose', x, levels, memory, frame, hooks),
  };
}

// A Character's program: its frame stages' methods, its stack (compiled, or interpreted) and the body it solves with
export function compileCharacter(model, { pipeline, layers = [] }, { interpret = false } = {}) {
  return {
    methods: Object.fromEntries(FRAME_STAGES.map((stage) => [stage, methodFor(pipeline, stage)])),
    stack: interpret ? interpretStack(model, layers) : compileStack(model, layers),
    body: interpret ? new ModelBody(model.skeleton) : new FastBody(model.skeleton),
    restack: (next, fading, reuse) => (interpret ? interpretStack(model, next) : compileStack(model, next, { fading, reuse })),
  };
}
