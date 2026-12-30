// The model file: a JSON header (contracts.js ModelHeader), then its binary buffers. Atoms are stored most significant
// first, so a quality tier is a prefix of every per-atom buffer and writing a tier cuts them there. Layout: MAGIC (u32),
// header length (u32), header, padding to 4 bytes, the buffers (each at a multiple of 4 from there).
import { ModelHeader } from './contracts.js';
import { stages, methodFor } from './stages.js';
import { toWxyz, JOINTS, CONTACT_POINTS } from './body.js';
import { motionSkeleton } from './skeleton.js';
import { rowIndex } from './neighbours.js';
import { layersOf } from './learned/networks.js';
import './methods/index.js';

const MAGIC = 0x4d415941, TYPES = { f32: Float32Array, i16: Int16Array, u8: Uint8Array, i8: Int8Array, u32: Uint32Array };
// the i16 full scale: a quantized value is q / FULL of its field's scale
export const FULL = 32767;
// per atom in the index buffer: its kind, offset and length in the atoms buffer
export const KIND = { cycle: 0, move: 1 }, INDEX = 3, CONTACT_RANGES = 8, SOURCE_FIELDS = 3;
const align = (n) => Math.ceil(n / 4) * 4;
const typeOf = (a) => Object.keys(TYPES).find((t) => a instanceof TYPES[t]);

// a header and its buffers, by name, as bytes: the model file's layout, which a learned network's file shares
export function writeContainer(header, arrays, magic = MAGIC) {
  const buffers = {}; let size = 0;
  for (const [name, a] of Object.entries(arrays)) { buffers[name] = { offset: size, length: a.length, type: typeOf(a), scale: header.buffers?.[name]?.scale ?? 1 }; size = align(size + a.byteLength); }
  const json = new TextEncoder().encode(JSON.stringify({ ...header, buffers })), at = align(8 + json.length), out = new Uint8Array(at + size), view = new DataView(out.buffer);
  view.setUint32(0, magic, true); view.setUint32(4, json.length, true); out.set(json, 8);
  for (const [name, a] of Object.entries(arrays)) out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at + buffers[name].offset);
  return out;
}

export const writeModel = (header, arrays) => writeContainer(header, arrays);

// a container's header, checked by `parse`, and its buffers as typed arrays
export function readContainer(bytes, parse = (json) => json, magic = MAGIC) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== magic) throw new Error(magic === MAGIC ? 'not a motion model file' : 'not the file expected');
  const n = view.getUint32(4, true), at = align(8 + n), header = parse(JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))));
  const arrays = Object.fromEntries(Object.entries(header.buffers).map(([name, b]) => {
    const T = TYPES[b.type], start = bytes.byteOffset + at + b.offset;
    return [name, start % T.BYTES_PER_ELEMENT ? new T(bytes.slice(at + b.offset, at + b.offset + b.length * T.BYTES_PER_ELEMENT).buffer) : new T(bytes.buffer, start, b.length)];
  }));
  return { header, arrays };
}
// the model file's header, checked by its contract, and its buffers
export const readModel = (bytes) => readContainer(bytes, (json) => ModelHeader.parse(json));

// a quality tier of a model: its first `tiers[tier]` atoms, every per-atom buffer cut there, and a covariance field cut
// where its tiers say (its first anchors)
export function tierOf({ header, arrays }, tier) {
  const n = header.atoms.tiers[tier]; if (n === undefined) throw new Error(`no tier ${tier}`);
  const index = arrays[header.atoms.index], kinds = Array.from({ length: n }, (_, i) => index[INDEX * i]);
  const end = n ? index[INDEX * (n - 1) + 1] + index[INDEX * (n - 1) + 2] : 0, dims = header.latent.dims;
  const field = header.covariance.tiers?.[tier];
  const cut = { [header.atoms.index]: INDEX * n, [header.atoms.buffer]: end, [header.latent.buffer]: dims * n, [header.contacts.buffer]: CONTACT_RANGES * n, ...(header.sources && { [header.sources.buffer]: SOURCE_FIELDS * n }), ...(field && { [header.covariance.buffer]: field }) };
  return {
    header: { ...header,
      atoms: { ...header.atoms, cycles: kinds.filter((k) => k === KIND.cycle).length, moves: kinds.filter((k) => k === KIND.move).length, tiers: Object.fromEntries(Object.entries(header.atoms.tiers).filter(([, m]) => m <= n)) },
      actions: header.actions.map((a) => ({ ...a, atoms: a.atoms.filter((i) => i < n) })).filter((a) => a.atoms.length) },
    arrays: Object.fromEntries(Object.entries(arrays).map(([name, a]) => [name, name in cut ? a.subarray(0, cut[name]) : a])),
  };
}

