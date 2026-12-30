// SPDX-License-Identifier: CC0-1.0
// Aya's head. Every face starts from the average grown person (faces.js) and differs in the ways people do (people.js), or is a
// child as far as it is young: no small adult, its eyes lower and its nose and jaw slight under a skull nearly grown. A
// character's head is placed and those found as one, so that it lies on the skin and keeps the marks a face is known by, while
// each stays as near the middle as the skin lets it: always a face, and that character's. An artist turns it by traits, one
// feature each: 0 as it is, 1 a clear case.
import { DRAWN } from './drawn.js';
import { compile, distanceOf } from '@propolisa/sdf';
import { add, clamp, cross, dot, len, norm, quantile, scale, sub } from './vec.js';
import { FACES, SOFT } from './faces.js';
import { expressed } from './expression.js';
import { creaseIn, openingIn, shownBy } from './features.js';
import { distanceIn, listed, matching } from './match.js';
import { seenSurface } from './surface.js';
import { solve } from './solve.js';
export { solve };
import { WAYS } from './people.js';
import { HEAD } from './proportions.js';

// the traits besides Youth and Strength: the shapes each is about and what a whole one does: `x` `y` `z`, their places (x a
// share, y and z in heads), `r` their radii (a share), `grow` all of them about the middle of the first, as a share; `eyes`,
// how far up the head they sit
const MOUTH = /Barrel|Philtrum|Lip|Teeth|Mouth Opening|Cavity|Tongue/, MOVES = {
  long: { eyes: 0.018 },
  face: { does: [[/Wedge|Cheek|Jaw/, { x: 0.06, r: 0.025 }]] },
  cheeks: { does: [[/Cheek$/, { r: 0.12, x: 0.04, z: 0.012 }], [/Cheekbone/, { r: 0.04 }]] },
  cheekbones: { does: [[/Cheekbone/, { x: 0.04, z: 0.014 }]] },
  jaw: { does: [[/Jaw/, { x: 0.08, r: 0.06 }]] },
  chin: { does: [[/Chin/, { z: 0.02, r: 0.05 }], [/Jaw/, { z: 0.01 }]] },
  brow: { does: [[/Brow/, { z: 0.014 }]] },
  forehead: { does: [[/Cranium/, { z: 0.014 }], [/Brow/, { z: 0.005 }]] },
  nose: { does: [[/Nose|Nostril/, { z: 0.02 }]] },
  noseLong: { does: [[/Nose Tip|Nose Wing|Nostril/, { y: -0.018 }], [/Nose Bridge/, { y: -0.006 }]] },
  noseLift: { does: [[/Nose Tip|Nostril/, { y: 0.012 }]] },
  noseWide: { does: [[/Nostril|Nose Wing/, { x: 0.12, r: 0.06 }], [/Nose/, { r: 0.05 }]] },
  muzzle: { does: [[MOUTH, { z: 0.016 }]] },
  lips: { does: [[/Lip/, { r: 0.14, z: 0.003 }]] },
  mouthLow: { does: [[/Lip|Philtrum|Teeth|Mouth Opening|Cavity|Tongue/, { y: -0.014 }]] },
  pout: { does: [[/Lip|Philtrum|Mouth Opening/, { z: 0.009 }]] },
  mouth: { does: [[/Lip|Mouth Opening/, { x: 0.12 }]] },
  eyes: { does: [[/^Eye(lid| Opening)?$/, { grow: 0.09 }]] },
  deepSet: { does: [[/^Eye(lid| Opening)?$/, { z: -0.012 }]] },
  apart: { does: [[/Eye|Socket/, { x: 0.05 }], [/Brow/, { x: 0.03 }]] },
  ears: { does: [[/^Ear/, { grow: 0.1 }]] },
  earsOut: { does: [[/^Ear/, { x: 0.025 }]] },
  earsUp: { does: [[/^Ear/, { y: 0.014 }]] },
};
const PEOPLE = WAYS.map((_, i) => `way${i + 1}`), NAMES = ['youth', ...PEOPLE, 'lips', 'pout', 'mouth', 'eyes', 'apart', 'noseWide', 'ears', 'earsOut', 'earsUp'], EYES = 0.5, WIDEST = 2.2;
// (an ear goes whole with the head it is on: its rim's way is all of its shapes')
const DISC = /Ear Plate/, RIM = FACES.findIndex(([n]) => n === 'Ear Rim'), EARED = WAYS.map((way) => { const go = way[RIM][0].map((v, e) => (v + way[RIM][1][e]) / 2); return FACES.map((_, i) => way[i] ?? [[0, 0, 0], [0, 0, 0], 0, 0]).map((row, i) => (/^Ear/.test(FACES[i][0]) ? (DISC.test(FACES[i][0]) ? [[0, 0, 0], [0, 0, 0], 0, 0] : [go, go, 0, 0]) : row)); });
const between = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => between(v, b[i], t)) : a + (b - a) * t);

/** the face of some traits, in heads: [{ name, part, a, b, r1, r2 }], a side each where there are two (`side` 1 or -1); of
 * `drawn`, a shape each of FACES, rather than those */
