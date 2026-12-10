// Contacts: what a gesture reads as (a hand over the eyes, a finger on the lips, palms together), held on the Character
// before its skeleton's angles. Named targets on the body, and the face's whole mesh where the Face Landmarker sees it,
// found on the person from their landmarks and on a Character from its joints and a table of offsets. A hand is read
// against every one near it, in each one's own frame in hand lengths, and drawn onto the Character's body as it nears
// the person's: a field, so the hand touches where the person's does on any proportions and never snaps to a place.
import { add, sub, scale, dot, cross, mid, unit, basis, inBasis, fromBasis, smooth, torsoOf, hipsOf, chestOf, SIDES } from './solve.js';
import { CANONICAL, TRIANGLES as FACE_TRIANGLES } from '../clips/face-cage.js';

// each kind of target: its frame (across toward the body's left, up, behind), the way out of the body there, and where it
// lies on a Character: from the head joint in head heights (`head`), or from a body point in shoulder widths (`from`,
// `at`, on a person `person`, whose landmarks lie nearer the skin than joints); across is toward its own side for a sided
// kind. `reads`: what a distance to it counts, under 1 for what a gesture is read by (eyes, mouth); `tip`: touched by
// the index tip (a salute), `palm` by the palm (eyes covered), else either
const KINDS = {
  eye: { reads: 0.8, palm: true, frame: 'head', out: [0, 0, -1], head: [0.21, 0.35, -0.56], sided: true },
  brow: { tip: true, frame: 'head', out: [0, 0, -1], head: [0.2, 0.53, -0.53], sided: true },
  cheek: { palm: true, frame: 'head', out: [0.5, 0, -0.85], head: [0.28, 0.18, -0.44], sided: true },
  ear: { palm: true, frame: 'head', out: [1, 0, 0], head: [0.43, 0.4, 0], sided: true },
  mouth: { reads: 0.8, frame: 'head', out: [0, 0, -1], head: [0, 0.05, -0.56] },
  chin: { frame: 'head', out: [0, -0.5, -0.85], head: [0, -0.13, -0.46] },
  'back of head': { palm: true, frame: 'head', out: [0, 0, 1], head: [0, 0.45, 0.47] },
  chest: { palm: true, frame: 'torso', out: [0, 0, -1], from: 'chest', at: [0, -0.05, -0.33] },
  belly: { palm: true, frame: 'torso', out: [0, 0, -1], from: 'belly', at: [0, 0, -0.3] },
  shoulder: { palm: true, frame: 'torso', out: [0, 1, 0], from: 'Shoulder', at: [0.05, 0.15, 0], sided: true },
  hip: { palm: true, frame: 'hips', out: [1, 0, 0], from: 'Hip', at: [0.3, 0.2, 0], person: [0.28, 0.35, 0], sided: true },
  hand: { frame: 'torso', out: null, from: 'palm', at: [0, 0, 0], sided: true },
};
// every target by id ("right eye", "mouth"), its kind and side
export const TARGETS = Object.fromEntries(Object.entries(KINDS).flatMap(([kind, k]) => (k.sided ? SIDES.map((side) => [`${side.toLowerCase()} ${kind}`, { kind, side, ...k }]) : [[kind, { kind, ...k }]])));
const toSide = (v, side) => (side === 'Right' ? [-v[0], v[1], v[2]] : v);
// a target's way out of the body, in its frame
export const outOf = (t) => t.out && toSide(t.out, t.side);
// the targets a hand on `side` may touch: all but itself
export const targetsFor = (side) => Object.keys(TARGETS).filter((id) => id !== `${side.toLowerCase()} hand`);

// LEAVE, HOLD: hand lengths from the body over which a hand is not drawn to it at all, and under which fully; EASE: s
// its hold takes to come in or go at most; DEPTH: the share of the camera's depth a distance counts; POINTING: the
// share of its distance a pointing hand's tip counts; STANDOFF: hand lengths a palm and a fingertip lie off a surface
// they touch; TIP: hand lengths from a wrist to its index tip, the hand open
const LEAVE = 1.1, HOLD = 0.3, EASE = 0.15, DEPTH = 0.5, POINTING = 0.6, STANDOFF = [0.15, 0.05], TIP = 1.85;
// a head's height over its shoulders' width, for a Character with no bone at the top of its head
export const HEAD_HEIGHT = 0.5;

