// SPDX-License-Identifier: CC0-1.0
// An artist's hand on Aya: named controls, 0 as fitted, -1 to 1 what people are, and on to LIMITS for a cartoon, over any
// level of detail and any character alike. Each says what a whole turn does to the shapes it is about: `size` grows them
// where they are, `out` moves them the way they face (their near end `root` as far), `apart` spreads them from the middle, `up` lifts them (shares of
// their radius; apart, of their place), and `whole` grows a part about the joint it hangs from, places and all
// (`only` one end of it: a neck's under a head, a forearm's away from its wrist). A face is turned by its traits (head.js), so it stays one.
// They are undone and done again as they change, so what an artist moved by hand stays moved.
import { DRAWN } from './drawn.js';
import { cone, headAt, headNodes, laid, sizeOf } from './head.js';
import { bodyOf, regionsOf, SEEN, settled, shapesOf } from './settle.js';
import { add, clamp, dot, scale, sub } from './vec.js';

export const LIMITS = [-2, 4];
const act = (group, label, describe, ...does) => ({ group, label, describe, does }), face = (label, describe, traits) => ({ group: 'Face', label, describe, does: [], traits }), HAND = /Palm|Thumb|Finger|Index|Middle|Ring|Pinky/, FOOT = /Foot|Instep|Heel/;
const WHOLE = {
  muscle: act('Build', 'Muscle', 'How strongly its muscles stand out', [/Deltoid|Biceps|Triceps|Upper Arm|Calf|Quadriceps|Hamstrings/, { size: 0.16 }], [/Forearm/, { size: 0.16, only: 'a' }], [/Trapezius/, { size: 0.12, up: 0.15 }], [/mastoid|Splenius|Scalene/, { size: 0.2, out: 0.1 }], [/Pectoral/, { out: 0.18 }], [/Latissimus/, { apart: 0.06 }], [/Blade|Back/, { out: 0.12 }]),
  definition: act('Build', 'Definition', 'How sharply the muscles of its arms and legs part from each other', [/^(Left|Right) (Arm|Leg)$/, { blend: -0.5 }]),
  weight: { traits: { cheeks: 0.8, jaw: 0.3 }, ...act('Build', 'Weight', 'How much it carries all over', [/Pelvis|Abdomen|Ribs|Belly/, { size: 0.16, apart: 0.12 }], [/Chest|Thigh|Quadriceps|Hamstrings|Upper Arm|Biceps|Triceps|Neck/, { size: 0.12 }], [/Shin|Calf|Radius|Ulna|Forearm/, { size: 0.08 }]) },
  limbs: act('Build', 'Limbs', 'How thick its arms and legs are', [/Deltoid|Biceps|Triceps|Upper Arm|Forearm|Radius|Ulna|Thigh|Quadriceps|Hamstrings|Shin|Calf|Kneecap/, { size: 0.22 }]),
  shoulders: act('Torso', 'Shoulders', 'How broad its shoulders are', [/Trapezius/, { apart: 0.1 }], [/Chest/, { apart: 0.16 }], [/Deltoid/, { size: 0.1, up: 0.08 }]),
  chest: act('Torso', 'Chest', 'How deep and broad its ribcage is', [/Chest|Ribs|Sternum/, { size: 0.12, apart: 0.1 }], [/Pectoral/, { out: 0.16 }]),
  bust: act('Torso', 'Bust', 'How full its bust is', [/Breast/, { size: 0.08, out: 0.3, root: 0.3 }]),
  waist: act('Torso', 'Waist', 'How wide its waist is', [/Abdomen|Belly/, { size: 0.14, apart: 0.2 }]),
  belly: act('Torso', 'Belly', 'How far its belly stands out', [/Belly/, { out: 0.5, size: 0.1 }], [/Abdomen/, { out: 0.2 }]),
  hips: act('Torso', 'Hips', 'How wide its hips are', [/Pelvis/, { size: 0.1, apart: 0.2 }], [/Glute/, { apart: 0.12 }]),
  glutes: act('Torso', 'Glutes', 'How full its seat is', [/Glute/, { size: 0.12, out: 0.3 }]),
  back: act('Torso', 'Back', 'How sharply its shoulder blades and spine show', [/Blade|Upper Back|Lower Back/, { out: 0.35 }]),
  arms: act('Limbs', 'Arms', 'How thick its arms are', [/Biceps|Triceps|Upper Arm|Forearm|Radius|Ulna/, { size: 0.22 }], [/Deltoid/, { size: 0.12 }], [/Trapezius/, { size: 0.08 }]),
  hands: act('Limbs', 'Hands', 'How big its hands are', [HAND, { whole: 0.28 }]),
  fingers: act('Limbs', 'Fingers', 'How thick its fingers are', [/Thumb|Finger|Index|Middle|Ring|Pinky/, { size: 0.3 }]),
  legs: act('Limbs', 'Legs', 'How thick its thighs are', [/Thigh|Quadriceps|Hamstrings/, { size: 0.2 }]),
  calves: act('Limbs', 'Calves', 'How full its calves are', [/Calf/, { size: 0.24, out: -0.12 }], [/Shin/, { size: 0.08 }]),
  feet: act('Limbs', 'Feet', 'How big its feet are', [FOOT, { whole: 0.25 }]),
  head: { size: 0.25, ...act('Head', 'Head', 'How big its head is', [/^Neck/, { whole: 0.25, only: 'b' }]) },
  neck: act('Head', 'Neck', 'How thick its neck is', [/^Neck/, { size: 0.28 }], [/mastoid|Splenius|Scalene/, { apart: 0.28 }], [/^Larynx/, { out: 0.9 }]),
  larynx: act('Head', "Adam's Apple", 'How far its larynx stands', [/^Larynx/, { size: 0.22, out: 0.45 }]),
  youth: face('Youth', 'From a grown head to a small child\'s', { youth: 0.5 }),
  strength: face('Bone Strength', 'From a slight build of face to a heavy one', { strong: 1 }),
  face: face('Face Width', 'How broad its face is', { face: 1.6 }),
  forehead: face('Forehead', 'How far its forehead stands', { forehead: 1.5 }),
  brow: face('Brow Ridge', 'How heavy the ridge over its eyes is', { brow: 1.6 }),
  eyes: face('Eye Size', 'How big its eyes are', { eyes: 2.5 }),
  apart: face('Eye Spacing', 'How far apart its eyes are', { apart: 1.5 }),
  eyeHeight: face('Eye Height', 'How high its eyes sit', { long: 1.5 }),
  deepSet: face('Eye Depth', 'How deep its eyes are set', { deepSet: 1.2 }),
  cheekbones: face('Cheekbones', 'How high and sharp its cheekbones are', { cheekbones: 1.3 }),
  cheeks: face('Cheek Fullness', 'How full its cheeks are', { cheeks: 1.4 }),
  nose: face('Nose Projection', 'How far its nose stands', { nose: 1.3 }),
  noseLength: face('Nose Length', 'How long its nose is', { noseLong: 1.3 }),
  noseWidth: face('Nose Width', 'How wide its nose is', { noseWide: 1.5 }),
  noseLift: face('Nose Tip Lift', 'How far its tip turns up', { noseLift: 1.2 }),
  mouth: face('Mouth Width', 'How wide its mouth is', { mouth: 1.5 }),
  mouthHeight: face('Mouth Height', 'How near its nose its mouth sits', { mouthLow: -1.2 }),
  lips: face('Lip Fullness', 'How full its lips are', { lips: 1.5 }),
  pout: face('Lip Projection', 'How far its lips stand', { pout: 1.2 }),
  jaw: face('Jaw Width', 'How broad and strong its jaw is', { jaw: 1.5 }),
  chin: face('Chin Projection', 'How far its chin stands', { chin: 1.3 }),
  ears: face('Ear Size', 'How big its ears are', { ears: 2 }),
  earsOut: face('Ear Stand', 'How far its ears stand off its head', { earsOut: 1.4 }),
  earsUp: face('Ear Height', 'How high its ears sit', { earsUp: 1.2 }),
  femaleA: face('Female A', 'Toward the drawn face Female A', { femaleA: 1 }),
  maleB: face('Male B', 'Toward the drawn face Male B', { maleB: 1 }),
};
// Muscle and Weight on one part alone: the same rules held to its shapes. On a limb muscle parts the muscles from each other and fat hides the lines between
const held = (does, part) => does.map(([about, by]) => [new RegExp(`^(?=.*(?:${part.source}))(?=.*(?:${about.source}))`), by]);
const part = (group, of, label, describe, about, limb, blend) => act(group, label, describe, ...held(WHOLE[of].does, about), ...(limb ? [[limb, { blend }]] : []));
const muscled = (name, where, about, limb) => part('Muscle by Area', 'muscle', `${name} Muscle`, `How strongly the muscles of its ${where} stand out`, about, limb, -0.25), fat = (name, where, about, limb) => part('Fat by Area', 'weight', `${name} Fat`, `How much fat its ${where} carr${/s$/.test(where) ? 'y' : 'ies'}`, about, limb, 0.25);
const ARM = /^(Left|Right) Arm$/, LEG = /^(Left|Right) Leg$/, UPPER = /Upper Arm|Biceps|Triceps|Forearm|Radius|Ulna/, THIGH = /Thigh|Quadriceps|Hamstrings/, CALF = /Calf|Shin/;
export const CONTROLS = {
  ...WHOLE,
  muscleNeck: muscled('Neck', 'neck', /mastoid|Splenius|Scalene/), muscleShoulders: muscled('Shoulder', 'shoulders', /Deltoid|Trapezius/), muscleArms: muscled('Arm', 'arms', UPPER, ARM), muscleChest: muscled('Chest', 'chest', /Pectoral/), muscleBack: muscled('Back', 'back', /Latissimus|Blade|Back/), muscleThighs: muscled('Thigh', 'thighs', THIGH, LEG), muscleCalves: muscled('Calf', 'calves', CALF),
  fatNeck: fat('Neck', 'neck', /Neck/), fatChest: fat('Chest', 'chest', /Chest|Ribs/), fatBelly: fat('Belly', 'belly', /Abdomen|Belly/), fatHips: fat('Hip', 'hips', /Pelvis/), fatArms: fat('Arm', 'arms', UPPER, ARM), fatThighs: fat('Thigh', 'thighs', THIGH, LEG), fatCalves: fat('Calf', 'calves', CALF),
};