export function faceOf({ earTurn = 0, youth: asked = 0, strong = 0, femaleA = 0, maleB = 0, own = null, soft = null, expression = null, ...traits } = {}, drawn = null) {
  const youth = clamp(asked, -1, 1);
  const on = Object.keys(MOVES).filter((n) => traits[n]), eyes = on.reduce((e, n) => e + (MOVES[n].eyes ?? 0) * traits[n], EYES), level = (y) => (y < EYES ? y * eyes / EYES : 1 - (1 - y) * (1 - eyes) / (1 - EYES));
  // (the average grown person, turned toward a drawn one, a man or a woman, and as people vary; then a child as far as it is young)
  const ways = PEOPLE.flatMap((n, i) => (traits[n] ? [[EARED[i], traits[n]]] : [])), plus = (a, b, v) => (Array.isArray(a) ? a.map((x, k) => plus(x, b[k], v)) : a + b * v), toward = (a, b, c, v) => (Array.isArray(a) ? a.map((x, k) => toward(x, b[k], c[k], v)) : a + (c - b) * v);
  const grown = (i) => { const { adult, femaleA: f, maleB: m, woman = adult, man = adult } = FACES[i][2]; let at = adult; if (femaleA) at = toward(at, adult, f, femaleA); if (maleB) at = toward(at, adult, m, maleB); if (strong) at = toward(at, woman, man, strong / 2); for (const [way, v] of ways) at = plus(at, way[i], v); return at; };
  // (older or younger as the average grown one would go, that by way of ten years old to one, so a face keeps what is its own)
  const younger = (i) => { const { adult, child, old = adult, ten = between(adult, child, 0.5) } = FACES[i][2], at = grown(i); return youth < 0 ? toward(at, adult, old, -youth) : youth > 0.5 ? toward(toward(at, adult, ten, 1), ten, child, 2 * youth - 1) : toward(at, adult, ten, 2 * youth); };
  const drawnAt = (i) => drawn?.[i] ?? younger(i), middle = (about) => { const [a, b] = drawnAt(/Ear/.test(about.source) ? FACES.findIndex(([n]) => n === 'Ear Rim') : FACES.findIndex(([n]) => n === 'Eye')); return a.map((v, e) => (v + b[e]) / 2); };
  // (how far an ear's rim leans out from straight back; its plate lies in it)
  const flare = FLARE + earTurn, made = new Map(), none = [[0, 0, 0], [0, 0, 0], 0, 0], more = ([a, b, r1, r2], [da, db, d1, d2]) => [add(a, da), add(b, db), r1 + d1, r2 + d2], at = (name) => made.get(name) ?? made.set(name, rowOf(FACES.findIndex(([n]) => n === name))).get(name);
  // (what lies by another shape goes with it: an ear's plate in its rim, a cornea on its eye, teeth behind the lips and the cheeks by their corners, all in a mouth about the line the lips meet in)
  const lined = (p) => add(p, [0, at('Mouth Opening')[1][1], 0]);
  const by = {
    'Ear Plate': (row) => { const [a, b, , h] = at('Ear Rim'), [c, ahead, R] = hoopOf({ a, b, r2: h }, flare); return more(row, [c, ahead, R, 0]); },
    Cornea: ([a, , r1]) => { const [eye, , R] = at('Eye'), c = add(eye, scale(a, R)); return [c, add(c, [0, 0, 1e-3]), r1 * R, r1 * R]; },
    Teeth: ([a, b, r1, r2], name) => { const [lip, corner, thick] = at(name.replace('Teeth', 'Lip')), front = Math.min(a[2], lip[2] + thick - TUCKED - r1), drop = Math.max(0.02, front - (corner[2] - CHEEK - r1)), R = Math.min((corner[0] ** 2 + drop ** 2) / (2 * drop), 1.15 * b[0]), turn = Math.acos(clamp(1 - (a[2] - b[2]) / R, -0.35, 1)); return [[0, lined(a)[1], front], [R * Math.sin(turn), lined(b)[1], front - R * (1 - Math.cos(turn))], r1, r2]; },
    Cavity: ([a, b, r1, r2]) => [lined(a), lined(b), r1, r2],
    Tongue: ([a, b, r1, r2]) => [lined(a), lined(b), r1, r2],
  };
  // (and what only marks a feature follows it as a fit moves that: a nostril its nose, the groove over a lip the two it runs between)
  const ownOf = (name) => own?.[FACES.findIndex(([n]) => n === name)] ?? none, halfway = (p, q, across) => p.map((v, e) => (e || across ? 1 : 0.5) * (v + q[e]) / 2), led = { Nostril: () => halfway(ownOf('Nose Tip')[1], ownOf('Nose Wing')[1]), Philtrum: () => halfway(ownOf('Nose Tip')[1], ownOf('Upper Lip')[0], true) };
  function rowOf(i) {
    const [name] = FACES[i]; let [a, b, r1, r2] = drawnAt(i); const from = by[name] ?? (/Teeth/.test(name) ? by.Teeth : null);
    if (!from || INSIDE.test(name)) {
      for (const n of on) for (const [about, { x = 0, y = 0, z = 0, r = 0, grow = 0 }] of MOVES[n].does ?? []) if (about.test(name)) { const v = traits[n], k = Math.max(0.2, 1 + grow * v), c = grow ? middle(about) : a, move = (p) => p.map((q, e) => c[e] + (q - c[e]) * k).map((q, e) => (e === 0 ? q * (1 + x * v) : q + (e === 1 ? y : z) * v)); a = move(a); b = move(b); r1 *= k * Math.max(0.2, 1 + r * v); r2 *= k * Math.max(0.2, 1 + r * v); }
      a = [a[0], level(a[1]), a[2]]; b = [b[0], level(b[1]), b[2]];
    }
    // (what is a face's own comes last, on what its traits make of it)
    if (led[name]) { const by = led[name](); a = add(a, by); b = add(b, by); }
    const row = [a, b, r1, r2]; return more(from ? from(row, name) : row, own?.[i] ?? none);
  }
  const face = FACES.flatMap(([name, part]) => {
    const [a, b, r1, r2] = at(name), whole = !(a[0] || b[0]) || BENT.test(name) || /Mouth Opening/.test(name), ball = name === 'Eye Opening' ? at('Eye') : null, mirrored = (side, p) => [side * p[0], p[1], p[2]];
    const shape = (side) => (plain({ name }) ? sound : (x) => x)({ name, part, side, flare, ...(ball && { ball: { at: mirrored(side, ball[0]), r: ball[2] } }), a: mirrored(side, a), b: mirrored(side, b), r1: Math.max(1e-3, r1), r2: OPEN.test(name) ? r2 : Math.max(1e-3, r2) }); return whole ? [{ ...shape(1), side: 0 }] : [shape(1), shape(-1)];
  });
  return expression ? expressed(face, expression).map((s) => (plain(s) ? sound(s) : s)) : face;
}