// the body point a target is measured from, by `from`
const bodyPoint = (j, from, side) => ({ chest: () => chestOf(j), belly: () => add(scale(mid(j.LeftShoulder, j.RightShoulder), 0.25), scale(mid(j.LeftHip, j.RightHip), 0.75)) })[from]?.() ?? j[`${side}${from}`];
// each target on a body: the head's from `head(t)`, the rest from its joints (j, by canonical name) and its palms
function pointsOf(j, palms, frames, width, head, person = false) {
  return Object.fromEntries(Object.entries(TARGETS).map(([id, t]) => [id, t.head ? head(t) : t.from === 'palm'
    ? palms[t.side] : add(bodyPoint(j, t.from, t.side), fromBasis(scale(toSide((person && t.person) || t.at, t.side), width), frames[t.frame]))]));
}
// a person's frames: the head's from the ears (up from the shoulders), the torso's and the hips'
export const personFrames = (j) => ({ head: basis(sub(j.LeftEar, j.RightEar), sub(mid(j.LeftEar, j.RightEar), mid(j.LeftShoulder, j.RightShoulder))), torso: torsoOf(j), hips: hipsOf(j) });
// a person's targets from their landmarks (j, by name; points in space or in the picture alike) and the Face
// Landmarker's points (f) where it runs, its whole mesh with them where given: what the face lacks is placed from the
// eyes, mouth and ears
export function personTargets(j, f, palms, frames, width) {
  const mouth = f?.MouthTop ? mid(f.MouthTop, f.MouthBottom) : mid(j.MouthLeft, j.MouthRight), eyes = mid(j.LeftEye, j.RightEye), ears = mid(j.LeftEar, j.RightEar);
  const eye = (side) => f?.[`${side}Eye`] ?? j[`${side}Eye`], below = sub(mouth, eyes);
  const face = { eye, brow: (side) => f?.[`${side}Brow`] ?? sub(eye(side), scale(below, 0.35)), ear: (side) => j[`${side}Ear`],
    cheek: (side) => f?.[`${side}Cheek`] ?? add(mid(eye(side), mouth), scale(sub(eye(side), eyes), 0.6)), mouth: () => mouth,
    chin: () => f?.Chin ?? add(mouth, scale(below, 0.6)), 'back of head': () => add(ears, scale(sub(ears, j.Nose), 0.9)) };
  const points = pointsOf(j, palms, frames, width, (t) => face[t.kind](t.side), true);
  f?.mesh?.slice(0, MESH_POINTS).forEach((q, i) => { points[meshId(i)] = q; });
  return points;
}
// a Character's targets from its joints (j: shoulders, hips and Head by canonical name), its palms, frames (with the
// head's) and sizes ({ width: shoulders', head: the head's height }), the face's mesh set on its eyes
export function characterTargets(j, palms, frames, { width, head }) {
  const points = pointsOf(j, palms, frames, width, (t) => add(j.Head, fromBasis(scale(toSide(t.head, t.side), head), frames.head)));
  return { ...points, ...meshOn([points['right eye'], points['left eye']], frames.head) };
}

