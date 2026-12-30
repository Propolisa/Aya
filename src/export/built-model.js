// A model's glTF as its Body has it built (geometry/build.js): the file a game draws, its places and ways moved and nothing else of it touched.
import { builtBy, isBuilt } from '../geometry/model-build.js';
import { fileOf as modelFileOf } from '../models/index.js';

const FLOAT = 4, HEAD = 20, CHUNK = 8;
/** what a Body's geometry stack builds its model by, as builtBy is told it, and the name that build goes by: { settings, from, neck, key }, or null where the model stays as it was made */
export function buildIn(geometry = []) {
  const entry = geometry.find((e) => e.kind === 'build' && e.enabled !== false), settings = geometry.find((e) => e.kind === 'collider' && e.enabled !== false && e.settings?.aya)?.settings; if (!entry || !settings) return null;
  const { from = {}, neck = false } = entry.settings ?? {}, { controls } = settings.aya; if (!neck && ![...Object.keys(controls), ...Object.keys(from)].some((k) => (controls[k] ?? 0) !== (from[k] ?? 0))) return null;
  return { settings, from, neck, key: JSON.stringify([settings.scene, controls, from, neck]) };
}
/** a .glb's `bytes` built so */
export function builtGlb(bytes, { settings, from, neck }) {
  const file = Uint8Array.from(bytes), view = new DataView(file.buffer), length = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(file.subarray(HEAD, HEAD + length))), start = HEAD + length + CHUNK;
  const of = (i, size) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView]; return { a, at: start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride: v.byteStride ?? size }; };
  const three = (i) => { const { a, at, stride } = of(i, 3 * FLOAT); return { a, told: Float32Array.from({ length: 3 * a.count }, (_, k) => view.getFloat32(at + Math.floor(k / 3) * stride + FLOAT * (k % 3), true)), tell: (P) => P.forEach((v, k) => view.setFloat32(at + Math.floor(k / 3) * stride + FLOAT * (k % 3), v, true)) }; };
  const counted = (i, count) => { if (i === undefined) return Uint32Array.from({ length: count }, (_, k) => k); const wide = { 5121: 1, 5123: 2, 5125: 4 }[json.accessors[i].componentType], { a, at, stride } = of(i, wide); return Uint32Array.from({ length: a.count }, (_, k) => (wide === 4 ? view.getUint32(at + k * stride, true) : wide === 2 ? view.getUint16(at + k * stride, true) : view.getUint8(at + k * stride))); };
  const parts = new Map(); for (const node of json.nodes) if (node.mesh !== undefined && node.skin !== undefined && isBuilt(node.name)) for (const { attributes, indices } of json.meshes[node.mesh].primitives) if (attributes.NORMAL !== undefined && !parts.has(attributes.POSITION)) parts.set(attributes.POSITION, { P: three(attributes.POSITION), N: three(attributes.NORMAL), indices });
  // (a model in centimetres is built in metres and told back in its own)
  const all = [...parts.values()], unit = all.some(({ P }) => P.told.some((v) => Math.abs(v) > 10)) ? 100 : 1;
  const built = builtBy(settings, from, all.map(({ P, N, indices }) => ({ positions: P.told.map((v) => v / unit), normals: N.told, indices: counted(indices, P.a.count) })), neck);
  built.forEach(({ positions, normals }, i) => { const { P, N } = all[i], Q = positions.map((v) => v * unit); P.tell(Q); N.tell(normals); for (const [k, pick] of [['min', Math.min], ['max', Math.max]]) P.a[k] = [0, 1, 2].map((e) => { let m = Q[e]; for (let v = e; v < Q.length; v += 3) m = pick(m, Q[v]); return m; }); });
  // (the header again, its ranges changed; the rest of the file as it was)
  const text = new TextEncoder().encode(JSON.stringify(json)), room = Math.ceil(text.length / 4) * 4, out = new Uint8Array(HEAD + room + file.length - HEAD - length), head = new DataView(out.buffer);
  out.set(file.subarray(0, HEAD)); out.fill(32, HEAD, HEAD + room); out.set(text, HEAD); out.set(file.subarray(HEAD + length), HEAD + room); head.setUint32(8, out.length, true); head.setUint32(12, room, true); return Object.assign(out, { most: Math.max(0, ...built.map((b) => b.most)) });
}
/** what a package calls its model's file, where its Body has a build of its own */
export const BUILT = 'model.glb';
let last = { key: null, file: null };
/** a Character's model as its Body has it built, as its package ships it: read(path) gives a model's file. None where it is as it was made */
export async function builtFiles(d, read) {
  const build = buildIn(d.body?.geometry), { model } = d.body ?? {}, path = build && model ? modelFileOf(model) : null; if (!path) return {};
  const key = `${path} ${build.key}`; if (last.key !== key) { const bytes = await read(path); if (!bytes) return {}; last = { key, file: builtGlb(bytes, build) }; } return { [BUILT]: last.file };
}
