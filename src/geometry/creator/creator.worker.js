// The Body creator's heavy work off the page's thread: pictures of what controls do to a body, a body's surface as a mesh and that
// mesh slid onto the body as it changes, and a body fitted to a model, told a step at a time so it can be watched.
import { compile, distanceOf } from '@propolisa/sdf';
import { meshProgram } from '@propolisa/sdf/mesh/program-mesh.cpu.js';
import { partNamed } from '../../motion/bones.js';
import { fitBodyWith, portrait, tuned } from '../aya/index.js';
import { creasesOf } from '../aya/creases.js';
import { distanceTo } from '../aya/detail.js';
import { skinGrid, skinOf, toBake } from '../aya/likeness.js';
import { reaching } from '../aya/settle.js';
import { meshOf } from '../gnm.js';
import { packedLists, partLists, partTies } from './handed-lists.js';
import { matchingOnCard } from './match-card.js';
import { DRESSED } from './regions.js';

const xyz = (from) => { const out = new Float32Array((from.length / 4) * 3); for (let i = 0, k = 0; i < from.length; i += 4) { out[k++] = from[i]; out[k++] = from[i + 1]; out[k++] = from[i + 2]; } return out; };
const rows = (A) => Array.from({ length: A.length / 3 }, (_, v) => [A[3 * v], A[3 * v + 1], A[3 * v + 2]]);
const cardHere = async () => { try { return (await (await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }))?.requestDevice()) ?? null; } catch { return null; } };
const JOBS = {
  // (for photo-person.js, and like it left out of a build)
  ...(import.meta.env.DEV && { finer: async ({ frames, kept, times }, say) => { const { finerOf } = await import('./still-frames.js'), out = finerOf(frames, kept, times); say(out, [out.data.buffer]); } }),
  mesh: ({ scene, points, region }, say) => { const m = meshProgram(compile(scene), { points, ...(region && { region }) }), out = { positions: xyz(m.positions), normals: xyz(m.normals), ids: Int32Array.from(m.ids), colours: Float32Array.from(m.colours), indices: Uint32Array.from(m.indices) }; say(out, Object.values(out).map((a) => a.buffer)); },
  // (each vertex along the field's slope to where the surface is now, twice over, and the way it faces there)
  slide: ({ scene, positions: P }, say) => {
    const f = distanceOf(compile(scene)), N = new Float32Array(P.length), h = 4e-4, far = 0.02;
    for (let i = 0; i < P.length; i += 3) { let [x, y, z] = [P[i], P[i + 1], P[i + 2]], nx = 0, ny = 0, nz = 0; for (let k = 0; k < 3; k++) { const d = f(x, y, z); nx = f(x + h, y, z) - d; ny = f(x, y + h, z) - d; nz = f(x, y, z + h) - d; const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l; if (Math.abs(d) < 5e-5) break; const s = Math.max(-far, Math.min(far, d)); x -= s * nx; y -= s * ny; z -= s * nz; } P[i] = x; P[i + 1] = y; P[i + 2] = z; N[i] = nx; N[i + 1] = ny; N[i + 2] = nz; }
    say({ positions: P, normals: N }, [P.buffer, N.buffer]);
  },
  // (each of its triangles given the place on a model's own skin nearest it: which of `sources` { positions, indices, uvs } it is on, or -1, and its corners' uvs there)
  wear: ({ positions: P, normals: N, indices: I, sources }, say) => {
    const near = distanceTo(sources.map(({ positions: Q, indices }) => ({ points: Array.from({ length: Q.length / 3 }, (_, v) => [Q[3 * v], Q[3 * v + 1], Q[3 * v + 2]]), indices })), 1, 0.01, 0.015), n = I.length / 3, mean = (A, t) => { const v = [0, 0, 0]; for (let k = 0; k < 3; k++) for (let e = 0; e < 3; e++) v[e] += A[3 * I[3 * t + k] + e] / 3; return v; },
      // (which way round its triangles are wound, by the way its corners face)
      way = Math.sign(near.triangles.reduce((q, { n: m, s, v }, i) => (i % 7 ? q : q + v.reduce((r, c) => r + m[0] * sources[s].normals[3 * c] + m[1] * sources[s].normals[3 * c + 1] + m[2] * sources[s].normals[3 * c + 2], 0)), 0)) || 1, uvs = new Float32Array(6 * n), of = new Int16Array(n).fill(-1);
    // (past an open edge of it there is no skin)
    for (let t = 0; t < n; t++) {
      const c = [0, 1, 2].map((k) => { const v = 3 * I[3 * t + k]; return [P[v], P[v + 1], P[v + 2]]; }), hit = near(...mean(P, t), mean(N, t).map((x) => way * x)); if (!hit || hit.past > 0.002) continue; const { p: [a, b, d], s, v } = near.triangles[hit.t], U = sources[s].uvs, u = b.map((x, e) => x - a[e]), w = d.map((x, e) => x - a[e]), dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], uu = dot(u, u), uw = dot(u, w), ww = dot(w, w), over = uu * ww - uw * uw || 1; of[t] = s;
      c.forEach((q, k) => { const r = q.map((x, e) => x - a[e]), ru = dot(r, u), rw = dot(r, w), g = Math.max(-1, Math.min(2, (ww * ru - uw * rw) / over)), h = Math.max(-1, Math.min(2, (uu * rw - uw * ru) / over)); for (let e = 0; e < 2; e++) uvs[6 * t + 2 * k + e] = U[2 * v[0] + e] * (1 - g - h) + U[2 * v[1] + e] * g + U[2 * v[2] + e] * h; });
    }
    edgedOn(P, I, of, uvs);
    // (wound the other way from the model's, its material would light them as their backs)
    let mine = 0; for (let t = 0; t < n; t += 7) { const c = [0, 1, 2].map((k) => { const v = 3 * I[3 * t + k]; return [P[v], P[v + 1], P[v + 2]]; }), u = c[1].map((x, e) => x - c[0][e]), w = c[2].map((x, e) => x - c[0][e]), m = mean(N, t); mine += (u[1] * w[2] - u[2] * w[1]) * m[0] + (u[2] * w[0] - u[0] * w[2]) * m[1] + (u[0] * w[1] - u[1] * w[0]) * m[2]; }
    say({ uvs, of, turned: Math.sign(mine) !== way }, [uvs.buffer, of.buffer]);
  },
  // (a model's skin, or its eyes, about a region, as the card asks it (aya/likeness.js); `face` where to tell its skin by; and to `bake`, all it needs to make a body a likeness of it)
  ready: ({ of, skin, eyes, sources, face, region, without, ebb, fade, easy, bake, meets }, say) => {
    const meshes = sources.map(({ positions, normals, indices }) => ({ points: rows(positions), normals: rows(normals), indices })), own = skinOf(meshes, distanceOf(compile(skin)), distanceOf(compile(eyes)), face, region, meets), mine = of === 'eyes' ? own.eyes : [own.skin], on = mine.map(({ mesh, indices }) => ({ mesh, indices: Uint32Array.from(indices) })); if (!mine.length) return say({ laid: null, on });
    const laid = bake ? toBake(mine[0], of === 'eyes' ? [own.skin] : own.eyes, region, { without, ebb, fade, easy }) : skinGrid(mine[0], region); say({ laid, on, scene: bake && reaching(of === 'eyes' ? eyes : skin, [...region.slice(0, 3), 1.2 * region[3] + 0.03]) }, [laid.corners, laid.ways, laid.shades, laid.grid.starts, laid.grid.lists, ...(bake ? [laid.around] : [])].map((a) => a.buffer));
  },
  // (light handed on: normals are a surface's own where it has none given)
  lists: ({ part, positions, indices, normals = meshOf(positions, indices).normals, is, up }, say) => { const made = partLists(part, positions, normals, indices, is); if (part !== 'head') Object.assign(made, partTies(part, made, positions, normals, up, is)); const bytes = packedLists(made); say({ bytes }, [bytes]); },
  ties: ({ part, tables, positions, normals, up }, say) => { const bytes = packedLists({ points: tables.points, cells: 0, ...partTies(part, tables, positions, normals, up) }); say({ bytes }, [bytes]); },
  creases: (input, say) => { const all = creasesOf(input); say({ all }, all.flatMap((c) => [c.lists, c.says, ...c.parts.flatMap((p) => (p ? [p.picks, p.reads] : []))].map((a) => a.buffer))); },
  turn: ({ settings, controls }, say) => say({ scene: (controls ? tuned(settings, controls) : settings).scene }),
  portrait: ({ settings, controls, view }, say) => { const { data, ...size } = portrait((controls ? tuned(settings, controls) : settings).scene, { ...view, dressed: DRESSED }); say({ ...size, data }, [data.buffer]); },
  // (its face settled on the graphics card where a worker has one)
  fit: async ({ meshes, skeleton, options }, say) => {
    const device = await cardHere(), on = new Map(), step = async (going) => { if (!on.has(going)) on.set(going, device && (await matchingOnCard(device, going.spec).catch(() => null))); const made = on.get(going); return made ? going.told(await made.step()) : going.step(); };
    say({ settings: await fitBodyWith(step, meshes, skeleton, (name) => partNamed({ names: skeleton.names, parents: skeleton.parent }, name), { ...options, watched: (told) => say({ step: told }) }) });
  },
};
// (a strip a model's skin stops short of, as where a lid rolls in further than its own does, goes on as the skin it joins, each corner from its nearest; a gap wider than SMALL, m2, is none of its skin)
const SMALL = 3e-4;
function edgedOn(P, I, of, uvs) {
  const n = of.length, by = new Map(), beside = new Map(), key = (v) => `${Math.round(1e5 * P[3 * v])} ${Math.round(1e5 * P[3 * v + 1])} ${Math.round(1e5 * P[3 * v + 2])}`, at = (v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]], area = (t) => { const [a, b, c] = [0, 1, 2].map((k) => at(I[3 * t + k])), u = b.map((x, e) => x - a[e]), w = c.map((x, e) => x - a[e]); return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; }, bare = []; for (let t = 0; t < n; t++) if (of[t] < 0) bare.push(t);
  if (!bare.length) return; for (const t of bare) for (let k = 0; k < 3; k++) { const q = key(I[3 * t + k]); (by.get(q) ?? by.set(q, []).get(q)).push(t); } for (let t = 0; t < n; t++) if (of[t] >= 0) for (let k = 0; k < 3; k++) { const q = key(I[3 * t + k]); if (by.has(q)) (beside.get(q) ?? beside.set(q, []).get(q)).push([t, k]); }
  const seen = new Set(); for (const from of bare) {
    if (seen.has(from)) continue; const gap = [from], rim = []; let wide = 0; seen.add(from); for (let i = 0; i < gap.length; i++) { wide += area(gap[i]); for (let k = 0; k < 3; k++) { const q = key(I[3 * gap[i] + k]); rim.push(...(beside.get(q) ?? [])); for (const t of by.get(q)) if (!seen.has(t)) { seen.add(t); gap.push(t); } } }
    if (wide > SMALL || !rim.length) continue; const s = of[rim[0][0]], edge = rim.filter(([t]) => of[t] === s).map(([t, k]) => ({ p: at(I[3 * t + k]), uv: [uvs[6 * t + 2 * k], uvs[6 * t + 2 * k + 1]] }));
    for (const t of gap) { of[t] = s; const mid = [0, 1, 2].map((e) => (P[3 * I[3 * t] + e] + P[3 * I[3 * t + 1] + e] + P[3 * I[3 * t + 2] + e]) / 3), far = (q, p) => (q.p[0] - p[0]) ** 2 + (q.p[1] - p[1]) ** 2 + (q.p[2] - p[2]) ** 2, own = edge.reduce((b, q) => (far(q, mid) < far(b, mid) ? q : b)); for (let k = 0; k < 3; k++) { const p = at(I[3 * t + k]), near = edge.reduce((b, q) => (Math.hypot(q.uv[0] - own.uv[0], q.uv[1] - own.uv[1]) < 0.02 && far(q, p) < far(b, p) ? q : b), own); uvs[6 * t + 2 * k] = near.uv[0]; uvs[6 * t + 2 * k + 1] = near.uv[1]; } }
  }
}
self.onmessage = async ({ data: { id, kind, ...input } }) => {
  try { await JOBS[kind](input, (out, moved = []) => self.postMessage({ id, ...out }, moved)); } catch (e) { self.postMessage({ id, error: e.message }); }
};