// a rim is an arc from a to b standing r2 out, back and out by `flare`: the middle of its circle, a point ahead of that the way
// it faces, and how wide it is
const INSIDE = /Teeth|Cavity|Tongue/, CHEEK = 0.012, FLARE = 0.45, TUCKED = 0.03, leaning = (a, b, back, flare) => norm(flat(add(scale(back, -1), flare), norm(sub(b, a))));
export function hoopOf({ a, b, r2: h }, flare = FLARE) {
  const out = leaning(a, b, [0, 0, 1], [flare, 0, 0]), w = len(sub(b, a)) / 2, R = (w * w + h * h) / (2 * h), c = add(scale(add(a, b), 0.5), scale(out, h - R)), n = cross(norm(sub(b, a)), out), way = n[0] < 0 ? -1 : 1; return [add(c, scale(n, -0.004 * way)), add(c, scale(n, 0.12 * way)), R];
}
// a head's skin is each part a group of its own shapes: SOFT says how softly those meet and how softly each part meets the skin (its
// Edge), in heads, and a face may have each softer or crisper (`soft`, a share each, in this order)
export const SOFTS = Object.keys(SOFT);
// (how softly a cornea meets its eye)
const LIMBUS = 0.006;
const op = (name, kind, children, args = {}, modifiers = []) => ({ op: kind, name, args, material: {}, modifiers, children }), blend = (k, children, name) => op(name, 'opSmoothUnion', children, { k });
// a round cone neither end of which swallows the other, as its distance needs
const sound = ({ a, b, r1, r2, ...s }) => { const most = 0.97 * Math.hypot(...sub(b, a)); return { ...s, a, b, r1: Math.max(r1, r2 - most), r2: Math.max(r2, r1 - most) }; };
/** nodes of shapes, each left and right joined first: a soft union taken in order would melt the two sides unalike */
export function paired(shapes, k, node) {
  const sets = new Map(); for (const s of shapes) (sets.get(bare(s)) ?? sets.set(bare(s), []).get(bare(s))).push(s);
  return [...sets].map(([name, set]) => (set.length === 1 ? node(set[0]) : blend(k, set.map(node), `${name}s`)));
}
// what is no round cone. An opening lies between two arcs from one corner to the other, the upper and the lower standing r1
// and r2 off the line between them, as lids and lips part; an arc is a rod r1 thick bent through its middle (`a`, from
// corner to corner, `b` and its mirror or `c`) or, a bow, from a to b standing r2 out
const flat = (v, n) => sub(v, scale(n, dot(v, n))), STRAIGHT = 1e-3;
// (its two edges as lines from corner to corner, the upper then the lower: what the skin by them goes with)
const ALONG = [0, 0.25, 0.5, 0.75, 1], edged = (a, b, out, { r1, r2 }, node, on = (p) => p) => ({ ...node, edges: [r1, -r2].map((h) => ALONG.map((t) => on(add(add(scale(a, 1 - t), scale(b, t)), scale(out(t), h))))) });
// (each edge may bow either way: within a circle, or outside one; whichever it is not is left with nothing to do, so a mouth shut, bowed or
// wide open is the same shapes with other numbers. All is held between its corners, past which so thin a wedge would still crease the skin)
function opening(s, a, b, { ahead, up }) {
  const across = flat(sub(b, a), ahead), w = len(across) / 2, side = norm(across), rise = norm(flat(up, side)), mid = scale(add(a, b), 0.5), deep = -0.35 * w - Math.max(0, s.r1 + s.r2);
  const disc = (name, c, r) => s.node({ ...s, name: `${s.name} ${name}`, shape: 'sdCylinder', a: add(c, scale(ahead, deep)), b: add(c, scale(ahead, 2.2 * w)), r1: r }), bow = (name, h, way) => { const r = (w * w + h * h) / (2 * h); return disc(name, add(mid, scale(rise, way * (h - r))), r); };
  const within = (name, h, way) => bow(name, Math.max(h, STRAIGHT * w), way), beyond = (name, h, way) => (h < -STRAIGHT * w ? bow(name, -h, -way) : disc(name, add(mid, scale(rise, 4 * way * w)), STRAIGHT * w));
  return edged(a, b, (t) => scale(rise, 4 * t * (1 - t)), s, op(s.name, 'opIntersect', [op(`${s.name} Edges`, 'opSubtract', [op(`${s.name} Between`, 'opIntersect', [within('Upper', s.r1, 1), within('Lower', s.r2, -1)]), beyond('Over', s.r1, 1), beyond('Under', s.r2, -1)]), disc('Corners', mid, Math.max(w, s.r1, s.r2))]));
}
// (how far out, and which way, the arc through three points stands from the middle of its ends)
function apex(from, through, to) {
  const chord = scale(sub(to, from), 0.5), w = len(chord), p = sub(through, scale(add(from, to), 0.5)), along = dot(p, chord) / w, out = flat(p, norm(chord)), h = len(out); if (Math.abs(along) < 1e-9) return p;
  const k = (along * along + h * h - w * w) / (2 * h); return scale(out, (k + Math.hypot(w, k)) / h);
}
// an eye's lids part as arcs on its ball do, and open wider the further out: each edge a cone from the ball's middle through it, as
// seen from ahead; what is open lies within one, or, where a lid has gone past the ball's middle, outside one
const LEVEL = 0.02;
function lidded(s, a, b, { at: E, r: R }, { ahead, up }) {
  const flatly = (p) => flat(sub(p, E), ahead), on = (d) => { const l = len(d), k = Math.min(1, (0.985 * R) / (l || 1)), q = scale(d, k); return add(q, scale(ahead, Math.sqrt(Math.max(0, R * R - dot(q, q))))); }, [p, q] = [flatly(a), flatly(b)], side = norm(sub(q, p)), rise = norm(flat(up, side)), mid = scale(add(p, q), 0.5);
  const cap = (name, n, c) => { const L = (2 * R) / c; return s.node({ ...s, name: `${s.name} ${name}`, shape: 'sdRoundCone', a: E, b: add(E, scale(n, L)), r1: 1e-4, r2: L * Math.sqrt(1 - c * c) }); }, ball = (name, at, r) => s.node({ ...s, name: `${s.name} ${name}`, shape: 'sdRoundCone', a: at, b: add(at, scale(ahead, r / 4)), r1: r, r2: r });
  // (what lies just within an edge tells which way its cone opens, however near the other edge is)
  const edge = (h, way) => { const [u, v, w, within] = [on(p), on(q), on(add(mid, scale(rise, h))), on(add(mid, scale(rise, h - 0.1 * way * R)))]; let n = norm(cross(sub(v, u), sub(w, u))); if (dot(n, within) < dot(n, u)) n = scale(n, -1); return { n, c: dot(n, u) / R }; }, [over, under] = [edge(s.r1, 1), edge(-s.r2, -1)];
  const inside = (name, { n, c }) => (c > 0 ? cap(name, n, clamp(c, LEVEL, 0.98)) : ball(name, E, 4 * R)), outside = (name, { n, c }) => (c > 0 ? ball(name, sub(E, scale(ahead, 8 * R)), 0.1 * R) : cap(name, scale(n, -1), clamp(-c, LEVEL, 0.98)));
  // (and nothing past its corners, as wide further out as the lids' edges are: a nose stands out beyond the ball, where the two run on)
  const middle = norm(add(on(p), on(q))), wide = Math.min(...[p, q, add(mid, scale(rise, s.r1)), add(mid, scale(rise, -s.r2))].map((d) => dot(on(d), middle))) / R, corners = cap('Corners', middle, clamp(Math.cos(1.02 * Math.acos(Math.min(1, wide))), LEVEL, 0.98));
  return edged(p, q, (t) => scale(rise, 4 * t * (1 - t)), s, op(s.name, 'opSubtract', [op(`${s.name} Between`, 'opIntersect', [inside('Upper', over), inside('Lower', under), corners]), outside('Over', over), outside('Under', under)]), (p2) => add(E, on(p2)));
}
function arc(s, a, b, out) {
  const chord = scale(sub(b, a), 0.5), w = len(chord), h = len(out), r = (w * w + h * h) / (2 * h), x = scale(chord, 1 / w), y = scale(out, 1 / h), z = cross(x, y), c = add(scale(add(a, b), 0.5), scale(y, h - r));
  return { ...s.node({ ...s, shape: 'sdCappedTorus' }), args: { R: r, r: s.r1, sincos: [w / r, (r - h) / r] }, modifiers: [{ op: 'opTransform', args: { transform: [0, 1, 2].flatMap((e) => [x[e], y[e], z[e], 0]).concat([-dot(x, c), -dot(y, c), -dot(z, c), 1]) } }] };
}
const bare = (s) => s.name.replace(/^(Left|Right) /, ''), BENT = /Lip|Teeth|Gums/, BOW = /Ear Rim|Ear Fold/, OPEN = /Opening/, plain = ({ name }) => ![OPEN, BENT, BOW, DISC].some((r) => r.test(name));
function shaped(s, facing) {
  const { ahead, right } = facing, other = (p) => sub(p, scale(right, 2 * dot(sub(p, s.a), right)));
  if (OPEN.test(s.name)) return s.side ? lidded(s, s.a, s.b, s.ball, facing) : opening(s, s.c ?? other(s.b), s.b, facing);
  if (BENT.test(s.name)) { const from = s.c ?? other(s.b); return arc(s, from, s.b, apex(from, s.a, s.b)); }
  if (BOW.test(s.name)) return arc(s, s.a, s.b, scale(leaning(s.a, s.b, ahead, scale(right, (s.flare ?? FLARE) * s.side)), s.r2));
  // (an ear's plate a thin disc that fills its rim, as a skin does a hoop: about a, facing b, r1 wide and r2 thick)
  if (DISC.test(s.name)) { const by = scale(norm(sub(s.b, s.a)), s.r2 / 2); return s.node({ ...s, shape: 'sdCylinder', a: sub(s.a, by), b: add(s.a, by) }); }
  return s.node(s);
}
// what a head has at each level: the least its masses, a nose and lips and shut lids; then its eyes open and its ears; then
// all, its mouth's insides too
const LEVELS = { low: (s) => /Skull|Jaw|Sockets|Nose|Lips|Lids|Grooves/.test(s.part) || /Ear (Plate|Rim)/.test(s.name), medium: (s) => s.part !== 'Mouth' && !/Cavity|Ear Fold/.test(s.name), full: () => true,
  // (what a fit weighs: what it meets of a skin)
  fit: (s) => LEVELS.low(s) || /Ear Rim/.test(s.name), settle: (s) => !/Eyes|Mouth/.test(s.part) && s.name !== 'Cavity' };
