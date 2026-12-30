// A body's shapes as its hair meets them: those it can come to, and how far off them a place is as they rest.
import { authoredPart, bodyCollider, placedProgram, shapesOf } from '../collider.js';
import { SDF_HOST } from '../cloth/sdf-host.js';

const CUT = /Subtract/, SMALL = 0.006, REST = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** the shapes of a body its hair can come to, `far` m about `middle`: its hollows and what is smaller than a lock left out */
export function nearHead(scene, middle, far) {
  const near = new Set(shapesOf(scene).shapes.filter(({ sphere }) => sphere[3] > SMALL && Math.hypot(...middle.map((v, e) => v - sphere[e])) < sphere[3] + far).map((s) => s.id));
  const visit = (n) => { if (!n.children) return near.has(n.id) ? n : null; if (CUT.test(n.op)) return visit(n.children[0]); const children = n.children.map(visit).filter(Boolean); return children.length ? { ...n, children } : null; };
  return visit(scene);
}
/** those shapes and a bun, a ball of `r` m about `at`, that goes with the shape it sits on */
export function withBun(scene, at, r) {
  if (!scene || !at) return scene; const off = ({ sphere: s }) => Math.hypot(...at.map((v, e) => v - s[e])) - s[3], { id } = shapesOf(scene).shapes.reduce((a, b) => (off(b) < off(a) ? b : a));
  return { op: 'opUnion', name: 'Head and Bun', args: {}, modifiers: [], children: [scene, { op: 'sdSphere', name: 'Bun', id, args: { r }, modifiers: [{ op: 'opTranslate', args: { t: at } }] }] };
}
// (cloth further off a shape than LOOSE hangs free of it; a shape is told by no fewer than FEW places of cloth; fitted in so many ROUNDS, as shapes beside each other grow together, SOFTLY each time and none by more than MOST times what the cloth over it stood off, until UNDER of that cloth lies within them: hair lies on top)
const LOOSE = 0.05, FEW = 8, ROUNDS = 8, MOST = 1.2, UNDER = 0.85, SOFTLY = 0.6;
// (where cloth still stands more than PROUD off them, as a collar does off a neck, balls of BALL m in it hold hair out: one for each CELL of cloth, no more than BALLS, the fullest first)
const PROUD = 0.005, BALL = 0.02, CELL = 0.045, BALLS = 14;
/** those shapes as thick as what is worn over them, by the `places` of the clothes at rest (three numbers each): hair lies on the cloth, not on the body in it */
export function overClothes(scene, places) {
  const cones = [], find = (n) => { if (n.op === 'sdRoundCone') { const { a, b, r1, r2 } = n.args, d = b.map((v, e) => v - a[e]); cones.push({ id: n.id, a, d, l: d.reduce((s, v) => s + v * v, 0) || 1, least: [r1, r2], most: [r1, r2], r: [r1, r2] }); } n.children?.forEach(find); }; find(scene); if (!cones.length || !places.length) return scene;
  for (let k = 0; k < ROUNDS; k++) {
    for (const c of cones) c.ends = [[], []];
    for (let i = 0; i < places.length; i += 3) {
      let least = LOOSE, on = null, at = 0; for (const c of cones) { const x = places[i] - c.a[0], y = places[i + 1] - c.a[1], z = places[i + 2] - c.a[2], t = Math.max(0, Math.min(1, (x * c.d[0] + y * c.d[1] + z * c.d[2]) / c.l)), off = Math.hypot(x - t * c.d[0], y - t * c.d[1], z - t * c.d[2]) - c.r[0] - (c.r[1] - c.r[0]) * t; if (off < least) { least = off; on = c; at = t; } }
      if (on) { on.ends[at < 0.5 ? 0 : 1].push(least); }
    }
    for (const c of cones) c.ends.forEach((offs, e) => { if (offs.length < FEW) return; const out = offs.sort((p, q) => p - q)[Math.floor(UNDER * (offs.length - 1))]; if (!k) c.most[e] = c.least[e] + Math.max(0, out) * MOST; c.r[e] = Math.max(c.least[e], Math.min(c.most[e], c.r[e] + SOFTLY * out)); });
  }
  const cells = new Map(); for (let i = 0; i < places.length; i += 3) {
    let least = LOOSE, on = null, way = null; for (const c of cones) { const p = c.a.map((v, e) => places[i + e] - v), t = Math.max(0, Math.min(1, p.reduce((q, v, e) => q + v * c.d[e], 0) / c.l)), out = p.map((v, e) => v - t * c.d[e]), wide = Math.hypot(...out), off = wide - c.r[0] - (c.r[1] - c.r[0]) * t; if (off < least) { least = off; on = c; way = out.map((v) => v / (wide || 1)); } }
    if (!on || least < PROUD) continue; const key = [0, 1, 2].map((e) => Math.floor(places[i + e] / CELL)).join(), cell = cells.get(key) ?? cells.set(key, { n: 0, id: on.id, at: [0, 0, 0] }).get(key); cell.n++; for (let e = 0; e < 3; e++) cell.at[e] += places[i + e] - BALL * way[e];
  }
  const balls = [...cells.values()].filter((c) => c.n >= FEW).sort((p, q) => q.n - p.n).slice(0, BALLS).map(({ n, id, at }) => ({ op: 'sdSphere', name: 'Clothes', id, args: { r: BALL }, modifiers: [{ op: 'opTranslate', args: { t: at.map((v) => v / n) } }] }));
  const now = new Map(cones.map((c) => [c.id, c.r])), grown = (n) => ({ ...n, ...(n.op === 'sdRoundCone' && { args: { ...n.args, r1: now.get(n.id)[0], r2: now.get(n.id)[1] } }), ...(n.children && { children: n.children.map(grown) }) });
  return balls.length ? { op: 'opUnion', name: 'Over Clothes', args: {}, modifiers: [], children: [grown(scene), ...balls] } : grown(scene);
}
/** near(place) of shapes as they rest: [how far off, m, the way out] */
export function nearOf(scene) {
  const all = bodyCollider([authoredPart({ scene, bones: {} }, () => 0)]), told = SDF_HOST.cpu(placedProgram(all, Float64Array.from(Array.from(all.joints, () => REST).flat()), [0, 0, 0]));
  return (p) => { const at = [0, 1, 2, 3].map((lane) => told.near(...p, ...p, 1, lane)); return [at[0], at.slice(1)]; };
}
