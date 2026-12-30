// SPDX-License-Identifier: CC0-1.0
// A neck's muscles and how it goes over into the shoulders, laid by the shapes a body has there already, the same for a new fit and for a body made before: the trapezius from high on the neck out to the shoulder's point and down
// its sheet to the shoulder blade, the sternocleidomastoid by its two heads from behind the ear to the breastbone and the collarbone, the splenius behind, the scalenes at the side, and the larynx. Sizes are shares of the body's height.
import { add, dot, norm, scale, sub } from './vec.js';
import { cone } from './head.js';
import { round, shapesOf } from './settle.js';

const SIDES = ['Left', 'Right'], LEVELS = { low: 0, medium: 1, full: 2 };
// (the bar over the shoulders was all its trapezius was, as thick at the neck as at the shoulder, whose end it covers: with a slope over it, it is so much thinner there)
const BAR = 0.72;
// (and as strong as its shoulders are: a deltoid this thick, of its height, has a neck's muscles at their whole size)
const STRONG = 0.04, MILD = 0.45;
const mix = (a, b, u) => a.map((v, e) => v + u * (b[e] - v));
/** the region they make in a scene */
export const MUSCLES = 'Neck Muscles';
// (where a neck is laid on its Body: from under its root on, m of the length it has, how far out from its axis its skin may lie and how far it may go)
const LAID = { under: [-0.35, -0.1], wide: 0.13, most: 0.05, rounds: 24 }, ease = (x) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };
/** how a place of a model's own neck goes onto a Body's surface, `f` its distance: out from the neck's axis, slanting up toward its root where it goes over into the shoulders, so skin side by side stays so. onto(p) gives { at, share }, or null off the neck */
export function ontoNeck({ scene, aya }, f) {
  const neck = shapesOf(scene).find((n) => n.name === 'Neck'); if (!neck) return () => null; const { a, b } = neck.args, long = Math.hypot(...sub(b, a)), rise = norm(sub(b, a)), ahead = norm(sub(aya.frame.forward, scale(rise, dot(aya.frame.forward, rise))));
  return (p) => {
    const d = sub(p, a), u = dot(d, rise) / long, h = sub(d, scale(rise, u * long)), wide = Math.hypot(...h); if (u < LAID.under[0] || u > 1.2 || wide > LAID.wide || wide < 1e-4) return null;
    const out = scale(h, 1 / wide), up = 0.9 * (1 - ease(u / 0.7)) * (1 - Math.max(0, dot(out, ahead))), way = norm(add(out, scale(rise, up))); let gone = 0;
    for (let k = 0; k < LAID.rounds; k++) { const off = f(...add(p, scale(way, gone))); if (Math.abs(off) < 2e-5) break; gone = Math.max(-LAID.most, Math.min(LAID.most, gone - off)); }
    return { at: add(p, scale(way, gone)), share: ease((u - LAID.under[0]) / (LAID.under[1] - LAID.under[0])) * ease((LAID.wide - wide) / 0.03) };
  };
}
/** whether a scene has them */
export const hasNeck = (scene) => scene.children.some((n) => n.name === MUSCLES);
/** a body's settings without them, as it is fitted to its model, whose own neck has none */
export function bared(settings) {
  const { scene } = settings; if (!settings.aya || !hasNeck(scene)) return settings;
  const whole = (n) => (/^(Left|Right) Trapezius$/.test(n.name ?? '') ? { ...n, args: { ...n.args, r1: round(n.args.r1 / BAR) } } : n.children ? { ...n, children: n.children.map(whole) } : n);
  return { ...settings, scene: { ...scene, children: scene.children.filter((n) => n.name !== MUSCLES).map(whole) } };
}
/** a body fitted anew, with them where its stack (`edits`) asks for them */
export const neckedAs = (edits, settings) => (edits.some((e) => e.kind === 'build' && e.settings?.neck) ? necked(settings) : settings);
/** a body's settings with these in its scene; as they are where they are there already, or it has no neck or shoulders of Aya's */
export function necked(settings) {
  const { scene, bones, aya } = settings, frame = aya?.frame, all = shapesOf(scene), by = (name) => all.find((n) => n.name === name), neck = by('Neck'); if (!frame || !neck || scene.children.some((n) => n.name === MUSCLES) || SIDES.some((s) => !by(`${s} Trapezius`) || !by(`${s} Deltoid`))) return settings;
  const tall = scene.args.k / 0.012, level = LEVELS[aya.detail] ?? 2, { a, b, r1, r2 } = neck.args, rise = norm(sub(b, a)), ahead = norm(sub(frame.forward, scale(rise, dot(frame.forward, rise)))), idsOf = (n) => [n.id, ...(n.children ?? []).flatMap(idsOf)]; let last = Math.max(...idsOf(scene));
  const own = { ...bones }, group = (name, k, children) => ({ id: ++last, op: 'opSmoothUnion', name, args: { k: round(k * tall) }, material: {}, modifiers: [], children }), on = (bone) => (name, p, q, rp, rq) => { const id = ++last; own[id] = bone; return { ...cone({ name, a: p.map(round), b: q.map(round), r1: round(rp * tall), r2: round(rq * tall) }), id, material: neck.material }; };
  const muscles = SIDES.flatMap((side) => {
    const bar = by(`${side} Trapezius`), { args: d } = by(`${side} Deltoid`), strong = Math.max(MILD, Math.min(1.25, (d.r1 / tall / STRONG) ** 3)), collar = by(`${side} Collarbone`)?.args, blade = by(`${side} Blade Ridge`)?.args, out = scale(frame.right, Math.sign(dot(sub(d.a, a), frame.right)) || 1);
    // (a place by the neck: 0 at its root to 1 under the skull, and out and ahead in how thick it is there)
    const at = (u, o, f) => add(mix(a, b, u), scale(add(scale(out, o), scale(ahead, f)), r1 + u * (r2 - r1))), shoulder = on(bones[bar.id]), nape = on(bones[neck.id]);
    const point = add(d.a, add(scale(out, -0.0116 * tall), add(scale(frame.up, 0.38 * d.r1), scale(frame.forward, -0.0023 * tall)))), high = at(0.16 + 0.18 * strong ** 2, 0.52, -0.5), middle = add(mix(high, point, 0.48), scale(frame.up, -(0.014 - 0.0105 * strong) * tall)), thick = (r) => r * (0.35 + 0.65 * strong);
    const groups = [group(`${side} Trapezius Slope`, 0.03, [shoulder(`${side} Trapezius Upper`, high, middle, thick(0.0095), thick(0.0125)), shoulder(`${side} Trapezius Lower`, middle, point, thick(0.0125), thick(0.0125)), ...(blade ? [shoulder(`${side} Trapezius Sheet`, at(0.2, 0.35, -0.72), mix(blade.a, blade.b, 0.45), thick(0.0125), thick(0.0135))] : [])])];
    if (level > 0) { const breast = collar ? add(mix(a, collar.a, 0.62), add(scale(ahead, 0.0047 * tall), scale(frame.up, dot(sub(collar.a, a), frame.up) * 0.38 - 0.0023 * tall))) : at(-0.1, 0.25, 1); groups.push(group(`${side} Sternomastoid And Cleidomastoid`, 0.006, [nape(`${side} Sternomastoid`, at(1.02, 1.05 - thick(0.0072) * tall / r2, -0.18), breast, thick(0.0072), thick(0.0046)), nape(`${side} Cleidomastoid`, at(0.75, 1.03 - thick(0.0055) * tall / r2, 0), collar ? add(mix(collar.a, collar.b, 0.36), scale(frame.up, 0.0023 * tall)) : at(-0.05, 0.8, 0.5), thick(0.0055), thick(0.005))])); }
    if (level > 1) groups.push(group(`${side} Splenius And Scalene`, 0.012, [nape(`${side} Splenius`, at(0.98, 0.36, -0.82), at(0.12, 0.4, -0.72), thick(0.0125), thick(0.0135)), nape(`${side} Scalene`, at(0.6, 0.62, -0.1), at(-0.12, 1, -0.02), thick(0.009), thick(0.011))]));
    return groups;
  });
  const front = (u, f) => add(mix(a, b, u), scale(ahead, f * (r1 + u * (r2 - r1)))); if (level > 1) muscles.push(on(bones[neck.id])('Larynx', front(0.52, 0.9), front(0.36, 0.92), 0.0048, 0.005));
  const thinned = (n) => (/^(Left|Right) Trapezius$/.test(n.name ?? '') ? { ...n, args: { ...n.args, r1: round(BAR * n.args.r1) } } : n.children ? { ...n, children: n.children.map(thinned) } : n), children = scene.children.map(thinned);
  return { ...settings, bones: own, scene: { ...scene, children: [...children, group(MUSCLES, 0.012, muscles)] } };
}