/** a head's shapes at a level of detail */
export const headAt = (shapes, detail) => shapes.filter(LEVELS[detail]);
// (a row of teeth stands in its gum, a thicker arc behind it)
const GUM = [0.034, 0.032, 1.05], gumOf = (s, up, size) => { const by = scale(up, (/Upper/.test(s.name) ? 1 : -1) * GUM[0] * size), set = (p) => add(p, by), ahead = norm(sub(s.a, scale(add(s.b, s.c ?? s.b), 0.5))); return { ...s, name: s.name.replace('Teeth', 'Gums'), a: sub(set(s.a), scale(ahead, GUM[1] * size)), b: set(s.b), ...(s.c && { c: set(s.c) }), r1: s.r1 * GUM[2] }; };
/** a head's groups, its shapes as `node` makes them ({ name, bone, a, b, r1, r2, shape its op where no round cone }): its
 * skin with its sockets, eyes, mouth, nostrils and ears opened, the eyes in their lids, and the teeth and tongue in its
 * mouth; `facing` { ahead, up, right } */
export function headNodes(shapes, size, node, facing, neck = [], soft = null) {
  const by = (n) => size * SOFT[n] * (soft?.[SOFTS.indexOf(n)] ?? 1);
  const made = (s) => shaped({ ...s, node }, facing), of = (part) => shapes.filter((s) => s.part === part), part = (name, more = []) => { const k = by(name); return blend(k, [...paired(of(name), k, made), ...more], name); };
  const bones = op('Bones', 'opSmoothSubtract', [part('Skull', [part('Jaw')]), ...of('Sockets').map(made)], { k: by('Socket') }), masses = blend(by('Neck'), [bones, ...neck.map(node)], 'Head and Neck');
  const inMouth = (s) => /Mouth|Cavity/.test(s.name), open = (about) => of('Openings').filter((s) => about.test(s.name)), cuts = (name, kind, from, by, args) => (by.length ? op(name, kind, [from, ...by.map(made)], args) : from), eyed = cuts('Eye Openings', 'opSmoothSubtract', blend(by('Lid Edge'), [masses, part('Lids')], 'Skin to Lids'), open(/Eye/), { k: by('Eye Cut') });
  const some = (n) => n.children.length > 0, lipped = blend(by('Lip Edge'), [['Nose', 'Ears'].reduce((d, n) => blend(by(`${n.replace(/s$/, '')} Edge`), [d, part(n)], `Skin to ${n}`), eyed), part('Lips')], 'Skin and Lips'), skin = of('Grooves').length ? op('Grooves', 'opSmoothSubtract', [lipped, ...of('Grooves').map(made)], { k: by('Groove') }) : lipped;
  // (a mouth cut hard, as a soft cut runs on past the corners of a wedge so thin)
  const opened = cuts('Openings', 'opSmoothSubtract', cuts('Nostrils', 'opSmoothSubtract', skin, open(/Nostril/), { k: by('Eye Cut') }), open(/Ear/), { k: by('Cut') });
  return op('Head', 'opUnion', [cuts('Face', 'opSubtract', opened, of('Openings').filter(inMouth)), blend(LIMBUS * size, of('Eyes').map(made), 'Eyes'), op('Mouth', 'opUnion', of('Mouth').flatMap((s) => (/Teeth/.test(s.name) ? [made(s), made(gumOf(s, facing.up, size))] : [made(s)])))].filter(some));
}
/** a round cone or another shape between two ends, as a scene has it */
export const cone = ({ name, a, b, r1, r2, shape = 'sdRoundCone' }) => ({ op: shape, name, args: shape === 'sdCylinder' ? { a, b, r: r1 } : { a, b, r1, r2 }, material: {}, modifiers: [] });
// where a head's skin is outermost, a point to each of many directions from its middle: no mouth's or socket's insides, and
// no more where it is finely meshed
export function outermost(points, middle, ways = 1400) {
  const best = new Map(), rows = Math.round(Math.sqrt(ways / 2));
  for (const p of points) { const d = middle.map((v, e) => p[e] - v), l = Math.hypot(...d) || 1, i = Math.min(rows - 1, Math.floor((d[1] / l + 1) / 2 * rows)), j = Math.floor((Math.atan2(d[0], d[2]) / (2 * Math.PI) + 0.5) * 2 * rows), k = i * 4 * rows + j; if (!(best.get(k)?.l >= l)) best.set(k, { l, p }); }
  return [...best.values()].map((b) => b.p);
}


