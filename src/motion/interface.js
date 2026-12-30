// Graphs as functions (docs/motion-graph.md): a Group or a Clip used as one node, through one interface. Its IR is plain
// data, each socket { name, type, default, description } with its type's options; code writes it with defineGraph and
// the type helpers, the Node Editor's Group Input and Output nodes with the same IR. Each type is a zod schema, so a
// socket's JSON Schema and editor field derive from it, and a value is read kindly: defaults filled, repairs warned.
// A use binds each input statically (a value, or a link) or by wire (an input of the graph it is used in), and a point
// in a target's space; a call's inputs are its scope, read by its nodes by name.
import { z } from 'zod';
import { copy3 } from './kinematics.js';
import { targetOf } from './layers/target.js';
import { WarpCurve } from '../clips/time-warp.js';

const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
const Quat = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const runtime = (what) => z.unknown().meta({ description: what });
// (a runtime value, a pose or an event, is wired only: no field edits it)
const wiredOnly = { field: false };

// ---- the type registry: each type its schema from a socket's options, and the value it has when none is given, its name
// in words and its icon (a lucide icon's name)
export const socketTypes = new Map();
export const defineSocketType = (t) => (socketTypes.set(t.type, t), t);
const typeOf = (s) => socketTypes.get(s.type) ?? socketTypes.get('unknown');
export const schemaOf = (s) => typeOf(s).schema(s);
export const defaultOf = (s) => s.default ?? typeOf(s).empty(s);

defineSocketType({ type: 'number', label: 'Number', icon: 'hash', schema: ({ min = -Infinity, max = Infinity }) => z.number().min(min).max(max), empty: ({ min = 0 }) => Math.max(0, min) });
defineSocketType({ type: 'bool', label: 'Flag', icon: 'toggle-left', schema: () => z.boolean(), empty: () => false });
defineSocketType({ type: 'enum', label: 'Choice', icon: 'list', schema: ({ values }) => z.enum(values), empty: ({ values }) => values[0] });
defineSocketType({ type: 'vector', label: 'Vector', icon: 'move-up-right', schema: () => Vec3, empty: () => [0, 0, 0] });
defineSocketType({ type: 'point', label: 'Point', icon: 'locate-fixed', schema: () => Vec3, empty: () => [0, 0, 0] });
defineSocketType({ type: 'rotation', label: 'Rotation', icon: 'rotate-3d', schema: () => Quat, empty: () => [1, 0, 0, 0] });
defineSocketType({ type: 'tracks', label: 'Tracks', icon: 'audio-waveform', schema: () => runtime('Channel tracks'), empty: () => null, ...wiredOnly });
defineSocketType({ type: 'pose', label: 'Pose', icon: 'person-standing', schema: () => runtime('A pose'), empty: () => null, ...wiredOnly });
defineSocketType({ type: 'curve', label: 'Curve', icon: 'spline', schema: () => runtime('A curve'), empty: () => null, ...wiredOnly });
defineSocketType({ type: 'event', label: 'Event', icon: 'zap', schema: () => runtime('An event'), empty: () => null, ...wiredOnly });
defineSocketType({ type: 'text', label: 'Text', icon: 'type', schema: () => z.string(), empty: () => '' });
defineSocketType({ type: 'props', label: 'Props', icon: 'package', schema: () => runtime('Props: { asset, at, rotation, scale, bone, points, colour } each, placed in the scene'), empty: () => [], ...wiredOnly });
defineSocketType({ type: 'asset', label: 'Asset', icon: 'file', schema: ({ kind }) => z.string().meta({ asset: kind, description: `A ${kind} file` }), empty: () => '' });
defineSocketType({ type: 'block', label: 'Datablock', icon: 'box', schema: ({ of }) => z.string().meta({ ref: of, description: `A datablock of ${of}` }), empty: () => '' });
defineSocketType({ type: 'list', label: 'List', icon: 'list-ordered', schema: ({ of }) => z.array(schemaOf(of)), empty: () => [] });
// (keyed: an F-curve, edited as a lane of the Graph Editor while its node is active)
defineSocketType({ type: 'warp', label: 'Time Warp', icon: 'clock-arrow-up', schema: () => WarpCurve, empty: () => ({ keys: [] }), keyed: true, ...wiredOnly });
defineSocketType({ type: 'unknown', label: 'Unknown', icon: 'circle-question-mark', schema: () => z.unknown(), empty: () => null, ...wiredOnly });

// a project's own type: a label, icon and colour, made of a base type (a Trajectory a curve) or named fields of others (a
// Hit { at: point, strength: number }), its schema and empty value derived from them; wired where its base would be
export function defineCustomType({ type, label = type[0].toUpperCase() + type.slice(1), icon = 'shapes', colour, base, fields = [], ...rest }) {
  const of = (s) => ({ ...s, type: base, default: undefined });
  return defineSocketType(base
    ? { ...rest, type, label, icon, colour, base, custom: true, field: typeOf({ type: base }).field, schema: (s) => schemaOf(of(s)), empty: (s) => defaultOf(of(s)) }
    : { ...rest, type, label, icon, colour, fields, custom: true, schema: () => z.object(Object.fromEntries(fields.map((f) => [f.name, schemaOf(f).default(defaultOf(f))]))), empty: () => Object.fromEntries(fields.map((f) => [f.name, defaultOf(f)])) });
}
// the built-in type a type stands on: its own, its base's, or none for one made of fields
export const rootOf = (type) => { const t = socketTypes.get(type); return t?.base ? rootOf(t.base) : t?.fields ? null : type; };

