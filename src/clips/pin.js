// Pins and space switching in a Clip, as animators hold a hand or foot (Blender's IK with a target, switched between
// spaces): a Two Bone IK node of the Clip's own, applied during a range marker and eased in before it and out after, its
// target where the limb's end was as the range starts, fixed in the Clip's own space (space 'clip'), in the world's, or
// held by a bone (space 'socket'). The world's is measured as if the Clip were placed at the origin. The marker keeps the range, so retiming, a Time Warp or applying it moves the
// node's range along. Switching space at a time splits the range there: the second part's node aims where the limb's end
// is then, measured in the new space, so the limb never pops. Bake keeps what the nodes do as frames.
import { Layer, duringWeight, uniqueName } from '../motion/stack.js';
import { naturalBend } from '../motion/layers/two-bone-ik.js';
import { CANONICAL_RIGHT } from '../motion/handedness.js';
import { fromCharacter, meanPose, toCharacter } from '../motion/kinematics.js';
import { qconj, qrot } from '../corpus/analysis.js';
import { uid } from '../core/uid.js';
import { LIMBS, bonesOf, limbSolved } from './clip-ik.js';
import { jointsOf } from './curve-edit.js';
import { bakeClip, compileClip } from './program.js';
import { Marker, isRange } from './markers.js';
import { playedTime } from './time-warp.js';

const BY = 'pin';
export const SPACE_NAMES = { clip: 'Clip', world: 'World', socket: 'Bone' };
const IDENTITY = [1, 0, 0, 0];
// a Clip's pins: its Two Bone IK nodes applied during a range, on `limb` when given
export const pinsOf = (clip, limb) => (clip.layers ?? []).filter((l) => l.kind === 'two-bone-ik' && l.during && (!limb || l.settings?.chain === limb));

// a body's pose at played time t: its parts' values as a frame of samples
function frameAt(program, t) {
  const k = program.layout.kinds.get('body'), { V, c } = program.evaluate(t).get('body');
  return { parts: k.parts, values: k.parts.flatMap((_, o) => {
    const size = k.types[o].size, v = Array.from(V.subarray(k.at[o], k.at[o] + size)), l = size === 4 ? Math.hypot(...v) : c[o];
    return c[o] > 1e-6 ? v.map((x) => x / l) : size === 4 ? IDENTITY : v.map(() => 0);
  }) };
}
// where a part's values lie in a frame of samples (the root 3 values, every bone 4)
const offsetOf = (parts, part) => parts.slice(0, parts.indexOf(part)).reduce((a, p) => a + (p === 'root' ? 3 : 4), 0);

// a pin's target in the Clip's space for a pose, as the node measures it
export function targetIn({ space, target, socket }, pose, skeleton) {
  if (space !== 'socket') return [...target];
  const b = skeleton.names.indexOf(socket), local = qrot(qconj(Array.from(meanPose(skeleton).turned[b])), fromCharacter([0, 0, 0], target, 0, CANONICAL_RIGHT));
  return qrot(pose.rot[b], local).map((v, e) => v + pose.at[b][e]);
}
// the target that puts a pin on `point` for a pose, measured in a space
export function targetFor(space, socket, point, pose, skeleton) {
  if (space !== 'socket') return [...point];
  const b = skeleton.names.indexOf(socket), local = qrot(qconj(pose.rot[b]), point.map((v, e) => v - pose.at[b][e]));
  return Array.from(toCharacter([0, 0, 0], qrot(Array.from(meanPose(skeleton).turned[b]), local), 0, CANONICAL_RIGHT));
}

// a frame of samples with the Clip's pins applied at played time t (ranges: its range markers, played, by id)
function pinnedFrame(frame, pins, ranges, t, skeleton) {
  let values = frame.values;
  for (const l of pins) {
    const range = ranges[l.during.marker], w = l.enabled !== false && range ? (l.weight ?? 1) * duringWeight(range, l.during.ease, t) : 0; if (!w) continue;
    const names = bonesOf(l.settings.chain), joints = names.map((n) => skeleton.names.indexOf(n)), pose = jointsOf(frame, values, skeleton);
    const end = pose.at[joints[2]], aim = targetIn(l.settings, pose, skeleton), goal = end.map((v, e) => v + (aim[e] - v) * w);
    const solved = limbSolved(pose, joints, (b) => skeleton.parents[b], goal, naturalBend(l.settings.chain), l.settings.keep); if (!solved) continue;
    values = [...values];
    names.forEach((n, i) => { const at = offsetOf(frame.parts, n); if (frame.parts.includes(n)) values.splice(at, 4, ...solved['abc'[i]]); });
  }
  return { ...frame, values };
}
const rangesOf = (clip) => Object.fromEntries((clip.markers ?? []).filter(isRange).map((m) => [m.id, [playedTime(clip, m.at), playedTime(clip, m.end)]]));
// the Clip's pose at its played time t with its pins applied ({ at, rot } a joint, in its space)
export function pinnedPose(clip, resolve, t, skeleton, pins = pinsOf(clip)) {
  const frame = pinnedFrame(frameAt(compileClip(clip, resolve), t), pins, rangesOf(clip), t, skeleton);
  return jointsOf(frame, frame.values, skeleton);
}
const endOf = (pose, limb, skeleton) => pose.at[skeleton.names.indexOf(bonesOf(limb).at(-1))];