// (a point out of Aya may be hair, a hood or gear and counts less the further it is; one inside her is skin she covers)
const doubt = (v, near) => (v > 0 ? (1 + v / near) ** 2 : 1 - v / (3 * near));
export const AHEAD = { ahead: [0, 0, 1], up: [0, 1, 0], right: [1, 0, 0] };
const NEAR = 0.01, FAR = 0.09, COUNT = 260, ROUNDS = 12, PLACED = 4, CLEAN = 0.014;
// the marks a face is known by, as its shapes have them: its eyes' middles, its nose's tip and foot, where its lips meet and how far
// each stands;
// each held to where the skin shows it, to SURE of a head
const SURE = 0.005, byName = (shapes, name) => shapes.find((s) => s.name === name && s.side >= 0);
const marksOf = (shapes) => { const [eye, tip, mouth, lids] = ['Eye', 'Nose Tip', 'Mouth Opening', 'Eye Opening'].map((n) => byName(shapes, n)); return { inner: lids.a[0], innerUp: lids.a[1], outer: lids.b[0], outerUp: lids.b[1], corner: Math.abs(mouth.b[0]), eyeOut: eye.a[0], eyeUp: eye.a[1], eyeAhead: eye.a[2] + eye.r1, tipUp: tip.a[1], tipAhead: tip.a[2] + tip.r1, foot: Math.min(tip.a[1] - tip.r1, tip.b[1] - tip.r2), lips: mouth.a[1], ...Object.fromEntries(['Upper', 'Lower'].map((n) => { const lip = byName(shapes, `${n} Lip`); return [`lip${n}`, lip.a[2] + lip.r1]; })), ...earOf(byName(shapes, 'Ear Rim')) }; };
// (an ear by its rim's arc: how far out it comes, and how high and how tall the part near that is)
const NEAR_OUT = 0.03, earOf = ({ a, b, r1, r2, flare }) => { const w = len(sub(b, a)) / 2, R = (w * w + r2 * r2) / (2 * r2), out = leaning(a, b, [0, 0, 1], [flare ?? FLARE, 0, 0]), along = norm(sub(b, a)), c = add(scale(add(a, b), 0.5), scale(out, r2 - R)), half = Math.atan2(w, R - r2), arc = Array.from({ length: 17 }, (_, i) => { const t = half * (i / 8 - 1); return add(c, add(scale(out, R * Math.cos(t)), scale(along, R * Math.sin(t)))); }), most = Math.max(...arc.map((p) => p[0])), by = arc.filter((p) => p[0] > most - NEAR_OUT * (len(sub(b, a)) / 0.22)).map((p) => p[1]), [low, high] = [Math.min(...by), Math.max(...by)]; return { earOut: most + r1, earUp: (low + high) / 2, earTall: high - low + 2 * r1 }; };
/** those marks on a skin's points: its nose's and its lips' down its profile, its eyes' from their own middle, where known */
function marksIn(points, { chin, tall, ear }, eye) {
  const step = 0.011 * tall, rows = new Map(); for (const [x, y, z] of points) { const k = Math.floor((y - chin) / step); if (Math.abs(x) < 0.028 * tall && k > 5) rows.set(k, Math.max(rows.get(k) ?? -Infinity, z)); }
  const ears = points.filter(([, y, z]) => y > chin + 0.2 * tall && y < chin + 0.68 * tall && z < ear + 0.06 * tall && z > ear - 0.28 * tall), most = quantile(ears.map((p) => Math.abs(p[0])), 0.998), rim = ears.filter((p) => Math.abs(p[0]) > most - 0.03 * tall).map((p) => p[1]), [low, high] = [0.03, 0.97].map((q) => quantile(rim, q));
  const at = (k) => rows.get(k), up = (k) => chin + (k + 0.5) * step, out = eye ? { eyeOut: eye[0], eyeUp: eye[1], ...(eye[2] != null && { eyeAhead: eye[2] }) } : {}, keys = [...rows.keys()].filter((k) => k > 18 && k < 58);
  // (an ear stands out for less than half a head's height; hair and gear for more)
  if (rim.length > 12 && high - low < 0.36 * tall && high - low > 0.1 * tall) Object.assign(out, { earOut: most, earUp: (low + high) / 2, earTall: high - low });
  if (!keys.length) return out;
  const tip = keys.reduce((a, b) => (at(b) > at(a) ? b : a)); let foot = null, steep = 0.008 * tall; for (let k = tip - 1; k > tip - 12; k--) { const drop = (at(k + 1) ?? NaN) - (at(k) ?? NaN); if (drop > steep) { steep = drop; foot = k; } }
  if (foot == null) return out; Object.assign(out, { tipUp: up(tip), tipAhead: at(tip), foot: up(foot + 0.5) });
  // (the lips part in a narrow notch a known way under the nose; the fold over the chin is wider and lower)
  let notch = 0.0012 * tall; for (let k = foot - 4; k > foot - 14 && k > 3; k--) { const near = (d) => Math.max(at(k + d) ?? -Infinity, at(k + 2 * d) ?? -Infinity), dip = Math.min(near(1), near(-1)) - at(k); if (dip > notch) { notch = dip; out.lips = up(k); [out.lipUpper, out.lipLower] = [1, -1].map((way) => Math.max(...[1, 2, 3].map((e) => at(k + way * e) ?? -Infinity))); } }
  return out;
}
export const sizeOf = ({ tall, wide, deep }) => tall * Math.cbrt(wide * deep);
// a face put on a place: its shapes over the head's joint, [out, up, ahead]
export const set = ({ chin, tall, wide, ear, deep }, face) => { const size = sizeOf({ tall, wide, deep }), put = ([x, y, z]) => [x * wide * tall, chin + y * tall, ear + z * deep * tall]; return face.map((s) => ({ ...s, a: put(s.a), b: put(s.b), ...(s.c && { c: put(s.c) }), r1: s.r1 * size, r2: s.r2 * size, ...(s.ball && { ball: { at: put(s.ball.at), r: s.ball.r * size } }) })); };
/** a head's place { chin, tall, wide, ear, deep } (over its joint, in the units of its points [out, up, ahead], wide and
 * deep as shares of the drawn one's) and its traits, from its skin's points; `young`, how much a child its body says it is */
function fitHead(points, first, young, marks, sure) {
  const { tall } = first, lies = outermost(points, [0, first.chin + 0.55 * tall, first.ear]).filter((p) => p[1] > first.chin - 0.01 * tall);
  if (lies.length < 60) return { place: first, traits: { youth: young } };
  // unknowns: the place's five, then the traits, each in shares of how far it commonly goes
  const reach = [0.05, 0.05, 0.05, 0.05, 0.05], mean = [0, 0, 0, 0, 0, ...NAMES.map((n) => (n === 'youth' ? young : 0))], spread = [...reach, ...NAMES.map((n) => (n === 'youth' ? 0.3 : 1))], low = [...reach.map((r) => -3 * r), ...NAMES.map((n) => (n === 'youth' ? 0 : -WIDEST))], high = [...reach.map((r) => 3 * r), ...NAMES.map((n) => (n === 'youth' ? 1 : WIDEST))];
  // (a head's depth goes with its width, or its features would sink into it or stand off it)
  const placed = (q) => { const wide = first.wide * Math.exp(q[2]); return { chin: first.chin + q[0] * tall, tall: tall * Math.exp(q[1]), wide, ear: first.ear + q[3] * tall, deep: clamp(first.deep * Math.exp(q[4]), 0.93 * wide, 1.14 * wide) }; }, traitsOf = (q) => Object.fromEntries(NAMES.map((n, i) => [n, q[5 + i]]));
  // (its masses, nose, lips and shut lids: what is cut in them is too slight to say more)
  const named = Object.keys(marks), posed = (q) => set(placed(q), faceOf(traitsOf(q))), gaps = (q) => { const shapes = posed(q), f = distanceOf(compile(headNodes(headAt(shapes, 'fit'), sizeOf(placed(q)), cone, AHEAD))), on = marksOf(shapes); return [...lies.map((p) => f(...p)), ...named.map((n) => on[n] - marks[n])]; }, skin = lies.length;
  // (a head with no face on it says where it is and no more)
  const blind = blank(points, first), near = NEAR * tall, far = FAR * tall; let free = 5, trust = 1, share = Math.sqrt(COUNT / lies.length); const cost = (q, d) => d.reduce((s, v, k) => s + (k >= skin ? trust * (v / (SURE * tall)) ** 2 : (share * Math.min(Math.abs(v), far) / near) ** 2 / doubt(clamp(v, -far, far), near)), 0) + q.reduce((s, v, i) => s + ((v - mean[i]) / spread[i]) ** 2, 0);
  let q = [...mean], d = gaps(q), best = cost(q, d), damp = 0.05;
  // placed first, its traits in the middle; how near the skin lies then says how much of it is a head and not a hood, hair or
  // glasses, and so how far to trust it with the rest
  for (let round = 0; round < ROUNDS; round++) {
    if (round === PLACED) { if (blind) break; const off = quantile(d.slice(0, skin).map(Math.abs), 0.6) / tall; trust = sure ? 1 : Math.min(1, (CLEAN / off) ** 3); share = Math.sqrt(trust * COUNT / lies.length); free = mean.length; best = cost(q, d); damp = 0.05; }
    const slopes = q.slice(0, free).map((v, i) => { const h = 0.05 * spread[i], to = [...q]; to[i] += h; const e = gaps(to); return e.map((x, k) => (x - d[k]) / h); });
    const weight = d.map((v, k) => (k >= skin ? trust / (SURE * tall) ** 2 : v > far ? 0 : share ** 2 / near ** 2 / doubt(clamp(v, -far, far), near)));
    const used = q.slice(0, free), A = used.map((_, i) => used.map((_, j) => { let s = i === j ? 1 / spread[i] ** 2 : 0; for (let k = 0; k < d.length; k++) if (weight[k]) s += weight[k] * slopes[i][k] * slopes[j][k]; return s; })), g = used.map((v, i) => { let s = -(v - mean[i]) / spread[i] ** 2; for (let k = 0; k < d.length; k++) if (weight[k]) s -= weight[k] * slopes[i][k] * d[k]; return s; });
    let better = false; for (let tries = 0; tries < 4 && !better; tries++) { const step = solve(A.map((r, i) => r.map((v, j) => (i === j ? v * (1 + damp) : v))), g), to = q.map((v, i) => clamp(v + (step[i] ?? 0), low[i], high[i])), e = gaps(to), c = cost(to, e); if (c < best) { better = best - c > 1e-3 * best; q = to; d = e; best = c; damp *= 0.4; if (!better) round = round < PLACED ? PLACED - 1 : ROUNDS; break; } damp *= 4; }
  }
  return { trust, place: placed(q), traits: Object.fromEntries(Object.entries(traitsOf(q)).map(([n, v]) => [n, Math.round(v * 100) / 100])), gap: quantile(d.slice(0, skin).map(Math.abs), 0.5) / tall, marks, missed: Object.fromEntries(named.map((n, i) => [n, d[skin + i]])) };
}