// ---- the code form: a socket's type and options, its default and description among them
const socket = (type) => (options = {}) => ({ type, ...options });
export const number = socket('number'), bool = socket('bool'), vector = socket('vector'), point = socket('point'), rotation = socket('rotation');
export const tracks = socket('tracks'), pose = socket('pose'), curve = socket('curve'), event = socket('event'), text = socket('text'), props = socket('props');
export const warp = socket('warp');
export const enumOf = (values, options = {}) => ({ type: 'enum', values, ...options });
export const asset = (kind, options = {}) => ({ type: 'asset', kind, ...options });
export const block = (of, options = {}) => ({ type: 'block', of, ...options });
export const list = (of, options = {}) => ({ type: 'list', of, ...options });

// ---- the IR
export const Socket = z.object({
  name: z.string().meta({ description: 'Its name, as its nodes and uses name it' }),
  type: z.string().default('number').meta({ description: `Its type: ${[...socketTypes.keys()].join(', ')}` }),
  default: z.unknown().optional().meta({ description: 'Its value when nothing is bound to it' }),
  description: z.string().default(''),
}).catchall(z.unknown()).meta({ description: "A socket: its name, type, default and description, with its type's options (min, max, values, kind, of)" });
export const Interface = {
  inputs: z.array(Socket).default([]).meta({ description: 'Its inputs, each with a default, so it plays alone' }),
  outputs: z.array(Socket).default([]).meta({ description: 'Its outputs' }),
};
const sockets = (named = {}) => Object.entries(named).map(([name, s]) => Socket.parse({ name, ...s }));
// a graph's interface from its code form ({ inputs: { draw: number({ min: 0, max: 1 }) }, outputs }), the rest kept
export const defineGraph = ({ inputs, outputs, ...rest }) => ({ ...rest, inputs: sockets(inputs), outputs: sockets(outputs) });

// a value for a socket, read kindly: its default when none, a number clamped, anything else it refuses its default, warned
export function valueFor(s, value) {
  if (value === undefined) return defaultOf(s);
  const read = schemaOf(s).safeParse(value); if (read.success) return read.data;
  if (s.type === 'number' && typeof value === 'number') return Math.min(s.max ?? Infinity, Math.max(s.min ?? -Infinity, value));
  console.warn(`input ${s.name}: ${JSON.stringify(value)} is no ${s.type}; its default is used`);
  return defaultOf(s);
}

// the inputs a field edits as one form's schema (the Clip editor's Preview, the Node Editor's), each its type's schema
// with its default and description
export const formOf = (inputs) => z.object(Object.fromEntries(inputs.filter((s) => typeOf(s).field !== false)
  .map((s) => [s.name, schemaOf(s).default(defaultOf(s)).meta({ description: s.description })])));
// values by name as a use's static bindings
export const boundTo = (values = {}) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { value }]));

// ---- binding: how a use gives each input its value
export const Binding = z.object({
  value: z.unknown().optional().meta({ description: 'A value of its type (a point in the space below), or a link' }),
  input: z.string().default('').meta({ description: "Wired: an input of the graph it is used in, by name (a Character's are the values its player asks); its value when empty" }),
  space: z.enum(['character', 'world', 'socket']).default('character').meta({ description: 'What a point is measured from: the character (right, up, ahead), the world, or a bone (socket)' }),
  socket: z.string().default('spine').meta({ description: 'The bone a socket point is held by' }),
}).meta({ description: 'What an input is given: a value or a wire' });
export const Bindings = z.record(z.string(), Binding).default({}).meta({ description: 'What each input is given, by name; its default when none' });

// the inputs a use wires from the graph it is used in, by name
export const wiredInputs = (bindings = {}) => Object.values(bindings).map((b) => b.input).filter(Boolean);

// A call's scope as a function of a frame: each input's value, from its binding or its default; a point in the world
export function callOf(inputs, bindings = {}, skeleton, keyed = {}) {
  const scope = {}, reads = inputs.map((s) => [s.name, reader(s, bindings[s.name], skeleton, keyed)]);
  return (f) => { for (const [name, read] of reads) scope[name] = read(f); return scope; };
}
// The scope of calls within calls (a Group's layer in a Group, a Clip's node): each call read in the one it is within
export function scopeOf(calls = [], skeleton) {
  if (!calls.length) return null;
  const scopes = calls.map((c) => callOf(c.inputs, c.bindings, skeleton, c.keyed));
  return (f) => { for (const read of scopes) f.inputs = read(f); return f.inputs; };
}
// (a point keyed in the Clip, in the world, stands for its value where its player gives none)
function reader(s, b, skeleton, keyed) {
  const own = valueFor(s, b?.value);
  if (s.type !== 'point') return b?.input ? (f) => f.inputs?.[b.input] ?? own : () => own;
  const out = new Float64Array(3), place = targetOf({ space: 'character', socket: 'spine', ...b, target: own }, skeleton) ?? targetOf({ space: 'character', target: own }, skeleton);
  // (a point held by a bone reads the pose as it is at the node that uses it)
  const posed = b?.space === 'socket' ? (f) => (f.pose.update(f.x, f.body), place(f, out)) : (f) => place(f, out);
  const given = b?.input || b?.value !== undefined;
  return (f) => { const wired = b?.input ? f.inputs?.[b.input] : !given && keyed[s.name]; return wired ? copy3(out, wired) : posed(f); };
}