// ---- the face as a surface: MediaPipe's mesh (its 468 points, no irises) in the head's frame (across, up, behind), in
// eye widths, each point's way out of the skin, and the named target it lies nearest (for words and markers)
const MESH_POINTS = 468, NAMED = { 'right eye': 468, 'left eye': 473, 'right brow': 105, 'left brow': 334, 'right cheek': 50, 'left cheek': 280, mouth: 13, chin: 152 };
const inHead = ([x, y, z]) => [x, y, -z], EYE_MIDS = [468, 473].map((i) => inHead(CANONICAL[i])), EYES_MID = mid(...EYE_MIDS), EYES_APART = Math.hypot(...sub(EYE_MIDS[1], EYE_MIDS[0]));
const MESH = CANONICAL.slice(0, MESH_POINTS).map(inHead);
const MESH_OUT = (() => {
  const n = MESH.map(() => [0, 0, 0]);
  for (const [a, b, c] of FACE_TRIANGLES) { const f = cross(sub(MESH[b], MESH[a]), sub(MESH[c], MESH[a])); for (const v of [a, b, c]) if (v < MESH_POINTS) n[v] = add(n[v], f); }
  const out = n.map((v) => unit(v) ?? [0, 0, -1]), flip = out.reduce((a, v) => a + v[2], 0) > 0 ? -1 : 1;
  return out.map((v) => scale(v, flip));
})();
const MESH_NAME = MESH.map((q) => Object.entries(NAMED).reduce((a, [id, i]) => { const d = Math.hypot(...sub(q, inHead(CANONICAL[i]))); return d < a[1] ? [id, d] : a; }, [null, Infinity])[0]);
const meshId = (i) => `face ${i}`, meshIndex = (id) => (id.startsWith('face ') ? +id.slice(5) : -1);
// the targets the mesh stands in for where a face is seen whole
const ON_MESH = new Set(['eye', 'brow', 'cheek', 'mouth', 'chin']);
// each anchor's frame and way out of the body in it: a named target's, or a mesh point's
const anchorFrame = (id) => (meshIndex(id) >= 0 ? 'head' : TARGETS[id].frame);
const anchorOut = (id) => { const i = meshIndex(id); return i >= 0 ? MESH_OUT[i] : outOf(TARGETS[id]); };
// the named target an anchor counts as
export const nameOf = (id) => { const i = meshIndex(id); return i >= 0 ? MESH_NAME[i] : id; };
// the mesh on a body whose eyes' middles are known (in the head's frame `head`)
const meshOn = (eyes, head) => {
  const apart = Math.hypot(...sub(eyes[1], eyes[0])) / EYES_APART, middle = mid(...eyes);
  return Object.fromEntries(MESH.map((q, i) => [meshId(i), add(middle, fromBasis(scale(sub(q, EYES_MID), apart), head))]));
};