// whether a head has no face: its profile, brow to chin, nowhere dips in behind a line laid over it as sockets, a nose's foot
// and lips do
function blank(points, { chin, tall }) {
  const rows = new Map(); for (const [x, y, z] of points) { const k = Math.floor((y - chin) / tall / 0.04); if (Math.abs(x) < 0.07 * tall && k >= 2 && k <= 16) rows.set(k, Math.max(rows.get(k) ?? -Infinity, z)); }
  const line = [...rows].sort((a, b) => a[0] - b[0]); let dip = 0;
  for (let i = 0; i < line.length; i++) for (let j = i + 2; j < line.length; j++) for (let k = i + 1; k < j; k++) { const t = (line[k][0] - line[i][0]) / (line[j][0] - line[i][0]); dip = Math.max(dip, line[i][1] + (line[j][1] - line[i][1]) * t - line[k][1]); }
  return dip < 0.02 * tall;
}

// how far up a grown head its eyes are
const EYE_LEVEL = 0.535;
// how much a child a head as tall as this says one is, a share of the height: an adult's is an eighth, a year-old's a fifth
const youngBy = (share) => clamp((share - 0.142) / (0.2 - 0.142), 0, 1);

// a face's rows moved so what is known of it lies exactly there, in the head's own frame: `eye` { at, r }, `lids` { inner, outer,
// up, low }, `mouth` { corner, middle }; its lips and the groove over them go with its mouth
function pinnedTo({ eye, lids, mouth }, { chin, tall, wide, ear, deep }, traits) {
  const size = sizeOf({ tall, wide, deep }), put = ([x, y, z]) => [x / (wide * tall), (y - chin) / tall, (z - ear) / (deep * tall)], was = new Map(faceOf(traits).filter((s) => s.side >= 0).map((s) => [s.name, [s.a, s.b, s.r1, s.r2]])), to = new Map();
  if (eye) { const c = put([eye.at[0], eye.at[1], eye.at[2]]), near = [c[0], c[1], c[2] + 1e-3], lid = was.get('Eyelid')[2] - was.get('Eye')[2], r = eye.r / size; to.set('Eye', [c, near, r, r]); to.set('Eyelid', [c, near, r + lid, r + lid]); }
  if (lids) to.set('Eye Opening', [put(lids.inner), put(lids.outer), lids.up / size, lids.low / size]);
  if (mouth) {
    const [middle, corner] = [put(mouth.middle), put(mouth.corner)], [a, b, r1, r2] = was.get('Mouth Opening'), wide = corner[0] / b[0], by = [0, middle[1] - a[1], 0]; to.set('Mouth Opening', [[0, middle[1], a[2]], [corner[0], corner[1], b[2]], r1, r2]);
    for (const n of ['Upper Lip', 'Lower Lip', 'Philtrum']) { const [p, q, s1, s2] = was.get(n); to.set(n, [[p[0], p[1] + by[1], p[2]], [q[0] * wide, q[1] + corner[1] - b[1], q[2]], s1, s2]); }
  }
  const less = (a, b) => (Array.isArray(a) ? a.map((v, i) => less(v, b[i])) : a - b); return FACES.map(([n]) => (to.has(n) ? less(to.get(n), was.get(n)) : [[0, 0, 0], [0, 0, 0], 0, 0]));
}
/** a character's head and neck: its shapes by group, the size its blends go by, its traits and where its jaw turns */
export function* headOf(m, shape) {
  const t = m.tall, j = m.head, o = m.headAt ?? m.place(j), own = HEAD.height * t, local = (m.headSkin ?? m.skin(j)).map((p) => { const d = sub(p, o); return [dot(d, m.face.right), dot(d, m.face.up), dot(d, m.face.forward)]; }), some = (ps, e, q, none) => (ps.length > 5 ? quantile(ps.map((p) => p[e]), q) : none);
  // where the skin first says it is: its crown, its chin (the lowest its profile goes, down from its nose, the furthest
  // ahead, before it turns in under the jaw), its sides, brow and back, as far as those are a head's (a helmet's are not)
  const crown = clamp(some(local, 1, 0.999, own), 0.6 * own, 3 * own), line = local.filter((p) => Math.abs(p[0]) < 0.12 * own && p[2] > 0 && p[1] < crown - 0.3 * own), nose = line.length > 5 ? line.reduce((a, b) => (b[2] > a[2] ? b : a)) : null, step = 0.05 * own;
  let chin = nose ? nose[1] - 0.12 * own : HEAD.chin * t; if (nose) for (let y = chin; y > nose[1] - 1.2 * own; y -= step) { const here = line.filter((p) => p[1] <= y && p[1] > y - step); if (!here.length) continue; if (Math.max(...here.map((p) => p[2])) < nose[2] - 0.3 * own) break; chin = Math.min(...here.filter((p) => p[2] > nose[2] - 0.3 * own).map((p) => p[1])); }
  if (chin > crown - 0.8 * own && !m.facing) chin = HEAD.chin * t;
  // (a face cut from under a hood or hair shows no crown: its eyes stand over its chin as far as its head is tall)
  const byEyes = m.facing && (m.facing.face.eyes[0].at[1] - chin) / EYE_LEVEL, tall = byEyes && (crown - chin < 0.93 * byEyes || crown - chin > 1.35 * byEyes) ? byEyes : clamp(crown - chin, 0.8 * own, 3.1 * own);
  const outer = outermost(local, [0, chin + 0.55 * tall, some(local, 2, 0.5, 0)]), sides = outer.filter((p) => p[1] > chin + 0.55 * tall && p[1] < chin + 0.85 * tall), half = some(sides.map((p) => [Math.abs(p[0])]), 0, 0.95, HEAD.wide * tall), wide = (half > 0.42 * tall ? HEAD.wide * tall : Math.max(half, 0.27 * tall)) / (HEAD.wide * tall);
  const brows = outer.filter((p) => Math.abs(p[0]) < 0.14 * tall && Math.abs(p[1] - chin - 0.62 * tall) < 0.1 * tall && p[2] > 0), front = clamp(some(brows, 2, 0.8, 0.36 * tall), 0.2 * tall, 0.8 * tall), deep = clamp(front - some(sides, 2, 0.01, front - HEAD.deep * tall), 0.72 * tall, 1.05 * tall) / (HEAD.deep * tall), first = { chin, tall, wide, ear: front - 0.375 * deep * tall, deep };
  const inFrame = (p) => { const d = sub(p, o); return [dot(d, m.face.right), dot(d, m.face.up), dot(d, m.face.forward)]; }, read = !m.kept && local.length > 60 && !blank(local, first) ? marksIn(local, first, m.eye && (([x, y, z]) => [Math.abs(x), y, z])(over2(m, m.eye))) : {}, shown = m.facing && !m.kept ? shownBy(m.facing.meshes, m.facing.face, first, read.foot ?? null) : {};
  // (its own mesh's word before any other's, but for a mouth that is `sure`: a head made of known points tells its corners better than the crease between closed lips does)
  const told = m.known && Object.fromEntries(Object.entries(m.known).map(([n, v]) => [n, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? inFrame(x) : x]))]));
  if (told?.mouth?.sure) { const [x, y, z] = told.mouth.corner; told.mouth.corner = [Math.abs(x), y, z]; }
  const known = { ...told, ...shown, ...(told?.mouth?.sure && { mouth: told.mouth }) }, { eye, lids, mouth } = known, knownMarks = { ...(lids && { inner: lids.inner[0], innerUp: lids.inner[1], outer: lids.outer[0], outerUp: lids.outer[1] }), ...(mouth && { corner: mouth.corner[0], lips: mouth.middle[1] }), ...(eye && { eyeOut: eye.at[0], eyeUp: eye.at[1], eyeAhead: eye.at[2] + eye.r }) };
  // (one fitted before and kept is taken as it is)
  const { place, traits, gap, marks, missed, trust } = m.kept ? structuredClone(m.kept) : local.length > 60 ? fitHead(local, first, youngBy(tall / t), { ...read, ...knownMarks }, !!m.facing) : { place: local.length ? first : { ...first, wide: DRAWN.adult.wide, deep: DRAWN.adult.deep }, traits: { youth: youngBy(tall / t) } };
  const bare = m.bareNeck ?? m, nk = bare.limb(m.neck, j, 'neck'), neck = shape('Neck', m.neck, m.place(m.neck), over(m, place, [0, 0.32, -0.09]), clamp(nk.radius(0.35), 0.17 * place.tall, 0.31 * place.tall), clamp(nk.radius(0.7), 0.16 * place.tall, 0.265 * place.tall), null);
  // (a neck's bones run down its back: its middle is where its skin says, or ahead of them as Aya's is)
  const throat = local.length > 60 ? bare.around(m.neck, j).map((p) => dot(sub(p, neck.a), m.face.forward)) : [], fore = clamp(throat.length > 30 ? (quantile(throat, 0.03) + quantile(throat, 0.97)) / 2 : 0.09 * place.tall, 0, 0.2 * place.tall); neck.a = add(neck.a, scale(m.face.forward, fore));
  const turns = { at: over(m, place, [0, 0.42, 0.02]), axis: m.face.right }, frame = { at: o, right: m.face.right, up: m.face.up, forward: m.face.forward };
  const made = () => ({ frame, first, known, trust, gap, marks, missed, size: sizeOf(place), place, traits, neck, shapes: laid(frame, place, traits).map((s) => ({ ...shape(s.name, j, s.a, s.b, s.r1, s.r2, null), part: s.part, side: s.side, flare: s.flare, ball: s.ball })), hinges: [{ part: 'Jaw', ...turns }, { part: 'Lower Lip', ...turns }, { part: 'Lower Teeth', ...turns }, { part: 'Tongue', ...turns }] });
  // (a face seen clear settles on its own skin where that is asked for, up to a minute's work; one under a hood stays as it was found)
  if (!m.kept && (eye || mouth)) traits.own = pinnedTo(known, place, traits);
  if (m.exact && !m.kept && m.facing && (lids || mouth)) {
    const under = { ...neck, a: inFrame(neck.a), b: inFrame(neck.b) }, prove = (t) => provedFace(known, place, t, [under]), go = settling(m.facing, place, traits, under);
    // (until it has come no nearer for a while, each round being told by points of its own)
    let still = 0, least = Infinity; for (let round = 1; round <= SETTLES && still < STILL; round++) { const { own, soft, ...near } = yield go; Object.assign(traits, { own, soft }); if (near.off[0] < NEARER * least) { least = near.off[0]; still = 0; } else still++; m.watched?.({ head: made(), stage: 'Settling the face', step: round, of: SETTLES, off: near.off, slope: near.slope }); }
    traits.own = prove(traits);
  }
  return made();
}
// a point in its head's own frame
const over2 = (m, p) => { const d = sub(p, m.headAt ?? m.place(m.head)); return [dot(d, m.face.right), dot(d, m.face.up), p[3] === 'flat' ? null : dot(d, m.face.forward)]; };
const over = (m, place, [x, y, z]) => add(m.headAt ?? m.place(m.head), add(add(scale(m.face.right, x * place.wide * place.tall), scale(m.face.up, place.chin + y * place.tall)), scale(m.face.forward, place.ear + z * place.deep * place.tall)));
/** a head's shapes where they lie on its body: its joint and the way it faces { at, right, up, forward }, its place and traits */
export function laid({ at, right, up, forward }, place, traits) {
  const to = ([x, y, z]) => add(at, add(add(scale(right, x), scale(up, y)), scale(forward, z)));
  return set(place, faceOf(traits)).map((s) => ({ ...s, name: s.side ? `${s.side > 0 ? 'Right' : 'Left'} ${s.name}` : s.name, a: to(s.a), b: to(s.b), ...(s.c && { c: to(s.c) }), ...(s.ball && { ball: { ...s.ball, at: to(s.ball.at) } }) }));
}