const factor = (share, v) => (share * v >= 0 ? 1 + share * v : 1 / (1 - share * v));
/** a body with soles so thick under its feet, metres: they stand so much higher in its shoes, from the same ankles */
export function soledBy(settings, sole) {
  const out = structuredClone(settings), up = out.aya.head?.frame?.up ?? out.aya.frame.up, by = scale(up, sole - (out.aya.sole ?? 0)); out.aya.sole = sole;
  for (const g of regionsOf(out.scene)) if (/^(Left|Right) Foot$/.test(g.name)) for (const { args, modifiers } of shapesOf(g)) { if (!modifiers?.length) { args.b = add(args.b, by); continue; } const T = modifiers[0].args.transform; for (let e = 0; e < 3; e++) T[12 + e] -= dot(T.slice(4 * e, 4 * e + 3), by); }
  return out;
}
/** its number for an artist */
export const FEET = { sole: { label: 'Sole', describe: 'How thick the soles of its shoes are: its feet stand so much higher in them, and it stands so much lower without. 0 where it wears none', ends: ['Barefoot', 'Thick'], at: 0, low: 0, high: 0.08, step: 0.001, reads: (v) => `${Math.round(1000 * v)} mm` } };
/** how many times as big a control at `v` makes what it grows whole */
export const grownBy = (key, v) => factor(CONTROLS[key].does.find(([, by]) => by.whole)[1].whole, v);
// one control at `v` on a shape, or taken off it again
function turn({ name, args, modifiers }, { size = 0, out = 0, root = 1, apart = 0, up = 0, whole = 0, only = null }, v, { at, right, up: rise, forward, joints }, off) {
  const grown = factor(size, v), wide = factor(apart, v), big = factor(whole, v), side = /^Left/.test(name) ? 'Left' : 'Right', joint = /^Neck/.test(name) ? joints.Head : FOOT.test(name) ? joints[`${side}Ankle`] : joints[`${side}Wrist`];
  // (a placed box, a foot's, only grows about the joint it hangs from)
  if (modifiers?.length) { const s = off ? 1 / big : big, T = modifiers[0].args.transform; for (const [k, a] of Object.entries(args)) args[k] = Array.isArray(a) ? a.map((q) => q * s) : a * s; for (let e = 0; e < 3; e++) T[12 + e] = s * T[12 + e] + (s - 1) * dot([T[e], T[4 + e], T[8 + e]], joint); return; }
  const r = (args.r1 + args.r2) / 2 / (off ? grown * big : 1), way = /Latissimus|Glute|Blade|Back/.test(name) ? -1 : 1, move = (end) => add(scale(forward, out * way * v * r * (end === 'a' ? root : 1)), scale(rise, up * v * r));
  const spread = (p, s) => add(p, scale(right, dot(sub(p, at), right) * (s - 1))), about = (p, s) => (joint ? add(joint, scale(sub(p, joint), s)) : p);
  for (const end of only ? [only] : ['a', 'b']) args[end] = off ? spread(sub(about(args[end], 1 / big), move(end)), 1 / wide) : about(add(spread(args[end], wide), move(end)), big);
  for (const k of only ? [only === 'a' ? 'r1' : 'r2'] : ['r1', 'r2']) args[k] = off ? args[k] / (grown * big) : args[k] * grown * big;
}
// named sets of the controls, to start from
export const PRESETS = {
  'Female A': { femaleA: 1, bust: 0.6, waist: -0.4, hips: 0.4, shoulders: -0.5, neck: -0.4 },
  'Male B': { maleB: 1, shoulders: 0.7, chest: 0.4, hips: -0.5, muscle: 0.4, neck: 0.4 },
  Heroic: { shoulders: 1.4, chest: 1.1, muscle: 1.4, waist: -0.6, strength: 1, jaw: 0.6, neck: 0.8 },
  Heavy: { weight: 1.2, belly: 1.2, hips: 0.6, cheeks: 0.8, neck: 0.8 },
};
// how much of a face's own is left as it is turned to a drawn face (`other`), which takes its place; growing old or young it keeps it
const SHARED = new Set(['youth', 'strong', 'femaleA', 'maleB']), drawnTo = (t) => Math.abs(t.femaleA ?? 0) + Math.abs(t.maleB ?? 0);
const kept = (from, to) => { const other = clamp(drawnTo(to) - drawnTo(from), 0, 1); return { other, left: 1 - other }; };
/** how much of a fitted face is still its own under its controls, 0 to 1 */
export const ownShare = ({ head: { traits }, controls }) => { const to = { ...traits }; for (const [key, v] of Object.entries(controls)) for (const [n, by] of Object.entries(CONTROLS[key]?.traits ?? {})) to[n] = (to[n] ?? 0) + by * v; return kept(traits, to).left; };
// (a drawn face brings its head's own proportions)
const shaped = (place, to, other) => { const all = drawnTo(to) || 1, of = (k) => ['femaleA', 'maleB'].reduce((s, n) => s + (Math.abs(to[n] ?? 0) / all) * DRAWN[n][k], 0); return other ? { wide: place.wide + (of('wide') - place.wide) * other, deep: place.deep + (of('deep') - place.deep) * other } : {}; };
/** which drawn face a head is turned to most under its controls, and how far: { name, share } or null */
export const drawnFace = ({ head: { traits }, controls }) => { const by = (n) => Math.min(1, Math.abs((controls[n] ?? 0) + (traits[n] ?? 0))), name = by('femaleA') >= by('maleB') ? 'femaleA' : 'maleB'; return by(name) > 0 ? { name, share: by(name) } : null; };
/** a head as controls turn it: its traits moved, and it grown whole about its joint; its shapes laid anew */
export function turnedHead(head, { head: { place, traits, frame } }, controls) {
  const to = { ...traits }; let big = 1; for (const [key, v] of Object.entries(controls)) if (v && CONTROLS[key]) { for (const [n, by] of Object.entries(CONTROLS[key].traits ?? {})) to[n] = (to[n] ?? 0) + by * v; if (CONTROLS[key].size) big *= factor(CONTROLS[key].size, v); }
  const { other, left } = kept(traits, to), { own, soft } = traits;
  for (const [n, v] of Object.entries(traits)) if (typeof v === 'number' && !SHARED.has(n)) to[n] += v * ((1 - other) - 1);
  if (own) to.own = own.map((row) => row.map((v) => (Array.isArray(v) ? v.map((x) => x * left) : v * left))); if (soft) to.soft = soft.map((v) => 1 + (v - 1) * left);
  const at = { ...place, chin: big * place.chin, tall: big * place.tall, ear: big * place.ear, ...shaped(place, to, other) }, was = new Map(head?.shapes?.map((s) => [s.name, s]));
  return { ...head, soft: to.soft, size: sizeOf(at), shapes: laid(frame, at, to).map((s) => ({ ...was.get(s.name), ...s })) };
}
// a head under controls as the scene has it, its shapes and the blends that join them, by kind and name; and what one pose of
// it is over another, added to a node as it stands, so what an artist moved by hand stays moved
const everyOf = (n) => [n, ...(n.children ?? []).flatMap(everyOf)], called = (n) => `${n.op} ${n.name ?? ''}`;
const headUnder = (aya, controls) => { const { size, shapes, soft } = turnedHead(null, aya, controls); return new Map(everyOf(headNodes(headAt(shapes, aya.detail), size, cone, { ahead: aya.head.frame.forward, up: aya.head.frame.up, right: aya.head.frame.right }, [], soft)).map((n) => [called(n), n])); };
// ---- a face as an expression has it
const mouths = new WeakMap(), rests = new WeakMap(), asIs = (settings) => rests.get(settings) ?? rests.set(settings, headUnder(settings.aya, settings.aya.controls)).get(settings);
/** settings with lids and a mouth that can open and shut: one made before they could has them, its teeth and tongue made now, no shape an artist moves */
export function mouthed(settings) {
  if (!settings.aya?.head || settings.aya.detail !== 'full') return settings; if (mouths.has(settings)) return mouths.get(settings);
  const now = asIs(settings), { scene, bones } = settings, every = everyOf(scene), bone = bones[every.find((n) => /^Cavity$|^Chin$/.test(n.name ?? ''))?.id], own = { ...bones }; let next = Math.max(...every.map((n) => n.id ?? 0));
  const made = (n) => { const id = ++next; if (!n.children) own[id] = bone; return { ...n, id, material: n.children ? n.material : { r: 1, g: 1, b: 1, a: 1 }, ...(n.children && { children: n.children.map(made) }) }; }, fresh = new Map([...now.values()].filter((n) => /^((Left |Right )?(Eye|Mouth) Opening|Cavity|Mouth)$/.test(n.name)).map((n) => [n.name, made(n)]));
  const put = (n) => fresh.get(n.name) ?? (n.children ? { ...n, children: n.children.map(put) } : n), out = { ...settings, scene: { ...scene, children: scene.children.map((n) => (n.name === 'Head' ? put(n) : n)) }, bones: own }; mouths.set(settings, out); rests.set(out, now); mouths.set(out, out); return out;
}
/** the scene of a mouthed body's settings with its face moved by an expression's numbers (expression.js): other numbers in the same shapes */
export function expressedScene(settings, x) {
  const { scene, aya } = settings; if (!x || !aya?.head) return scene; const from = asIs(settings), to = headUnder({ ...aya, head: { ...aya.head, traits: { ...aya.head.traits, expression: x } } }, aya.controls);
  const go = (n) => { const a = to.get(called(n)), b = from.get(called(n)), children = n.children && { children: n.children.map(go) }; return !a || !b ? { ...n, ...children } : { ...n, args: plus(n.args, a.args, b.args), ...(n.edges && { edges: plus(n.edges, a.edges, b.edges) }), ...(n.modifiers && { modifiers: n.modifiers.map((m, i) => (a.modifiers?.[i] && b.modifiers?.[i] ? { ...m, args: plus(m.args, a.modifiers[i].args, b.modifiers[i].args) } : m)) }), ...children }; };
  return { ...scene, children: scene.children.map((n) => (n.name === 'Head' ? go(n) : n)) };
}
const plus = (x, is, was) => (Array.isArray(x) ? x.map((v, i) => plus(v, is[i], was[i])) : typeof x === 'number' ? x + is - was : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plus(v, is[k], was[k])])) : x);
function turnFace(scene, was, is, aya) {
  // (a plain body has no head of Aya's to turn)
  if (!aya.head) return;
  const [from, to] = [was, is].map((controls) => headUnder(aya, controls)), head = everyOf(scene).find((n) => n.name === 'Head');
  for (const n of head ? everyOf(head) : []) { const [a, b] = [to.get(called(n)), from.get(called(n))]; if (!a || !b) continue; n.args = plus(n.args, a.args, b.args); n.modifiers = n.modifiers?.map((m, i) => (a.modifiers?.[i] && b.modifiers?.[i] ? { ...m, args: plus(m.args, a.modifiers[i].args, b.modifiers[i].args) } : m)); }
}
// (Shoulders broadened the deltoids less at first: a body turned so keeps to it, `rule` 1, till Shoulders is turned again, or it could not be turned back to what was fitted)
const FIRST = { shoulders: [...CONTROLS.shoulders.does.slice(0, 2), [/Deltoid/, { size: 0.04 }]] }, RULE = 2, ruleOf = (aya) => aya.rule ?? (aya.controls?.shoulders ? 1 : RULE);
function apply(scene, controls, frame, off, rule = RULE) {
  const turns = Object.entries(CONTROLS).flatMap(([key, { does: now }]) => (controls[key] ? ((rule === 1 && FIRST[key]) || now).map(([about, does2]) => [about, does2, controls[key]]) : [])); if (off) turns.reverse();
  for (const region of regionsOf(scene)) for (const [about, { blend }, v] of turns) if (blend && about.test(region.name)) region.args.k *= off ? 1 / factor(blend, v) : factor(blend, v);
  for (const shape of [...bodyOf(scene), ...shapesOf(scene).filter((n) => n.name === 'Neck')]) for (const [about, does, v] of turns) if (about.test(shape.name)) turn(shape, does, v, frame, off);
}
// what drawing in a tuning's knobs moved, by shape: taken off (-1) before the controls are
export const shift = (args, by, sign) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, Array.isArray(v) ? add(v, scale(by[k], sign)) : v + sign * by[k]]));
const drawnIn = (before, scene) => Object.fromEntries(bodyOf(scene).map(({ id, args }) => [id, shift(args, before.get(id), -1)]).filter(([, by]) => Object.values(by).flat().some((v) => v !== 0)));
const bodily = (controls) => Object.entries(controls).filter(([k, v]) => v && CONTROLS[k]?.does.length).map((c) => c.join(' ')).sort().join();
/** settings with its controls at `controls`, what they were undone first, and no knobs raised by them */
export function tuned(settings, controls) {
  const { aya: { drawn = {}, ...aya }, ...out } = structuredClone(settings), { scene } = out;
  for (const shape of shapesOf(scene)) if (drawn[shape.id]) shape.args = shift(shape.args, drawn[shape.id], -1);
  const rule = ruleOf(aya), next = (controls.shoulders ?? 0) === (aya.controls.shoulders ?? 0) ? rule : RULE; aya.rule = next;
  apply(scene, aya.controls, aya.frame, true, rule); turnFace(scene, aya.controls, controls, aya); apply(scene, controls, aya.frame, false, next);
  // (a body under the controls it was has its knobs drawn in as they were: a face's turn moves none)
  if (bodily(controls) === bodily(aya.controls)) { for (const shape of bodyOf(scene)) if (drawn[shape.id]) shape.args = shift(shape.args, drawn[shape.id], 1); return { ...out, aya: { ...aya, controls: { ...controls }, ...(Object.keys(drawn).length && { drawn }) } }; }
  const before = new Map(bodyOf(scene).map(({ id, args }) => [id, structuredClone(args)])), turned = Object.values(controls).some(Boolean);
  return { ...(turned ? settled(out, SEEN) : out), aya: { ...aya, controls: { ...controls }, ...(turned && { drawn: drawnIn(before, scene) }) } };
}