// a build stage's method as the model recorded it, for reading back what it wrote
export function readerFor(header, stage) {
  const choice = header.pipeline[stage], method = stages.get(stage).methods.get(choice?.method);
  if (!method?.read) throw new Error(`the ${stage} method ${choice?.method} cannot be read here`);
  return method.read(method.settings.parse(choice.settings ?? {}));
}

// a move's id: its source clip and where its span starts, so a rule's pinned moves outlast a rebuild
export const moveId = (clip, from) => `${clip}@${from.toFixed(2)}`;
// where an atom comes from: its clip, the clip's library key, its span in it (s) and, where its clip measured less than
// all, each joint's weight (src/corpus/weights.js; by its id in a model built before two atoms could share one); null for a model built before sources
export function sourcesOf(header, arrays) {
  const from = header.sources && arrays[header.sources.buffer];
  return (atom) => {
    if (!from) return null;
    const at = SOURCE_FIELDS * atom, c = from[at], clip = header.sources.clips[c], span = [from[at + 1], from[at + 2]];
    const id = moveId(clip, span[0]), weight = header.weights?.[atom] ?? header.weights?.[id];
    return { id, clip, key: header.sources.keys?.[c] ?? null, span, ...(weight && { weight }) };
  };
}

// The model as the runtime uses it: the skeleton, the cycles' coefficients and latent points dequantized with their clips, the moves
// decoded by the method that coded them, the covariance field, the actions, styles and slope, and its learned networks.
export function loadModel(bytes, { tier } = {}) {
  const file = readModel(bytes), { header, arrays } = tier ? tierOf(file, tier) : file;
  const index = arrays[header.atoms.index], q = arrays[header.atoms.buffer], unit = header.buffers[header.atoms.buffer].scale;
  const basis = arrays[header.basis.buffer], rows = Array.from({ length: header.basis.terms }, (_, i) => basis.subarray(5 * i, 5 * i + 5));
  const scales = [KIND.cycle, KIND.move].map((kind) => Float64Array.from(rows.filter((r) => r[0] === kind), (r) => r[4] * unit));
  const terms = rows.filter((r) => r[0] === KIND.cycle && r[1] === 2).map((r) => [r[2], r[3]]);
  const n = header.atoms.cycles + header.atoms.moves, dims = header.latent.dims, latent = arrays[header.latent.buffer], contacts = arrays[header.contacts.buffer];
  const C = header.channels.length, stride = 1 + C + 2 * terms.length, cycleAtoms = [], moveAtoms = [];
  for (let i = 0; i < n; i++) (index[INDEX * i] === KIND.cycle ? cycleAtoms : moveAtoms).push(i);
  const coeffs = new Float64Array(cycleAtoms.length * stride), points = new Float64Array(cycleAtoms.length * dims), ranges = new Float64Array(cycleAtoms.length * CONTACT_RANGES);
  cycleAtoms.forEach((atom, j) => {
    const at = index[INDEX * atom + 1]; for (let s = 0; s < stride; s++) coeffs[j * stride + s] = q[at + s] * scales[KIND.cycle][s];
    points.set(latent.subarray(atom * dims, atom * dims + dims), j * dims); ranges.set(contacts.subarray(atom * CONTACT_RANGES, atom * CONTACT_RANGES + CONTACT_RANGES), j * CONTACT_RANGES);
  });
  const decode = readerFor(header, 'moves'), source = sourcesOf(header, arrays), slot = new Map(cycleAtoms.map((a, j) => [a, j]));
  const moves = moveAtoms.map((atom) => {
    const at = index[INDEX * atom + 1], length = index[INDEX * atom + 2];
    const id = source(atom)?.id ?? String(atom);
    return { atom, ...decode(q.subarray(at, at + length), scales[KIND.move], C), id, labels: header.labels?.[id] ?? null, source: source(atom), point: Array.from(latent.subarray(atom * dims, atom * dims + dims)), range: Array.from(contacts.subarray(atom * CONTACT_RANGES, atom * CONTACT_RANGES + CONTACT_RANGES)) };
  });
  const moveOf = new Map(moves.map((m) => [m.atom, m]));
  const skeleton = { names: header.skeleton.names, parents: header.skeleton.parents, rest: header.skeleton.rest, meanQ: (header.skeleton.orient ?? header.skeleton.names.map(() => [0, 0, 0, 1])).map(toWxyz) };
  const clipOf = (atom) => source(atom)?.clip ?? null;
  return {
    learned: true, header, skeleton, channels: C, dims, terms,
    cycles: { count: cycleAtoms.length, stride, coeffs, points, ranges, atoms: cycleAtoms, index: rowIndex(points, dims), clips: cycleAtoms.map(clipOf), sources: cycleAtoms.map(source), reach: header.reach ? cycleAtoms.map((a) => header.reach[a]) : null },
    moves,
    actions: header.actions.map((a) => ({ id: a.id, axes: a.axes, cycles: a.atoms.filter((i) => slot.has(i)).map((i) => slot.get(i)), moves: a.atoms.filter((i) => moveOf.has(i)).map((i) => moveOf.get(i)) })),
    styles: new Map(header.styles.map((s) => [s.id, Float64Array.from(s.direction)])),
    slope: header.slope && { channels: header.slope.channels, b: arrays[header.slope.buffer], range: header.slope.range },
    covariance: readerFor(header, 'covariance')(header.covariance, arrays[header.covariance.buffer], dims),
    rank: header.rank ? { places: arrays[header.rank.buffer], scales: header.rank.scales } : null,
    networks: header.networks && Object.fromEntries(Object.entries(header.networks).map(([name, spec]) => [name, layersOf(spec, arrays)])),
  };
}

