// GNM's head (Google LLC, Apache 2.0, github.com/google/GNM), the mean or one of its identities, as a skinned character's
// { meshes, skeleton } on the body of a person of MakeHuman's: its skin, eyes, teeth and tongue, a mesh each
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const CACHE = 'data/cache/mocap/', FROM = 'https://huggingface.co/Propolisa/gnm-webgpu-models/resolve/main/gnm/';
async function file(name) { const at = `${CACHE}gnm-gnm-${name}`; if (!existsSync(at)) { const r = await fetch(FROM + name); if (!r.ok) throw new Error(`${name}: ${r.status}`); mkdirSync(CACHE, { recursive: true }); writeFileSync(at, Buffer.from(await r.arrayBuffer())); } return readFileSync(at); }
let kept = null;
export async function gnmModel() {
  if (kept) return kept; const [meta, bin, mesh] = [JSON.parse(await file('gnm.json')), await file('gnm.bin'), JSON.parse(await file('mesh.json'))];
  const array = (n) => { const { offset, shape } = meta.arrays[n]; return new Float32Array(bin.buffer.slice(bin.byteOffset + offset, bin.byteOffset + offset + 4 * shape.reduce((a, b) => a * b, 1))); };
  return (kept = { template: array('template'), joints: array('template_joints'), identity: array('identity_basis'), parts: mesh.parts, remap: mesh.remap, colours: mesh.colors, contact: meta.contact });
}
/** GNM's vertices of an identity (a coefficient each of its basis, none its mean) */
export const shapeOf = ({ template, identity }, by = []) => { const P = Float64Array.from(template); by.forEach((c, k) => { if (c) for (let i = 0; i < P.length; i++) P[i] += c * identity[k * P.length + i]; }); return P; };

const PARTS = { skin: 'Body', eye_exteriors: 'Eyes', upper_teeth_and_gums: 'Upper Teeth', lower_teeth_and_gums: 'Lower Teeth', tongue: 'Tongue' };
/** a person's head as GNM would have it, on their body */
export async function gnmPerson(person, by = null) { return onBody(shapeOf(await gnmModel(), by ?? (await identityOf(person)).by), person); }
/** the head on a body: `P` its vertices, its eyes where the body's are; `partings` where its lids and lips part, [the upper's
 * edge, the lower's] of each eye and the mouth */
export async function onBody(P, { meshes: [body], skeleton }) {
  const { parts, remap, contact } = await gnmModel(), head = skeleton.names.findIndex((n) => /Head$/.test(n)), neck = skeleton.names.findIndex((n) => /Neck$/.test(n)), H = skeleton.at[head];
  const eyes = [...new Set(parts.eye_exteriors)].map((v) => remap[v]), middle = [0, 1, 2].map((e) => eyes.reduce((s, v) => s + P[3 * v + e], 0) / eyes.length), to = [0, H[1] + 0.055, H[2] + 0.075].map((v, e) => v - middle[e]);
  const made = Object.entries(PARTS).map(([part, name]) => {
    const used = [...new Set(parts[part].map((v) => remap[v]))], at = new Map(used.map((v, i) => [v, i])), positions = used.flatMap((v) => [0, 1, 2].map((e) => P[3 * v + e] + to[e])), indices = parts[part].map((v) => at.get(remap[v])), normals = new Array(positions.length).fill(0);
    for (let t = 0; t < indices.length; t += 3) { const c = indices.slice(t, t + 3), [a, b, d] = c.map((v) => positions.slice(3 * v, 3 * v + 3)), u = b.map((v, e) => v - a[e]), w = d.map((v, e) => v - a[e]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const v of c) n.forEach((x, e) => (normals[3 * v + e] += x)); }
    for (let v = 0; v < normals.length; v += 3) { const l = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1; for (let e = 0; e < 3; e++) normals[v + e] /= l; }
    return { name, positions, normals, indices, joints: used.flatMap((v, i) => [positions[3 * i + 1] > H[1] - (positions[3 * i + 2] > H[2] + 0.02 ? 0.085 : 0.03) ? head : neck, 0, 0, 0]), weights: used.flatMap(() => [1, 0, 0, 0]) };
  });
  // (the body's own head taken off)
  const keep = (v) => ![0, 1, 2, 3].some((q) => (body.joints[4 * v + q] === head || body.joints[4 * v + q] === neck) && body.weights[4 * v + q] > 0.3), indices = []; for (let t = 0; t < body.indices.length; t += 3) { const c = body.indices.slice(t, t + 3); if (c.every(keep)) indices.push(...c); }
  const used = [...new Set(indices)], at = new Map(used.map((v, i) => [v, i])), take = (A, n) => used.flatMap((v) => A.slice(n * v, n * v + n));
  return { meshes: [made[0], { name: 'Trunk', positions: take(body.positions, 3), normals: take(body.normals, 3), joints: take(body.joints, 4), weights: take(body.weights, 4), indices: indices.map((v) => at.get(v)) }, ...made.slice(1)], skeleton, partings: contact.map(({ upper, lower }) => [upper, lower].map((vs) => vs.map((v) => [0, 1, 2].map((e) => P[3 * v + e] + to[e])))), to };
}

/** the identity of GNM's nearest a person's head: closest points taken again as it nears, each coefficient held to what a
 * person's is; a head's size and place are its own */
