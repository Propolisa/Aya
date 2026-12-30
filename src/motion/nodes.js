// Custom nodes (docs/motion-graph.md "Custom nodes"): one definition for built-in nodes and users' alike. A node kind is
// its interface as data (inputs, outputs, state) and an implementation per language (impl.js now: step(ctx, inputs,
// state) giving its outputs). It joins the layer stack as a layer kind: its settings bind its inputs as a Group's are
// bound, its outputs go into the scope as "<node name>.<output>" for the nodes after it, and its state is the layer's,
// kept with the runtime's so a replay plays it again. Everything it reads comes through ctx (contracts.js NodeContext).
import { z } from 'zod';
import { defineLayer, layerKinds } from './stages.js';
import { Binding, callOf, defaultOf, defineGraph, schemaOf } from './interface.js';
import { qconj, qrot } from '../corpus/analysis.js';
import { boneOf, boneNamed } from './bones.js';
import { drawnJoints } from './kinematics.js';
import { gripOf } from './grips.js';

export const nodeKinds = new Map();

// a node kind: { kind, label, describe, interface: { inputs, outputs, state }, impl: { js: step } }; inputs and outputs
// in the interface's code form or as its IR (arrays of sockets); state the plain data a fresh instance starts from
export function defineNode({ kind, label, describe = '', interface: face = {}, impl = {}, ...rest }) {
  const { inputs, outputs } = defineGraph({ inputs: irOf(face.inputs), outputs: irOf(face.outputs) });
  const node = { kind, label, describe, interface: { inputs, outputs, state: face.state ?? {} }, impl, ...rest };
  nodeKinds.set(kind, node);
  defineLayer({ kind, stage: 'pose', category: rest.category, node, script: rest.script, describe, settings: settingsOf(inputs), make: (s, model, { name } = {}) => instance(node, s, model, name ?? kind) });
  return node;
}
export const forgetNode = (kind) => { nodeKinds.delete(kind); layerKinds.delete(kind); };
// its settings: what each input is given, a value of its type or a wire
const settingsOf = (inputs) => z.object({ inputs: z.object(Object.fromEntries(inputs.map((s) => [s.name, Binding.extend({ value: schemaOf(s).optional().meta({ description: s.description || `Its ${s.type}` }) }).default({})]))).default({}) });
const irOf = (sockets = {}) => (Array.isArray(sockets) ? Object.fromEntries(sockets.map(({ name, ...s }) => [name, s])) : sockets);

// (inputs as plain values: a point read into a shared buffer given as an array of its own)
const plain = (scope) => Object.fromEntries(Object.entries(scope).map(([k, v]) => [k, ArrayBuffer.isView(v) ? Array.from(v) : v]));

// a node in a stack: its inputs read from its bindings, its step run on its ctx, its outputs put in the scope
function instance(node, settings, model, name) {
  const read = callOf(node.interface.inputs, settings.inputs, model.skeleton), context = contextFor(model.skeleton, name);
  const outs = node.interface.outputs.map((s) => [s, `${name}.${s.name}`]);
  // (each point a bone holds, held by that bone as the model draws it)
  const held = node.interface.inputs.map((s) => [s, settings.inputs[s.name]]).filter(([s, b]) => s.type === 'point' && b?.space === 'socket' && !b.input).map(([s, b]) => [s.name, boneOf(model.skeleton, b.socket)]).filter(([, b]) => b >= 0);
  return (f) => {
    const step = node.impl.js; if (!step) return;
    const inputs = plain(read(f));
    for (const [input, b] of held) { const drawn = drawnJoints(f, f.pose)[b]; inputs[input] = inputs[input].map((v, k) => v + drawn[k] - f.pose.joint[b][k]); }
    const state = (f.state.node ??= structuredClone(node.interface.state));
    let out;
    context.on(f);
    try { out = step(context.ctx, inputs, state) ?? {}; } catch (e) { node.fail?.(e); return; }
    for (const [s, key] of outs) {
      const value = out[s.name] ?? defaultOf(s);
      if (f.outputs) f.outputs[key] = value;
      if (s.type === 'props' && value?.length) f.props?.push(...value.map((p, k) => (p.id === undefined ? { ...p, id: `${name}:${k}` } : p)));
      if (s.type === 'event' && value !== null && value !== undefined) context.ctx.emit(s.name, +value || 0);
    }
  };
}

