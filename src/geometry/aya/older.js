// SPDX-License-Identifier: CC0-1.0
// Bodies made before their shapes were as they are now, brought to them: what an artist made keeps its looks and its numbers.
import { compile, distanceOf } from '@propolisa/sdf';
import { refined } from '../collider-refine.js';
import { footOf } from './anatomy.js';
import { grownBy, shift } from './controls.js';
import { regionOf } from './index.js';
import { SHOE, SOLE } from './proportions.js';
import { bared, necked } from './neck.js';
import { legsApart, regionsOf, round, settled, shapesOf, thighsApart } from './settle.js';
import { add, clamp, cross, dot, norm, scale, sub } from './vec.js';

const OLD_FOOT = /^(Left|Right) (Foot Inner|Foot Outer|Heel|Instep)$/;
// (where on a foot its ball bends, of its length, and the toes' bone by an ankle's name; else they stay on the ankle's)
const BALL = 0.73, TOES = [[/^(mixamorig\d*:?(?:Left|Right))Foot$/, '$1ToeBase'], [/^foot_([lr])$/, 'ball_$1']], toesOf = (ankle) => { const [is, to] = TOES.find(([is]) => is.test(ankle)) ?? [/$/, '']; return ankle.replace(is, to); };
// points all over a union of round cones, each with its normal
function skinOf(node, each = 1.2e-4) {
  const f = distanceOf(compile(node)), h = 1e-4, out = [];
  for (const { args: { a, b, r1, r2 } } of shapesOf(node)) {
    const way = norm(sub(b, a)), l = Math.hypot(...sub(b, a)), x = norm(cross(way, Math.abs(way[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), z = cross(x, way), all = l + r1 + r2, count = Math.ceil((Math.PI * (r1 + r2) * all) / each);
    for (let i = 0; i < count; i++) {
      const s = ((i + 0.5) / count) * all - r1, k = clamp(s / l, 0, 1), past = s < 0 ? s / r1 : s > l ? (s - l) / r2 : 0, ring = (r1 + (r2 - r1) * k) * Math.sqrt(Math.max(0, 1 - past * past)), turn = i * 2.39996323; let p = add(add(a, scale(way, s)), add(scale(x, ring * Math.cos(turn)), scale(z, ring * Math.sin(turn))));
      if (f(...p) < -0.35 * ring) continue; let n; for (let step = 0; step < 3; step++) { n = norm([0, 1, 2].map((e) => { const [q, o] = [[...p], [...p]]; q[e] += h; o[e] -= h; return f(...q) - f(...o); })); p = sub(p, scale(n, f(...p))); } out.push([...p, ...n]);
    }
  } return out;
}
/** settings whose feet are the four round cones they once were, with the feet of now in their place: as long, wide and high */
export function footed(settings) {
  const { scene, bones, aya } = settings; if (!aya?.frame || !shapesOf(scene).some((n) => OLD_FOOT.test(n.name ?? '') && /Foot Inner$/.test(n.name))) return settings;
  const idsOf = (n) => [n.id, ...(n.children ?? []).flatMap(idsOf)]; let last = Math.max(...idsOf(scene)); const out = structuredClone(settings), { right, joints } = aya.frame, up = aya.head?.frame?.up ?? aya.frame.up, tall = scene.args.k / 0.012;
  for (const side of ['Left', 'Right']) {
    const group = regionsOf(out.scene).find((g) => g.name === `${side} Foot`), old = group ? shapesOf(group) : [], sole = old.find((n) => /Foot Inner$/.test(n.name)), outer = old.find((n) => /Foot Outer$/.test(n.name)), ankle = joints[`${side}Ankle`]; if (!sole || !outer || !ankle) continue;
    const level = (v) => sub(v, scale(up, dot(v, up))), flat = norm(level(add(sub(sole.args.b, sole.args.a), sub(outer.args.b, outer.args.a)))), skin = skinOf(group), along = skin.map((p) => dot(sub(p, ankle), flat)), [back, front] = [Math.min(...along), Math.max(...along)], low = Math.min(...skin.map((p) => dot(sub(p, ankle), up)));
    const grown = grownBy('feet', aya.controls?.feet ?? 0), shod = front - back > SHOE * tall * grown && !!(out.aya.sole = round(SOLE * tall)), at = { Ankle: ankle, Toe: add(ankle, add(scale(flat, back + BALL * (front - back)), scale(up, 0.7 * low))) }, m = { tall: tall * grown, shod, up, right, face: { up }, bone: (role) => role.replace(side, ''), place: (b) => at[b], children: () => [], around: () => skin, skin: () => [], fit: (v, own) => (Number.isFinite(v) ? clamp(v, 0.3 * own, 3 * own) : own) };
    const made = footOf(m, side), give = new Map(made.shapes.map((s) => [s.name, s.give])), named = { Ankle: bones[sole.id], Toe: toesOf(bones[sole.id]) }, ids = old.map((n) => n.id), fit = refined({ scene: { ...group, ...regionOf(made, tall, [...ids, ++last]), id: group.id }, bones: {} }, shod ? [] : skin, { cover: 0, far: 0.007 * tall, keep: 0.4, most: 300, rounds: 6, give: (n) => give.get(n.name) });
    Object.assign(group, { args: fit.scene.args, children: fit.scene.children }); for (const id of ids) { delete out.bones[id]; delete out.aya.drawn?.[id]; } made.shapes.forEach((s, i) => { out.bones[ids[i]] = named[s.bone]; });
  }
  // (the insteps drawn in where they stand bare, as every fit's shapes are, and told as a turned body tells it)
  const by = new Map(shapesOf(settled(structuredClone(out)).scene).map((n) => [n.id, n.args])), turned = Object.values(aya.controls ?? {}).some(Boolean);
  for (const n of shapesOf(out.scene)) if (/Instep$/.test(n.name)) { const to = by.get(n.id); if (turned) (out.aya.drawn ??= {})[n.id] = shift(to, n.args, -1); n.args = to; }
  return out;
}
/** settings whose legs were blended with each other as with the pelvis, with them apart, and a thigh that reached past the middle on its own side of it */
export function legged(settings) {
  const { scene } = settings, children = legsApart(scene.children ?? [], scene.args?.k); if (!settings.aya || children === scene.children) return settings;
  const idsOf = (n) => [n.id, ...(n.children ?? []).flatMap(idsOf)]; let last = Math.max(...idsOf(scene)); const numbered = (n) => (n.id === undefined ? { ...n, id: ++last, children: n.children.map(numbered) } : n);
  const apart = structuredClone({ ...scene, children: children.map(numbered) }); if (settings.aya.frame) thighsApart(apart, settings.aya.frame, scene.args.k / 0.012); return { ...settings, scene: apart };
}
// (a neck's muscles are there where they were asked for, with Shape the Model Too: else a body is as its model is)
const asks = (v) => !!v && typeof v === 'object' && ((v.kind === 'build' && !!v.settings?.neck) || Object.entries(v).some(([k, x]) => k !== 'cage' && k !== 'inside' && k !== 'scene' && asks(x)));
/** a stored Body with every Aya in it as they are now (core/doc.js migrate) */
export function newer(stored) {
  const neck = asks(stored) ? necked : bared;
  const visit = (v) => { if (Array.isArray(v)) { const all = v.map(visit); return all.some((x, i) => x !== v[i]) ? all : v; } if (!v || typeof v !== 'object') return v; if (v.scene && v.bones && v.aya) return neck(legged(footed(v))); const all = Object.entries(v).map(([k, x]) => [k, k === 'cage' || k === 'inside' ? x : visit(x)]); return all.some(([k, x]) => x !== v[k]) ? Object.fromEntries(all) : v; };
  return { values: visit(stored) };
}