export async function identityOf({ meshes: [body], skeleton }, rounds = 12, count = 120) {
  const model = await gnmModel(), { template, identity, parts, remap } = model, head = skeleton.names.findIndex((n) => /Head$/.test(n)), H = skeleton.at[head], own = [];
  for (let v = 0; v < body.positions.length / 3; v++) if ([0, 1, 2, 3].some((q) => body.joints[4 * v + q] === head && body.weights[4 * v + q] > 0.6)) own.push([...body.positions.slice(3 * v, 3 * v + 3), ...body.normals.slice(3 * v, 3 * v + 3)]);
  const skin = [...new Set(parts.skin.map((v) => remap[v]))].filter((v, i) => i % 4 === 0 && template[3 * v + 1] > 0.2), extent = (ps) => { const y = ps.map((p) => p[1]).sort((a, b) => a - b); return y.at(-1) - y[0]; };
  let size = 0.9, at = [0, H[1] + 0.055 - 0.9 * 0.303, H[2] + 0.075 - 0.9 * 0.1], by = new Array(count).fill(0), off = 0;
  for (let round = 0; round < rounds; round++) {
    const P = shapeOf(model, by), n = count + 4, A = Array.from({ length: n }, () => new Float64Array(n)), g = new Float64Array(n); off = 0; let used = 0;
    for (const v of skin) {
      const q = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], p = q.map((x, e) => size * x + at[e]); let best = null, near = 0.03 ** 2; for (const o of own) { const d = (o[0] - p[0]) ** 2 + (o[1] - p[1]) ** 2 + (o[2] - p[2]) ** 2; if (d < near) { near = d; best = o; } } if (!best) continue;
      const N = best.slice(3), e = N.reduce((s, x, i) => s + x * (best[i] - p[i]), 0), row = new Float64Array(n); for (let k = 0; k < count; k++) { const b = k * P.length + 3 * v; row[k] = size * (N[0] * identity[b] + N[1] * identity[b + 1] + N[2] * identity[b + 2]); } N.forEach((x, i) => { row[count + i] = x; row[count + 3] += x * q[i]; });
      off += Math.abs(e); used++; for (let i = 0; i < n; i++) { g[i] += row[i] * e; for (let j = 0; j <= i; j++) A[i][j] += row[i] * row[j]; }
    }
    off /= used; const hold = used * 0.0009 ** 2; for (let i = 0; i < n; i++) { for (let j = i + 1; j < n; j++) A[i][j] = A[j][i]; if (i < count) { A[i][i] += hold; g[i] -= hold * by[i]; } else A[i][i] += 1e-9; }
    for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) { const f = A[k][i] / A[i][i]; if (!f) continue; for (let j = i; j < n; j++) A[k][j] -= f * A[i][j]; g[k] -= f * g[i]; }
    const x = new Float64Array(n); for (let i = n - 1; i >= 0; i--) { let s = g[i]; for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
    by = by.map((c, k) => c + x[k]); at = at.map((v, i) => v + x[count + i]); size += x[count + 3];
  }
  return { by, size, off, at };
}

/** what GNM knows of a character's face, once laid on it: its eye, its lids' corners and heights and its mouth's corner and
 * middle, of its right side, both sides' mean (fitBody's `known`) */
export async function knownOf(character) {
  const model = await gnmModel(), { by, size, at, off } = await identityOf(character, 16, 200), P = shapeOf(model, by), pt = (v) => [0, 1, 2].map((e) => size * P[3 * v + e] + at[e]), mean = (a, b) => a.map((v, e) => (v + (e ? b[e] : -b[0])) / 2);
  const eyes = [1, -1].map((side) => { const ps = [...new Set(model.parts.eye_exteriors.map((v) => model.remap[v]))].map(pt).filter((p) => (p[0] - at[0]) * side > 0), [lo, hi] = [Math.min, Math.max].map((f) => [0, 1, 2].map((e) => ps.reduce((s, p) => f(s, p[e]), ps[0][e]))), r = (hi[0] - lo[0] + hi[1] - lo[1]) / 4; return { at: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2] - r], r }; });
  const lids = [0, 1].map((i) => { const [upper, lower] = ['upper', 'lower'].map((k) => model.contact[i][k].map(pt)), all = [...upper, ...lower].sort((a, b) => Math.abs(a[0] - at[0]) - Math.abs(b[0] - at[0])), [inner, outer] = [all[0], all.at(-1)], rise = (p) => p[1] - inner[1] - (outer[1] - inner[1]) * (p[0] - inner[0]) / (outer[0] - inner[0]); return { side: Math.sign(inner[0] - at[0]), inner, outer, up: Math.max(...upper.map(rise)), low: -Math.min(...lower.map(rise)) }; }).sort((a, b) => b.side - a.side);
  const lips = [...model.contact[2].upper, ...model.contact[2].lower].map(pt).sort((a, b) => a[0] - b[0]), corner = mean(lips.at(-1), lips[0]), middle = lips[lips.length >> 1];
  return { off, eye: { at: mean(eyes[0].at, eyes[1].at), r: (eyes[0].r + eyes[1].r) / 2 }, lids: { inner: mean(lids[0].inner, lids[1].inner), outer: mean(lids[0].outer, lids[1].outer), up: (lids[0].up + lids[1].up) / 2, low: (lids[0].low + lids[1].low) / 2 }, mouth: { corner: [1.15 * corner[0], corner[1], corner[2]], middle: [0, middle[1], middle[2]] } };
}