// ---- the context: one per node instance, its fields read from the frame it runs on
function contextFor(skeleton, name) {
  const bones = new Map(), boneOf = (bone) => (bones.has(bone) ? bones.get(bone) : bones.set(bone, boneNamed(skeleton, bone)).get(bone));
  let f = null, posed = null, shown = null;
  const grips = {};
  const pose = () => (posed ??= f.pose.update(f.x, f.body));
  // (each joint where the Character's model draws it: what is held and loosed leaves from the body as seen)
  const joint = (b) => (shown ??= drawnJoints(f, pose()))[b];
  const ctx = {
    get world() { return f.world; },
    get time() { return f.time; },
    pose: {
      names: skeleton.names,
      // a bone's own name in the Skeleton, a canonical one (RightWrist) found by its role
      name: (bone) => skeleton.names[boneOf(bone)] ?? bone,
      // a hand's grip socket (grips.js gripOf): its bone, and the point and turn in its frame where a handle lies
      grip: (side) => (grips[side] ??= gripOf(skeleton, side)),
      at: (bone) => { const b = boneOf(bone); return b < 0 ? null : Array.from(joint(b)); },
      rotation: (bone) => { const b = boneOf(bone); return b < 0 ? null : Array.from(pose().turned[b]); },
      // a point in the world as `bone` holds it, in the bone's own frame
      toBone: (bone, point) => { const b = boneOf(bone); if (b < 0) return null; const p = pose(); return qrot(qconj(Array.from(p.turned[b])), point.map((v, k) => v - joint(b)[k])); },
      fromBone: (bone, point) => { const b = boneOf(bone); if (b < 0) return null; const p = pose(); return qrot(Array.from(p.turned[b]), point).map((v, k) => v + joint(b)[k]); },
    },
    get character() { return f.character(); },
    get name() { return name; },
    get things() { return f.things ?? {}; },
    get held() { return f.carrying ?? null; },
    get playing() { return f.rules?.[0] ?? null; },
    take: (thing) => !!f.take?.(thing),
    get actions() { return f.actions; },
    get view() { return f.view ?? null; },
    emit: (event, value = 1) => f.events?.push({ kind: 'output', name: event, part: name, value, at: [...f.body.position] }),
    faceTo: (heading) => f.faceTo?.(heading),
    prompt: (action, text) => { if (f.prompts) f.prompts[action] = text; },
    hud: (label, value) => { if (f.hud) f.hud[label] = String(value); },
    // (what the nodes ask of the view this frame, together: their zooms multiplied, the strongest shake, the last aim and eye)
    camera: ({ zoom = 1, shake = 0, sway = 0, toward = null, from = null, pull = 0, about = null }) => { const c = f.camera ?? { zoom: 1, shake: 0, sway: 0, toward: null, from: null, pull: 0, about: null }; f.camera = { zoom: c.zoom * zoom, shake: Math.max(c.shake, shake), sway: Math.max(c.sway, sway), toward: toward ?? c.toward, from: from ?? c.from, pull: toward || from ? pull : c.pull, about: about ?? c.about }; },
    get pieces() { return f.pieces ?? []; },
    hide: (ids) => { f.hidden?.push(...ids); },
    wear: (wearable) => ({ show: (n) => { if (f.worn) f.worn[wearable] = n; } }),
    see: (shape) => f.see?.(shape),
    get seeing() { return !!f.seeing; },
  };
  return { ctx, on: (frame) => { f = frame; posed = shown = null; } };
}

// ---- the action layer as nodes read it: each action's value as the Intent gives it, held past HELD, and since when
const HELD = 0.1;
// the actions after a step: `kept` the state carried ({ id: [value, heldFor, wasHeld] }), `values` the Intent's
export function actionsStep(kept, values = {}, dt) {
  for (const id of new Set([...Object.keys(kept), ...Object.keys(values)])) {
    const v = +(values[id] ?? 0), was = kept[id]?.[0] > HELD, held = v > HELD;
    if (!held && !was) { delete kept[id]; continue; }
    kept[id] = [v, held && was ? kept[id][1] + dt : 0, was];
  }
  return kept;
}
// what a node asks of them (contracts.js NodeContext actions), `kept()` the state actionsStep carries
export function actionsOf(kept) {
  const value = (id) => kept()[id]?.[0] ?? 0, held = (id) => value(id) > HELD, was = (id) => !!kept()[id]?.[2];
  return { value, held, pressed: (id) => held(id) && !was(id), released: (id) => !held(id) && was(id), heldFor: (id) => (held(id) ? kept()[id][1] : 0) };
}
