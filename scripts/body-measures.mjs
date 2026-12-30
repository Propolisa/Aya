// A fitted Body's girths beside its own model's as drawn, clothes and all, cm: node scripts/body-measures.mjs <project>:<body>:<model> ...
// Sized with Aya's own controls and kept in its project: <project>:<body>:<model>:chest=90,waist=80,hips=92
import { readFileSync, writeFileSync } from 'node:fs';
import { compile, distanceOf } from '@propolisa/sdf';
import { projectRoot } from '../server/blocks.js';
import { tuned } from '../src/geometry/aya/index.js';
import { readGlb } from '../src/clips/gltf-clips.js';

const LEVELS = { chest: 0.72, waist: 0.61, hips: 0.51 }, RAYS = 72, SPAN = 0.012;
const girth = (points) => points.reduce((s, p, i) => s + Math.hypot(...p.map((v, e) => v - points[(i + 1) % points.length][e])), 0);
// the outline of points as a tape goes round it: their convex hull
function tape(points) {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => list.reduce((h, p) => { while (h.length > 1 && turn(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); return h; }, []).slice(0, -1);
  return girth([...half(sorted), ...half(sorted.toReversed())]);
}
const colliderIn = (o) => (o && typeof o === 'object' ? (o.kind === 'collider' && o.settings?.scene ? o.settings : Object.values(o).map(colliderIn).find(Boolean)) : null);
function vertices(file) {
  const { json, bin } = readGlb(new Uint8Array(readFileSync(file))), out = [];
  for (const n of json.nodes) if (n.skin !== undefined && !/hair|lash|brow|eye/i.test(n.name)) for (const { attributes } of json.meshes[n.mesh].primitives) {
    const a = json.accessors[attributes.POSITION], v = json.bufferViews[a.bufferView], at = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    out.push(...Array.from({ length: a.count }, (_, k) => Array.from(new Float32Array(bin.buffer.slice(at + k * (v.byteStride ?? 12), at + k * (v.byteStride ?? 12) + 12)))));
  }
  return out;
}
const wide = (points, e) => (points.length ? Math.max(...points.map((p) => p[e])) - Math.min(...points.map((p) => p[e])) : 0), cm = (v) => (100 * v).toFixed(0);
for (const job of process.argv.slice(2)) {
  const [project, body, model, asked = ''] = job.split(':'), file = `${projectRoot(project)}/bodies/${body}.json`, data = JSON.parse(readFileSync(file, 'utf8')), settings = colliderIn(data), skin = vertices(`public/models/${model}.glb`);
  const unit = Math.max(...skin.map((p) => p[1])) > 10 ? 100 : 1, tall = Math.max(...skin.map((p) => p[1])) / unit;
  // the model's outline at a level, and the Body's about its middle
  const drawn = (name) => skin.map((p) => p.map((v) => v / unit)).filter((p) => Math.abs(p[1] - LEVELS[name] * tall) < SPAN && Math.abs(p[0]) < 0.16 * tall).map(([x, , z]) => [x, z]);
  const edge = (scene, name) => {
    const f = distanceOf(compile(scene)), ring = drawn(name), z0 = ring.reduce((t, p) => t + p[1], 0) / (ring.length || 1), y = LEVELS[name] * tall;
    return Array.from({ length: RAYS }, (_, k) => { const a = (2 * Math.PI * k) / RAYS; let r = 0.3; for (let i = 0; i < 200 && r > 0; i++) { const d = f(r * Math.cos(a), y, z0 + r * Math.sin(a)); if (d < 5e-4) break; r -= 0.9 * d; } return [r * Math.cos(a), r * Math.sin(a)]; });
  };
  const goals = Object.entries(Object.fromEntries(asked.split(',').filter(Boolean).map((g) => g.split('='))));
  if (goals.length) {
    let controls = { ...settings.aya.controls }, now = settings;
    // (each girth by its own control, halved in on, twice round as one moves its neighbours a little)
    for (let round = 0; round < 2; round++) for (const [name, goal] of goals) {
      let [lo, hi] = [-2, 4];
      for (let i = 0; i < 9; i++) { const v = (lo + hi) / 2; now = tuned(settings, { ...controls, [name]: v }); if (100 * tape(edge(now.scene, name)) < +goal) lo = v; else hi = v; }
      controls = { ...controls, [name]: Math.round(50 * (lo + hi)) / 100 };
    }
    now = tuned(settings, controls); for (const k of Object.keys(settings)) delete settings[k]; Object.assign(settings, now); writeFileSync(file, JSON.stringify(data, null, 2));
  }
  console.log(`${body} ${cm(tall)} cm tall | ${Object.keys(LEVELS).map((name) => { const e = edge(settings.scene, name), m = drawn(name); return `${name} ${cm(tape(e))} (${cm(wide(e, 0))}x${cm(wide(e, 1))}) model ${m.length ? `${cm(tape(m))} (${cm(wide(m, 0))}x${cm(wide(m, 1))})` : '-'}`; }).join(' | ')} | ${JSON.stringify(settings.aya.controls)}`);
}