// ---- settling: every shape of a face and every blend let go, together, until its surface is its mesh's (match.js)
// how far each may go from where it was found, its ends and its radii, in heads: a mass more than a fine feature
export const LOOSE = [[/Cranium|Wedge|Cheek|Barrel|Jaw/, 0.08, 0.06], [/Brow|Chin/, 0.05, 0.035], [/Socket/, 0.025, 0.015], [/Nose/, 0.025, 0.012], [/Lip/, 0.02, 0.005], [/Philtrum/, 0.008, 0.003], [/Nostril/, 0.006, 0.002]], LOOSE_BLEND = 0.5, LOCKED = /^(Ears|Ear Edge|Cut|Eye Cut|Neck)$/, SHRINK = 0.4, SETTLES = 40, NEARER = 0.97, STILL = 6;
// (a lid stays about its eye, and lips meet in one line however it bows)
const TIED = [['Eyelid', [[0, 3], [1, 4], [2, 5]], 0.004], ['Eyelid', [[6, 7]], 0.002], ['Mouth Opening', [[1], [4]], 0.006], ['Mouth Opening', [[6, -7]], 0.01]];
// (an ear keeps the shape it was drawn with, as high, tall and far out as its marks say: it is far finer than its shapes could follow)
// each number a face may be moved by: [the rows' cells it moves, how far]
function freed(rows, loose) {
  const middling = (name) => /Lip/.test(name), out = [];
  FACES.forEach(([name], i) => { const [, ends, radii] = loose.find(([about]) => about.test(name)) ?? []; if (!ends || /Opening/.test(name)) return; const [a, b] = rows[i]; [...a, ...b].forEach((v, j) => { if (j % 3 || DISC.test(name) || (j === 3 && /Lip/.test(name)) || v) out.push([[[i, j, 1]], ends]); }); out.push([[[i, 6, 1]], radii]); if (!middling(name)) out.push([[[i, 7, 1]], DISC.test(name) ? radii / 2 : radii]); });
  for (const [name, sets, far] of TIED) { const i = FACES.findIndex(([n]) => n === name); for (const cells of sets) out.push([cells.map((j) => [i, Math.abs(j), Math.sign(j) || 1]), far]); }
  return out;
}
/** a face settling on the mesh it was found in (`facing` { meshes, face }): step() lets it go one step further and gives what of
 * its traits that is, or `told` does from a step of the matching of its `spec` made elsewhere (creator/match-card.js): { own, soft }, and how near it lies, { off, slope } (metres, radians: half of it within, and nine tenths) */