// a Clip with `limb` pinned over the content range [a, b], or during the range marker `marker`: the limb's end held where
// it is as the range starts, fixed in the Clip's own space
export function pinned(clip, resolve, limb, { range, marker }, skeleton) {
  const mark = marker ? clip.markers.find((m) => m.id === marker) : Marker.parse({ id: uid(), name: `${LIMBS[limb]} Pin`, at: range[0], end: range[1], source: 'computed', by: BY });
  const markers = marker ? clip.markers : [...(clip.markers ?? []), mark];
  const at = endOf(pinnedPose({ ...clip, markers }, resolve, playedTime(clip, mark.at), skeleton), limb, skeleton);
  const layer = Layer.parse({ kind: 'two-bone-ik', name: uniqueName(clip.layers ?? [], `${LIMBS[limb]} Pin`), during: { marker: mark.id },
    settings: { chain: limb, space: 'clip', target: at, pole: [0, 0, 0], keep: limb.endsWith('_leg') } });
  return { ...clip, markers, layers: [...(clip.layers ?? []), layer] };
}
// a Clip with no pins on `limb`, and none of the markers pinning made for them
export function unpinned(clip, limb) {
  const gone = pinsOf(clip, limb), ids = new Set(gone.map((l) => l.during.marker));
  return { ...clip, layers: clip.layers.filter((l) => !gone.includes(l)), markers: (clip.markers ?? []).filter((m) => !(ids.has(m.id) && m.by === BY)) };
}
// a Clip whose pin on `limb` at content time t switches there to another space (`socket` a bone, the Clip's or the world): its range
// split at t, the rest a node aiming where the limb's end is at t, measured in the new space. `pop`: how far the limb's
// end would jump at t were the target kept as numbers rather than measured again (cm), and how far it does
export function spaceSwitched(clip, resolve, limb, t, { space, socket = 'Hips' }, skeleton) {
  const pin = pinsOf(clip, limb).find((l) => { const m = clip.markers.find((x) => x.id === l.during.marker); return m && m.at < t && t < m.end; });
  if (!pin) return null;
  const was = clip.markers.find((m) => m.id === pin.during.marker), T = playedTime(clip, t), pose = pinnedPose(clip, resolve, T, skeleton), at = endOf(pose, limb, skeleton);
  const mark = Marker.parse({ id: uid(), name: `${LIMBS[limb]} in ${space === 'socket' ? socket : SPACE_NAMES[space]}`, at: t, end: was.end, source: 'computed', by: BY });
  const settings = { ...pin.settings, space, socket }, layer = { ...pin, name: uniqueName(clip.layers, mark.name), during: { ...pin.during, marker: mark.id }, settings: { ...settings, target: targetFor(space, socket, at, pose, skeleton) } };
  const markers = [...clip.markers.map((m) => (m === was ? { ...m, end: t } : m)), mark], out = { ...clip, markers, layers: [...clip.layers, layer] };
  const popOf = (c) => Math.hypot(...endOf(pinnedPose(c, resolve, T, skeleton), limb, skeleton).map((v, e) => v - at[e])) * 100;
  const kept = { ...out, layers: [...clip.layers, { ...layer, settings: { ...settings, target: pin.settings.target } }] };
  return { clip: out, pop: { kept: popOf(kept), measured: popOf(out) } };
}
// a Clip baked at fps with its pins applied to its frames; its pins then muted, or with `clear` taken off (as Blender's
// Bake Action, Clear Constraints)
export function pinsBaked(clip, resolve, fps, skeleton, { clear = false, was = clip } = {}) {
  const baked = bakeClip(clip, resolve, fps, was), pins = pinsOf(clip), body = baked.data?.body; if (!pins.length || !body) return baked;
  const ranges = rangesOf(clip), stride = body.parts.reduce((a, p) => a + (p === 'root' ? 3 : 4), 0), n = body.values.length / stride;
  const values = Array.from({ length: n }, (_, f) => pinnedFrame({ parts: body.parts, values: body.values.slice(f * stride, (f + 1) * stride) }, pins, ranges, f / fps, skeleton).values).flat();
  const layers = clear ? clip.layers.filter((l) => !pins.includes(l)) : clip.layers.map((l) => (pins.includes(l) ? { ...l, enabled: false } : l));
  return { ...baked, data: { ...baked.data, body: { ...body, values } }, inputs: clip.inputs, layers };
}