// How a hand lies to the body it may touch, as a field over it (egocentric mapping): each of its ends (palm, and index
// tip where `ends` has it) read against every anchor near it (the named targets, the face's mesh points where `mesh` is
// given), its offset in the anchor's frame in hand lengths, weighted by inverse distance and fading out at LEAVE (keyed
// by id, so a frame eases into the next). `k`: how near the end is, none at LEAVE to all at HOLD; `ways`: the hand's
// way (fingers along, palm out) in each frame
const ANCHORS = 8, near = (far) => smooth(Math.max(0, Math.min(1, (LEAVE - far) / (LEAVE - HOLD))));
export function fieldOf(side, ends, way, points, frames, length, pointed = false, face = true) {
  if (!way) return null;
  const mesh = face && points[meshId(0)];
  const ids = [...targetsFor(side).filter((id) => (face || TARGETS[id].frame !== 'head') && !(mesh && ON_MESH.has(TARGETS[id].kind))),
    ...(mesh ? MESH.map((_, i) => meshId(i)) : [])];
  const fields = ends.map((e, tip) => {
    const all = ids.map((id) => {
      const offset = scale(inBasis(sub(e, points[id]), frames[anchorFrame(id)]), 1 / length);
      const far = Math.hypot(offset[0], offset[1], offset[2] * DEPTH) * (TARGETS[id]?.reads ?? 1) * (tip && pointed ? POINTING : 1);
      return { id, offset, far, w: near(far) * Math.max(far, 0.05) ** -4 };
    }).filter((a) => a.w > 0).sort((a, b) => b.w - a.w);
    // (the nearest ANCHORS, each less the next one's weight, so one leaving them has none left as it goes)
    const floor = all[ANCHORS]?.w ?? 0, read = all.slice(0, ANCHORS).map((a) => ({ ...a, w: a.w - floor })).filter((a) => a.w > 0);
    const sum = read.reduce((a, r) => a + r.w, 0);
    return { tip, k: read.length ? near(read[0].far) : 0, first: read[0]?.id, anchors: Object.fromEntries(read.map(({ id, w, offset }) => [id, { w: w / sum, offset }])) };
  });
  const top = fields.reduce((a, b) => (b.k > a.k ? b : a)); if (!(top.k > 0)) return null;
  const frameNames = new Set(fields.flatMap((f) => Object.keys(f.anchors).map(anchorFrame)));
  return { k: top.k, id: nameOf(top.first), ends: fields, ways: Object.fromEntries([...frameNames].map((n) => [n, { along: inBasis(way.along, frames[n]), palm: inBasis(way.palm, frames[n]) }])) };
}
// a hand's hold (`c`: { weight, field }) a frame on: its weight eased toward how near the hand is (`field.k`, never
// jumping), its field kept as last read while the hand is lost, so it eases out where it was
export function follow(c = { weight: 0, field: null, id: null }, field, dt) {
  if (field) Object.assign(c, { field, id: field.id });
  const goal = field?.k ?? 0, most = dt / EASE;
  c.weight = Math.max(0, Math.min(1, c.weight + Math.max(-most, Math.min(most, goal - c.weight))));
  if (c.weight <= 0 && !field) Object.assign(c, { field: null, id: null });
  return c;
}
// where a hand held by its field goes on a Character (its targets, frames and hand length): each end the weighted sum of
// its anchors' places, each anchor's offset kept along its skin, and out of it as the person's is until near, then
// closing to STANDOFF so the hand touches where the person's does; palms on each other meet in their middle. { ends: [{ end, tip, k }], along, palm }
// (how far out of the skin: as the person holds it, closing to `standoff` within HOLD of it, never into it)
const outFrom = (d, standoff) => standoff + Math.max(0, d - standoff) * smooth(Math.max(0, Math.min(1, (d - HOLD) / (LEAVE - HOLD))));
export function heldOn(field, points, frames, length, both = false) {
  const placeOf = (id) => (both && TARGETS[id]?.kind === 'hand' ? mid(points[id], points[`${TARGETS[id].side === 'Right' ? 'left' : 'right'} hand`]) : points[id]);
  let along = [0, 0, 0], palm = [0, 0, 0];
  const ends = field.ends.map(({ tip, k, anchors }) => {
    const sum = Object.values(anchors).reduce((a, x) => a + x.w, 0) || 1;
    const end = Object.entries(anchors).reduce((at, [id, { w: share, offset }]) => {
      const w = share / sum;
      const n = anchorOut(id), frame = frames[anchorFrame(id)], kept = n ? add(sub(offset, scale(n, dot(offset, n))), scale(n, outFrom(dot(offset, n), STANDOFF[tip] * (both ? 0.5 : 1)))) : offset;
      const way = field.ways[anchorFrame(id)];
      along = add(along, scale(fromBasis(way.along, frame), w * k)); palm = add(palm, scale(fromBasis(way.palm, frame), w * k));
      return add(at, scale(add(placeOf(id), fromBasis(scale(kept, length), frame)), w));
    }, [0, 0, 0]);
    return { end, tip, k };
  });
  return { ends, along: unit(along), palm: unit(palm) };
}
// the wrist a held hand's ends ask for, each end's as far as it is near (`endAt(end, tip)`: the wrist for an end there)
export const wristOf = (on, endAt) => { const sum = on.ends.reduce((a, e) => a + e.k, 0) || 1; return on.ends.reduce((w, e) => add(w, scale(endAt(e.end, e.tip), e.k / sum)), [0, 0, 0]); };
// whether a hand points: its index out straight, its middle finger curled (points about the hand's middle, `length` its)
export const pointing = (p, length) => Math.hypot(...sub(p[8], p[0])) > 1.6 * length && Math.hypot(...sub(p[12], p[0])) < 1.3 * length;
// a hand's end (palm or index tip) from its wrist along its fingers, an open hand's
export const endFrom = (tip, along, length) => scale(along, length * (tip ? TIP : 0.5));
// a contact's words: "right hand: right eye"
export const said = (side, id) => `${side.toLowerCase()} hand: ${id}`;