// whether a pipeline's synthesis plays a model built from the corpus, else the control model of the Character's Skeleton
export const learns = (pipeline) => methodFor(pipeline, 'synthesis').learned !== false;

// The model of a Skeleton alone, for a synthesis that learns nothing (the 'rest' method): its latent space is the control
// (forward and sideways speed, turn rate), so the latent point is the root's travel; no cycles, moves or styles; its prior
// leaves every joint equally free. The runtime plays it as any model, on the Character's own skeleton.
export function controlModel(block) {
  const skeleton = motionSkeleton(block), C = JOINTS + 3 * skeleton.names.length + CONTACT_POINTS.length, joints = Array.from({ length: C - JOINTS - CONTACT_POINTS.length }, (_, k) => JOINTS + k);
  const n = joints.length, prior = { channels: joints, mean: new Float64Array(n), variance: new Float64Array(n).fill(1), covariance: joints.map(() => new Float64Array(n)), low: new Float64Array(n).fill(-Math.PI), high: new Float64Array(n).fill(Math.PI), distance: () => 0 };
  return {
    learned: false, header: { pipeline: {} }, skeleton, channels: C, dims: 3, terms: [],
    cycles: { count: 0, stride: 1 + C, coeffs: new Float64Array(0), points: new Float64Array(0), ranges: new Float64Array(0), atoms: [], index: rowIndex(new Float64Array(0), 3), clips: [], sources: [] },
    moves: [], actions: [], styles: new Map(), slope: null, covariance: { at: () => prior }, locomotion: { identity: true, dims: 3 },
  };
}