export function settling({ meshes, face }, place, { own = null, soft = null, ...traits }, under, { loose = LOOSE, blending = LOOSE_BLEND } = {}) {
  const { chin, tall } = place, size = sizeOf(place), only = (mesh, vertices) => ({ points: meshes[mesh].points, indices: Array.from({ length: meshes[mesh].indices.length / 3 }, (_, t) => [...meshes[mesh].indices.slice(3 * t, 3 * t + 3)]).filter(([v]) => vertices.has(v)).flat() });
  const [ex, ey, ez] = face.eyes[0].at.map((v, e) => (e ? v : Math.abs(v))), weigh = ([x, y, z]) => { const u = (y - chin) / tall, w = Math.abs(x) / tall; if (u < 0 || (u < 0.3 && z < place.ear - 0.02 * tall) || (u < 0.1 && z < place.ear + 0.1 * tall) || (w > 0.3 && u > 0.18 && u < 0.64 && z < ez - 0.04)) return 0; return 0.35 + (z > ez - 0.025 && u < 0.75 ? 1 : 0) + (Math.hypot(Math.abs(x) - ex, y - ey, z - ez) < 0.026 ? 7 : 0) + (w < 0.14 && u > 0.12 && u < 0.52 && z > ez ? 4 : 0); };
  const none = FACES.map(() => [[0, 0, 0], [0, 0, 0], 0, 0]), begun = own ?? none, moves = freed(FACES.map(([, , { adult }]) => adult), loose), blends = SOFTS.map((_, i) => soft?.[i] ?? 1);
  const found = new Map(faceOf({ ...traits, own: begun }).filter((s) => s.side >= 0).map((s) => [s.name, s])), many = moves.length;
  const rows = (x) => { const by = FACES.map(() => new Float64Array(8)); moves.forEach(([cells], k) => cells.forEach(([i, j, way]) => (by[i][j] += way * x[k]))); return begun.map(([a, b, r1, r2], i) => [a.map((v, e) => v + by[i][e]), b.map((v, e) => v + by[i][3 + e]), r1 + by[i][6], r2 + by[i][7]]); }, softs = (x) => blends.map((v, i) => v * Math.exp(x[many + i]));
  const build = (x) => headNodes(headAt(set(place, faceOf({ ...traits, own: rows(x) })), 'settle'), size, cone, AHEAD, [under], softs(x)), spread = [...moves.map(([, far]) => far), ...SOFTS.map((n) => (LOCKED.test(n) ? 0 : blending))];
  const hollow = ([x, y, z]) => Math.hypot(Math.abs(x) - ex, y - ey, z - ez) < 0.028 || (Math.abs(x) < 0.16 * tall && y > chin + 0.12 * tall && y < chin + 0.46 * tall && z > ez - 0.012);
  const still = spread.map(() => 0), { points } = seenSurface(only(face.mesh, face.vertices), face.eyes.map((e) => only(e.mesh, e.vertices)), { weigh, hollow, was: distanceIn(listed(build(still))).at }), low = spread.map((s, k) => { const [i, j] = moves[k]?.[0][0] ?? [], r = i != null && found.get(FACES[i][0]); return j > 5 && r ? Math.max(-3 * s, -SHRINK * Math.abs(j === 6 ? r.r1 : r.r2)) : -3 * s; }), spec = { build, x: still, spread, low, points }, tidy = (v) => (Array.isArray(v) ? v.map(tidy) : Math.round(1e5 * v) / 1e5);
  let go = null; const told = ({ x, off, slope, gain }) => ({ own: tidy(rows(x)), soft: tidy(softs(x)), off, slope, gain }); return { spec, told, step: () => told((go ??= matching(spec)).step()) };
}
/** how far off one side's eye, its cornea with it, a point is */
export const eyeball = (shapes, size, side = 1) => distanceOf(compile(blend(LIMBUS * size, shapes.filter((s) => s.part === 'Eyes' && s.side === side).map(cone), 'Eye')));
/** a settled face's eyes made to open as wide and as high as its skin's do, by the probe that read those */
export function provedFace({ lids }, place, traits, extra) {
  if (!lids) return traits.own; const at = FACES.findIndex(([name]) => name === 'Eye Opening'), px = 0.0004, wide = place.wide * place.tall, size = sizeOf(place), first = traits.own[at], lens = byName(faceOf(traits), 'Eye Opening'), want = [lids.outer[0] - lids.inner[0], lids.up, lids.low]; let own = structuredClone(traits.own), best = own, least = Infinity;
  for (let round = 0; round < 5; round++) {
    const shapes = set(place, faceOf({ ...traits, own })), eye = byName(shapes, 'Eye'), f = distanceOf(compile(headNodes(headAt(shapes, 'medium'), size, cone, AHEAD, extra, traits.soft))), ball = eyeball(shapes, size), R = eye.r1 + 0.003, W = Math.ceil((2 * R) / px), seen = { W, H: W, ahead: new Float64Array(W * W), place: (x, y) => [eye.a[0] - R + x * px, eye.a[1] + R - y * px, seen.ahead[y * W + x]] }, is = new Uint8Array(W * W);
    const ahead = (x, y) => { let z = eye.a[2] + 2.2 * eye.r1; for (let i = 0; i < 120 && z > eye.a[2]; i++) { const d = f(x, y, z); if (d < 8e-5) return z; z -= Math.max(0.95 * d, 8e-5); } return -Infinity; };
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const [X, Y] = seen.place(x, y), z = (seen.ahead[y * W + x] = ahead(X, Y)); is[y * W + x] = +(isFinite(z) && Math.abs(ball(X, Y, z)) < 2.5e-4); }
    const open = openingIn(seen, (i) => is[i]); if (!open) break; const off = [open.outer[0] - open.inner[0], open.up, open.low].map((v, e) => want[e] - v), far = off.reduce((s, v) => s + Math.abs(v), 0); if (far < least) { least = far; best = own; } if (far < 2 * px) break;
    // (the best kept, and none more than a little off how the lids were marked: a corner may lie under skin no lid parts)
    own = structuredClone(own); const row = own[at], near = (v, from, most) => clamp(v, from - most, from + most); row[0][0] = near(row[0][0] - (0.4 * off[0]) / wide, first[0][0], 0.02); row[1][0] = near(row[1][0] + (0.4 * off[0]) / wide, first[1][0], 0.02); row[2] = near(row[2] + (0.8 * off[1]) / size, first[2], 0.4 * lens.r1); row[3] = near(row[3] + (0.8 * off[2]) / size, first[3], 0.4 * lens.r2);
  }
  return best;
}
const plusAll = (a, b) => (Array.isArray(a) ? a.map((v, i) => plusAll(v, b[i])) : a + b);
