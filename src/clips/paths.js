// Motion Curves, an option of the Onion Skins on each 3D Viewport instance: where the Clips playing on each onion track move the Character's joints
// over the span its ghosts cover. A view of the graph's readouts (the Clip time and space each frame played, kept with
// it: played.js) and of the Clip's source evaluated through its format (formats.js): nothing here feeds the runtime but
// commands. Each curve passes through its joint as that track holds it, at the very time in the Clip that frame played,
// turned with its facing. Every Clip a clip layer plays then shows, in any format, the most active near the playhead
// first: joints (default), channels (each at the joint it moves most, the others held), or the joint selected. A track
// no such Clip plays on shows its joints as the timeline kept them, to look at only.
// A Clip's curve is built once through the whole Clip, in its own space: sampled between frames, cut into dashes of
// equal time (long dashes fast, short ones slow), a tube or ribbon thinner where the joint is faster. Each frame it is
// only turned and shifted onto the Character and shaded about the Clip's exact time, so it moves on as smoothly as the
// Character does. Styles: a tube or a ribbon framed by the twist axis, so it turns as the joint twists (a light stripe
// along the tube shows it), or lines with twist ticks. Shades follow the ghosts', toned by the track.
// Editing is in four parts, each its own module: this view (curves, their control points, handles and twist ring, the
// brush's ring and weights, and the gestures on them, from a curve or the body), the brush (proportional.js: which
// joints an edit reaches and how much over time), the tools (curve-tools.js: a gesture made into a Field, the joints'
// moves over time) and the model (curve-edit.js: a Field solved into the channels that move the joints, kept in the
// Clip's format).
// The curves follow a gesture as its draft; confirmed, it is one undoable change, and the timeline replays from the
// frame before the playhead under it, the pose and ghosts with it.
import { state, run } from '@/aya.js';
import { addModal, modals, pointer } from '@/ui/input/events.js';
import { isMouse } from '@/ui/input/keys.js';
import { typedChar } from '@/ui/input/drag.js';
import { overlays, shown, ONION_SHADING } from '@/playground/overlays.js';
import { frameOf } from '@/playground/character.js';
import { joint, jointOf } from '@/playground/composition.js';
import { skinOf } from '@/playground/skin.js';
import { field } from '@/timeline/frame.js';
import { trackViews, palette, shading, toneOf } from '@/playground/onion.js';
import { ghostShade, toned, weight, mix } from '@/playground/ghost-shade.js';
import { viewHere } from '@/viewport/instances.js';
import { qrot } from '@/corpus/analysis.js';
import { toEngine } from '@/motion/handedness.js';
import { worldPose } from '@/motion/runtimes/pipeline.js';
import { clipAt, draft, resolver } from './library.js';
import { clipLength, spanOf, stripEnd } from './graph.js';
import { PREVIEW, preview } from './preview.js';
import { playedAt } from './played.js';
import { formatOf, withEdits, editsOf, keyPose, channelAt } from './formats.js';
import { settled as warpsSettled } from './fcurve.js';
import { limitOf } from './reduce.js';
import { shownKeys } from './curves.js';
import { chainOf, hingesLeant, jointsOf, leading, solverFor, fieldSolve } from './curve-edit.js';
import { bonesAt, poseMode, pick as pickBone } from './pose-mode.js';
import { componentChosen } from './motion-components.js';
import { ikLimbs, limbEndedBy, targetAt, targetMoved } from './clip-ik.js';
import { clipEditor } from './editor.js';
import { fromEngine } from '@/motion/handedness.js';
import { fall, grown, keyTolerance, resized, toolSettings } from './tool-settings.js';
import { TOOLS, BRUSHES } from './curve-tools.js';
import { brushOf, placesOf, settingsOf, showReach, brushShown, heatOf } from './proportional.js';

const B = () => window.BABYLON;
const TICK = 0.03, TICK_EVERY = 3, SIDES = 10, STRIPE = 0.6, REACH = 12;
// the brush editing a Clip's body (its edits drafted in library.js draft), and the step that refines it each frame
// (FINISH: the most steps a kept gesture's solve takes as it ends)
const FINISH = 40;
let reach = null, refining = null;
// (a curve's weight in time, by frame: the drag's on it, or with Temporal Editing the brush's hovered on it; none
// elsewhere. Each has `made`, so the curve is painted again when it changes)
let previewed = null;
function reachOn(c, pick) {
  if (reach) { const w = reach.key === c.key && reach.brush.weightOf(c.joint); return w && Object.assign(w, { made: reach.made }); }
  const { brush } = pick;
  if (!toolSettings.temporal || !brush || brush.key !== c.key || brush.joint !== c.joint || brush.f == null) return null;
  const look = `${brush.f} ${toolSettings.temporalSize} ${toolSettings.temporalFalloff} ${toolSettings.temporalAlongPath}`;
  if (previewed?.look !== look || previewed.c !== c) previewed = { c, look, w: Object.assign(timeReach(c, brush.f), { made: `hover ${look}` }) };
  return previewed.w;
}
// (Temporal Editing's weight from frame f along a curve: by Time Size in seconds, or in metres along its path)
function timeReach(c, f) {
  const fps = c.data.fps, { temporalSize: size, temporalFalloff: falloff } = toolSettings;
  if (!toolSettings.temporalAlongPath) return (x) => fall(falloff, Math.abs(x - f) / fps / size);
  const along = [0]; for (let i = 1; i < c.local.length; i++) along.push(along[i - 1] + Math.hypot(...sub(c.local[i], c.local[i - 1])));
  const s = (x) => along[Math.max(0, Math.min(along.length - 1, Math.round(x - c.from)))];
  return (x) => fall(falloff, Math.abs(s(x) - s(f)) / size);
}

// a Clip's body in any format (formats.js), and the same with a drag's edits in place of its own
// (a Clip played by key, or the Clip editor's preview, by the path it shows)
const pathOf = (key) => (key === PREVIEW ? preview.clip : `clips["${key}"]`);
// keys data with the bones given keyed where it has no curves for them, each as it shows at frame f, so an edit can turn
// them (as Blender adds a bone's F-curves); and the bones so added dropped again where an edit left them as they were
function withBonesKeyed(data, bones, f, skeleton) {
  if (formatOf(data).id !== 'keys') return data;
  const parts = [...new Set(bones)], missing = parts.filter((p) => !data.fcurves.some((c) => c.part === p)), rest = (p) => (p === 'root' ? [0, 0, 0] : [1, 0, 0, 0]);
  // (as Blender's auto keying: a part keyed elsewhere is keyed here too, as it plays, so the edit lands on this frame)
  const unkeyedHere = parts.filter((p) => !missing.includes(p) && data.fcurves.some((c) => c.part === p && !c.keys.some((k) => Math.abs(k.t * data.fps - f) < 0.5)));
  if (unkeyedHere.length) data = keyPose(data, f / data.fps, Object.fromEntries(unkeyedHere.map((p) => [p, rest(p).map((_, e) => channelAt(data, `${p}[${e}]`, f))])));
  // (an unkeyed root keys where the body stands, its hips at their height)
  const shown = (p) => (p === 'root' ? skeleton.base?.root ?? rest(p) : data.parts.includes(p) ? rest(p) : skeleton.base?.q[skeleton.names.indexOf(p)] ?? rest(p));
  return missing.length ? keyPose(data, f / data.fps, Object.fromEntries(missing.map((p) => [p, Array.from(shown(p))]))) : data;
}
const still = (c) => c.keys.every((k) => Math.abs(k.v - c.keys[0].v) < 1e-9) && !c.warp?.v.some((v) => Math.abs(v) > 1e-9);
const unchangedDropped = (data, added) => (added.length ? { ...data, fcurves: data.fcurves.filter((c) => !added.includes(c.part) || !data.fcurves.filter((o) => o.part === c.part).every(still)) } : data);
const storedBody = (key) => { const d = pathOf(key) && clipAt(state.value, pathOf(key), true)?.data?.body; return d && formatOf(d) ? d : null; };
// the Clips with a body that a Clip plays at a time: itself, or the strips under that time, followed down by key
// ({ clip, at, weight }, at in each one's own time)
function keptUnder(key, at, weight, resolve, depth = 0) {
  if (storedBody(key)) return [{ clip: key, at, weight }];
  const clip = pathOf(key) && clipAt(state.value, pathOf(key)); if (!clip || depth > 8) return [];
  return clip.tracks.filter((t) => !t.mute).flatMap((t) => t.strips.filter((st) => !st.mute && typeof st.clip === 'string').flatMap((st) => {
    const length = clipLength(resolve(st.clip) ?? { tracks: [] }, resolve), span = spanOf(st, length);
    if (at < st.start || at >= stripEnd(st, length) || span <= 0) return [];
    return keptUnder(st.clip, st.from + (((at - st.start) * st.speed) % span), weight * st.weight, resolve, depth + 1);
  }));
}
const drafted = (key, d, kind = 'body') => (draft.value?.path === pathOf(key) && draft.value.kind === kind ? withEdits(d, draft.value.edits) : d);
const lengthOf = (data) => formatOf(data).frames(data);

const spread = (points) => { const m = [0, 1, 2].map((e) => points.reduce((a, p) => a + p[e], 0) / points.length); return points.reduce((a, p) => a + p.reduce((s, v, e) => s + (v - m[e]) ** 2, 0), 0); };

// The curves of one Clip over its whole length: [{ key, joint, channel?, values(f), score }], ranked by how much they
// move over it, so the ones shown stay the same as it plays. A channel's curve holds the others at their means.
function curvesOf(key, data, skeleton) {
  const format = formatOf(data), all = (f) => format.valuesAt(data, f, null), frames = Array.from({ length: lengthOf(data) }, (_, f) => f);
  if (overlays.onionCurvesOf === 'selected') return joint.bone >= 0 ? [{ key, joint: joint.bone, values: all, score: 1 }] : [];
  if (overlays.onionCurvesOf === 'channels') {
    const channels = format.channels(data), held = Object.fromEntries(channels.map((c) => [c.id, c.curve.reduce((a, v) => a + v, 0) / c.curve.length]));
    return channels.map((c, k) => {
      const values = (f) => format.valuesAt(data, f, { ...held, [c.id]: c.curve[f] });
      return { key, channel: c.id, colour: k, values, score: c.curve.reduce((a, v) => a + (v - held[c.id]) ** 2, 0) };
    }).sort((a, b) => b.score - a.score).slice(0, overlays.onionCurvesCount).map((x) => ({ ...x, joint: mostMoved(data, skeleton, x.values, frames) }));
  }
  // (the joints whose place, the hips' taken off, varies most)
  const poses = frames.map((f) => jointsOf(data, all(f), skeleton).at);
  return skeleton.names.map((_, b) => ({ key, joint: b, values: all, score: b ? spread(poses.map((js) => js[b].map((v, e) => v - js[0][e]))) : 0 }));
}
function mostMoved(data, skeleton, values, frames) {
  const poses = frames.map((f) => jointsOf(data, values(f), skeleton).at);
  return skeleton.names.map((_, b) => [b ? spread(poses.map((js) => js[b])) : 0, b]).reduce((a, b) => (b[0] > a[0] ? b : a))[1];
}

// ---- small vector sums
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), scale = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(...a); return n > 1e-9 ? scale(a, 1 / n) : null; };

// ---- the curves of every track. A Clip's curve is its joint's path through the whole Clip, kept in the Clip's own space
// (local, localAcross) and placed each frame by one turn and shift (placing), its shade following the Clip's exact time:
// nothing is built again as it plays. A track no Clip with a body plays on keeps its joints as the timeline kept
// them (points, across, shade), in the world.
const rgbOf = (token) => window.BABYLON.Color3.FromHexString(getComputedStyle(document.documentElement).getPropertyValue(token).trim().slice(0, 7)).asArray();
// the Clips with a body a track plays at frame s: [{ clip, at, weight }]
// (each with the space of the Clip the track plays, a strip's as its Clip's)
const clipsOn = (h, s, resolve) => playedAt(h, s).filter((p) => p.weight > 0).flatMap((p) => keptUnder(p.clip, p.at, p.weight, resolve).map((q) => ({ ...q, space: p.space }))).filter((p) => p.weight > 0 && storedBody(p.clip));
function gathered(view, skeleton) {
  const resolve = resolver(state.value);
  return trackViews(view).flatMap(({ track, h, s }) => {
    const ofClips = clipsOn(h, s, resolve).flatMap(({ clip }) => {
      const stored = storedBody(clip), data = drafted(clip, stored);
      return curvesOf(clip, data, skeleton).map((c) => ({ ...c, data, stored, track, from: 0, to: lengthOf(data) - 1 }));
    });
    const chosen = ofClips.length ? ofClips : kept(h, s, skeleton, view.layout(), track);
    return chosen.sort((a, b) => b.score - a.score).slice(0, overlays.onionCurvesCount);
  }).map((c, i) => (c.points ? keptShaded(c, i) : inClip(c, i, skeleton)));
}
// (a joint's bone at each frame, its twist axis: to its first child, or from its parent for an end)
function boneOf(skeleton, joint) {
  const child = skeleton.parents.indexOf(joint), parent = skeleton.parents[joint];
  return (at) => unit(child >= 0 ? sub(at[child], at[joint]) : parent >= 0 ? sub(at[joint], at[parent]) : [0, 1, 0]) ?? [0, 1, 0];
}
function inClip(c, i, skeleton) {
  const local = [], localAcross = [], localAxes = [], localTwist = [], bone = boneOf(skeleton, c.joint);
  for (let f = c.from; f <= c.to; f++) {
    const p = jointsOf(c.data, c.values(f), skeleton), axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => qrot(p.rot[c.joint], e));
    local.push(p.at[c.joint]); localAcross.push(axes[0]); localAxes.push(axes); localTwist.push(bone(p.at));
  }
  return { ...c, id: curveId(c), hips: skeleton.hips ?? [0, 0, 0], local, localAcross, localAxes, localTwist, own: rgbOf(`--series-${((c.colour ?? i) % 8) + 1}`), tone: toneOf(c.track.tone), colours: palette(), settings: shading() };
}
const curveId = (c) => `${c.key}|${c.track.id}|${c.joint}|${c.channel ?? ''}`;
// where a Clip's curve is now: the Clip's time the frame shown played (a fractional frame) and its space, as the Clip
// layer kept it (runtime.js, clip.js): the Character's root at that layer, the Clip's own root then and the turn its
// facing took off. A point of the Clip goes where the runtime puts it: its offset from that root, less that turn,
// turned to the Character's heading from its root, shifted as the model draws the hips. Null when the track plays it no more.
function placing(c, { h, s }, resolve) {
  const p = clipsOn(h, s, resolve).find((q) => q.clip === c.key), space = p?.space;
  if (!space?.root) return null;
  const { root: { at: [x, y, z], heading: H }, from, off } = space, [co, so, cH, sH] = [Math.cos(off), Math.sin(off), Math.cos(H), Math.sin(H)];
  // (a move in the Clip, less its facing's turn, turned to the heading: side x and forward z, as runtime.js placeAlone)
  // (in the runtime's hand, then the engine's, as the Timeline keeps the joints)
  const turned = ([dx, dy, dz]) => { const [a, b] = [co * dx - so * dz, so * dx + co * dz]; return [b * sH + a * cH, dy, b * cH - a * sH]; };
  const at = turned([-from[0], 0, -from[1]]), linear = (v) => toEngine(turned(v));
  c.lift ??= [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => dot(linear(e), c.hips));
  const apply = (q) => toEngine(add([x + at[0], y, z + at[2]], turned(add(q, c.lift))));
  const M = B().Matrix.FromValues(...linear([1, 0, 0]), 0, ...linear([0, 1, 0]), 0, ...linear([0, 0, 1]), 0, ...apply([0, 0, 0]), 1);
  return { exact: Math.max(0, Math.min(lengthOf(c.stored) - 1, p.at * c.data.fps)), linear, apply, M };
}
// a Clip's curve's shade at each frame about its exact time, null where it is clear (past the ghosts' span); in the
// ghosts' colours the past turns into the future over a ghosts' step about the frame shown, so no frame changes at once
function shadesAt(c, exact) {
  const span = [overlays.onionBefore, overlays.onionAfter].map((k) => Math.max(1, k * overlays.onionEvery * c.data.fps)), own = toned(c.own, c.tone);
  const step = Math.max(1, overlays.onionEvery * c.data.fps), sideOf = (side, d) => ghostShade({ side, d, tone: c.tone }, c.colours, c.settings).colour;
  return c.local.map((_, i) => {
    const x = c.from + i - exact, d = Math.abs(x) / span[x < 0 ? 0 : 1], u = Math.max(0, Math.min(1, 0.5 + x / step));
    return d >= 1 ? null : { colour: overlays.onionCurveColour === 'ghosts' ? mix(sideOf(-1, d), sideOf(1, d), u * u * (3 - 2 * u)) : own, alpha: fading(d, c.settings) };
  });
}

// a Character's skeleton based on its pose now: each bone's local turn (w x y z) and the hips over the ground under them,
// in its model's proportions as the retarget draws it: each bone's offset as the model draws it, taken back through its
// parent's turn, and `hips`, where the model draws the hips from where the motion has them (in the world, taken into each
// Clip's own space as its curve is first placed)
function posedOn(p) {
  const { skeleton } = p.model, r = p.pose, root = skeleton.parents.indexOf(-1), hips = p.joints?.[root];
  if (!r || !hips) return skeleton;
  const drawn = p.drawn ?? p.joints, { rotations } = worldPose(skeleton, r, hips, p.heading);
  const back = ([x, y, z, w], v) => qrot([w, -x, -y, -z], v);
  const rest = skeleton.rest.map((o, b) => (b === root ? o : toEngine(back(rotations[skeleton.parents[b]], sub(drawn[b], drawn[skeleton.parents[b]])))));
  return { ...skeleton, rest, hips: sub(drawn[root], hips), base: { root: [0, hips[1] - (p.world.ground(hips[0], hips[2]) ?? 0), 0], q: skeleton.names.map((_, b) => [r[4 * b + 3], r[4 * b], r[4 * b + 1], r[4 * b + 2]]) } };
}
// ---- a track's joints as the timeline kept them, over the span its ghosts cover: [{ joint, points, across, now, score }]
// (a frame's rot is the Character's local pose, x y z w: chained up the skeleton and turned by its heading, a joint's
// world turn, whose across axis shows its twist)
const qmulXyzw = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const rotateXyzw = ([x, y, z, w], v) => { const t = scale(cross([x, y, z], v), 2); return add(add(v, scale(t, w)), cross([x, y, z], t)); };
function kept(h, s, skeleton, layout, track) {
  const t = h.time(s), first = h.frameAt(t - overlays.onionBefore * overlays.onionEvery), last = h.frameAt(t + overlays.onionAfter * overlays.onionEvery);
  const frames = []; for (let k = first; k <= last; k++) frames.push(k);
  const { names, parents } = skeleton, n = names.length;
  const sample = frames.map((k) => {
    const pose = h.pose(k), j = field(layout, pose, 'joints'), r = field(layout, pose, 'rot'), heading = field(layout, pose, 'heading')[0];
    const world = []; const up = [0, Math.sin(heading / 2), 0, Math.cos(heading / 2)];
    for (let b = 0; b < n; b++) { const local = [r[4 * b], r[4 * b + 1], r[4 * b + 2], r[4 * b + 3]]; world[b] = qmulXyzw(parents[b] >= 0 ? world[parents[b]] : up, local); }
    return { at: names.map((_, b) => [j[3 * b], j[3 * b + 1], j[3 * b + 2]]), across: world.map((q) => rotateXyzw(q, [1, 0, 0])), side: Math.sign(k - s), d: Math.abs(k - s) / Math.max(1, k < s ? s - first : last - s) };
  });
  const fps = last > first ? (last - first) / Math.max(1e-6, h.time(last) - h.time(first)) : 60;
  return names.map((_, b) => ({ joint: b, track, now: s - first, from: first, fps, points: sample.map((f) => f.at[b]), across: sample.map((f) => f.across[b]), sides: sample.map((f) => [f.side, f.d]),
    score: overlays.onionCurvesOf === 'selected' ? +(b === joint.bone) : b ? spread(sample.map((f) => sub(f.at[b], f.at[0]))) : 0 })).filter((c) => c.score > 0);
}
function keptShaded(c, i) {
  const own = rgbOf(`--series-${(i % 8) + 1}`), tone = toneOf(c.track.tone), colours = palette(), settings = shading();
  const shade = c.sides.map(([side, d]) => { const g = ghostShade({ side: side || -1, d, tone }, colours, settings); return { colour: overlays.onionCurveColour === 'ghosts' ? g.colour : toned(own, tone), alpha: fading(d, settings) }; });
  return { ...c, shade, handle: c.points[c.now], handleColour: shade[c.now].colour, readOnly: true };
}
// (a curve's alpha at a distance from the frame shown, 0 there to 1 at its end: whole at the joint, clear at its ends by
// the ghosts' falloff, so a curve has no edge where it starts or stops)
const fading = (d, { falloff }) => weight(falloff, d);

// ---- a curve in time: sampled between its frames (Catmull-Rom), cut into dashes of equal time (Dash Every frames, a
// dash then a gap, on whole steps of the Clip's frames so they stay put as it plays), each sample with the joint's speed
// there. Built once with the curve: each frame only shades it.
const SUB = 4;
const lerp = (a, b, u) => a.map((v, e) => v + (b[e] - v) * u);
function splineAt(points, x) {
  const n = points.length - 1, i = Math.max(0, Math.min(n - 1, Math.floor(x))), u = x - i, p = (k) => points[Math.max(0, Math.min(n, k))];
  const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)], u2 = u * u, u3 = u2 * u;
  return p1.map((_, e) => 0.5 * (2 * p1[e] + (p2[e] - p0[e]) * u + (2 * p0[e] - 5 * p1[e] + 4 * p2[e] - p3[e]) * u2 + (3 * p1[e] - p0[e] - 3 * p2[e] + p3[e]) * u3));
}
// (each frame's speed in m/s, eased over its neighbours so a tube's width has no ripple)
function speedsOf(points, fps) {
  const raw = points.map((_, i) => { const a = Math.max(0, i - 1), b = Math.min(points.length - 1, i + 1); return (Math.hypot(...sub(points[b], points[a])) * fps) / Math.max(1, b - a); });
  return raw.map((_, i) => [-2, -1, 0, 1, 2].reduce((s, k) => s + raw[Math.max(0, Math.min(raw.length - 1, i + k))] * (3 - Math.abs(k)), 0) / 9);
}
// runs of samples { x: frames from the first, at, across, speed }: one run, or one a dash
function samplesOf({ points, across, fps, from = 0 }) {
  if (points.length < 2) return [];
  const last = points.length - 1, speeds = speedsOf(points, fps), every = overlays.onionCurveDash;
  const sample = (x) => { const i = Math.min(last - 1, Math.floor(x)), u = x - i; return { x, at: splineAt(points, x), across: lerp(across[i], across[i + 1], u), speed: speeds[i] + (speeds[i + 1] - speeds[i]) * u }; };
  const run = (a, b) => { const xs = [a]; for (let x = Math.floor(a * SUB + 1) / SUB; x < b; x += 1 / SUB) xs.push(x); xs.push(b); return xs.map(sample); };
  if (!every) return [run(0, last)];
  const runs = [];
  for (let k = Math.floor(from / every) * every - from; k < last; k += every) { const a = Math.max(0, k), b = Math.min(last, k + every / 2); if (b > a) runs.push(run(a, b)); }
  return runs;
}
// (a tube's or ribbon's half width at a speed: thinner as it is faster, by Thin Fast; at REF m/s half way to its least)
const REF = 1;
const halfWidth = (speed) => (overlays.onionCurveWidth / 2) * (1 - (overlays.onionCurveThin * speed) / (speed + REF));

// ---- styles: each makes one curve's mesh from its runs, its colours painted after (paint): { mesh, of: each vertex's
// time in frames from the curve's first, light }
// (each sample's frame: along the curve, its twist axis made square to that, and their cross)
const framesOf = (run) => run.map(({ across }, i) => {
  const t = unit(sub(run[Math.min(run.length - 1, i + 1)].at, run[Math.max(0, i - 1)].at)) ?? [0, 1, 0];
  const n = unit(sub(across, scale(t, dot(across, t)))) ?? unit(cross(t, [0, 1, 0])) ?? [1, 0, 0];
  return [t, n, cross(t, n)];
});
function surface(scene, runs, ring, old) {
  const B = window.BABYLON, positions = [], normals = [], indices = [], of = [], light = [];
  for (const run of runs) {
    const frames = framesOf(run);
    run.forEach((s, i) => {
      const verts = ring(s, frames[i]), start = positions.length / 3, around = verts.length;
      verts.forEach((v) => { positions.push(...v.at); normals.push(...v.normal); of.push(s.x); light.push(v.light); });
      if (i) for (let k = 0; k < around - 1; k++) { const a = start - around + k, b = start + k; indices.push(a, b, a + 1, a + 1, b, b + 1); }
    });
  }
  if (!indices.length) return null;
  // (the same shape again, as a drag redraws it: its vertices set in place)
  if (old && !old.lines && old.mesh.getTotalVertices() === of.length && old.mesh.getTotalIndices() === indices.length) {
    old.mesh.updateVerticesData(B.VertexBuffer.PositionKind, positions); old.mesh.updateVerticesData(B.VertexBuffer.NormalKind, normals);
    return { mesh: old.mesh, of, light };
  }
  const mesh = new B.Mesh('motion curve', scene), data = new B.VertexData();
  Object.assign(data, { positions, normals, indices, colors: new Array(of.length * 4).fill(0) }); data.applyToMesh(mesh, true);
  return { mesh: Object.assign(mesh, { hasVertexAlpha: true }), of, light };
}
const STYLES = {
  // (a ring about each sample, its first side lit: the stripe turning with the twist)
  tube: (scene, runs, old) => surface(scene, runs, ({ at, speed }, [, n, b]) => Array.from({ length: SIDES + 1 }, (_, k) => {
    const th = (2 * Math.PI * k) / SIDES, normal = add(scale(n, Math.cos(th)), scale(b, Math.sin(th)));
    return { at: add(at, scale(normal, halfWidth(speed))), normal, light: k === 0 || k === SIDES ? STRIPE : 0 };
  }), old),
  ribbon: (scene, runs, old) => surface(scene, runs, ({ at, speed }, [, n, b]) => [-1, 1].map((e) => ({ at: add(at, scale(n, e * halfWidth(speed))), normal: b, light: 0 })), old),
  // (each run a line, a twist tick on every few whole frames inside one)
  lines: (scene, runs, old) => {
    if (!runs.length) return null;
    const B = window.BABYLON, lines = runs.map((r) => r.map((s) => s.at)), of = runs.flatMap((r) => r.map((s) => s.x));
    for (const s of runs.flat()) if (Number.isInteger(s.x) && s.x % TICK_EVERY === 0) { lines.push([s.at, add(s.at, scale(s.across, TICK))]); of.push(s.x, s.x); }
    const clear = lines.map((l) => l.map(() => new B.Color4(0, 0, 0, 0))), shape = lines.map((l) => l.length).join();
    const instance = old?.lines === shape ? old.mesh : undefined;
    const mesh = B.MeshBuilder.CreateLineSystem('motion curve', { lines: lines.map((l) => l.map((p) => B.Vector3.FromArray(p))), colors: clear, useVertexAlpha: true, updatable: true, instance }, scene);
    return { mesh, of, light: of.map(() => 0), lines: shape };
  },
};
// (each vertex shaded between the frames about its time; a frame past the ghosts' span is clear)
function paint({ mesh, of, light }, shade, lift = 0) {
  const colors = new Float32Array(of.length * 4);
  of.forEach((x, v) => {
    const i = Math.floor(x), u = x - i, a = shade[i], b = shade[i + 1] ?? a; if (!a && !b) return;
    const colour = a && b ? lerp(a.colour, b.colour, u) : (a ?? b).colour, k = 1 - (1 - light[v]) * (1 - lift);
    colour.forEach((c, e) => { colors[4 * v + e] = c + (1 - c) * k; });
    colors[4 * v + 3] = (a?.alpha ?? 0) + ((b?.alpha ?? 0) - (a?.alpha ?? 0)) * u;
  });
  mesh.updateVerticesData(B().VertexBuffer.ColorKind, colors);
}
// (each frame's shade in the weight paint colours of its weight, while a brush reaches the curve)
const weighed = (shade, w, from) => shade.map((s, i) => s && { ...s, colour: heatOf(w(from + i)) });
// ---- control points, the curve's cage: its joint at the frame shown and at its Clip's keys in the span (the keys,
// authored or fitted, of the channels that move the joint most, a little apart), each with two handles: the curve's
// velocity there over a third of the time to the next point each way, as a key's handles are in time (formats.js keysOf)
const GAP = 0.12;
// (the channels that move a curve's joint, kept per stored Clip while it is)
const ranks = new WeakMap();
function leadingOf(c, skeleton) {
  const id = `${c.joint} ${c.channel} ${c.now}`, kept = ranks.get(c.stored) ?? ranks.set(c.stored, new Map()).get(c.stored);
  return kept.get(id) ?? kept.set(id, leading(c.stored, skeleton, c, c.now)).get(id);
}
// (and the frame chosen on the curve, a point of its own until another is chosen)
function controlsOf(c, skeleton, chosen) {
  const { data, from, lo, hi, now, points } = c, fps = data.fps, frames = [now];
  if (chosen != null && chosen >= lo && chosen <= hi && chosen !== now) frames.push(chosen);
  for (const k of leadingOf(c, skeleton)) for (const key of shownKeys(data, k)) {
    const f = Math.round(key.t * fps); if (f >= lo && f <= hi && frames.every((g) => Math.abs(g - f) >= GAP * fps)) frames.push(f);
  }
  frames.sort((a, b) => a - b);
  return frames.map((f, i) => {
    const j = f - from, a = Math.max(0, j - 1), b = Math.min(points.length - 1, j + 1), v = scale(sub(points[b], points[a]), fps / Math.max(1, b - a));
    const around = [frames[i - 1] ?? lo, frames[i + 1] ?? hi], spans = [[-1, (f - around[0]) / fps / 3], [1, (around[1] - f) / fps / 3]];
    return { f, at: points[j], axes: c.axes[j], twist: c.twist[j], now: f === now, around, arms: spans.filter(([, span]) => span > 0).map(([side, span]) => ({ side, span, at: add(points[j], scale(v, side * span)) })) };
  });
}

// ---- drawing the controls: a mark at each point (a sphere, or a cross for lines), and the handles of the point hovered
// and the one chosen: their arms, and a smaller mark at each end. What the pointer is over is lighter. The point chosen
// has a ring about its twist axis, kept the same size on screen (gizmo). The brush shows its Space Size as a ring facing the view.
const SIZES = { now: 2.2, key: 1.6, end: 1.2 }, RING = 48, LIFT = 0.45;
const lighter = (colour, k) => colour.map((v) => v + (1 - v) * k);
const coloured = (m, colour) => (m.setVerticesData(B().VertexBuffer.ColorKind, Array.from({ length: m.getTotalVertices() }, () => [...colour, 1]).flat()), m);
// (a unit circle on x and y, for the brush's rings)
const circle = () => Array.from({ length: RING + 1 }, (_, k) => new (B().Vector3)(Math.cos((2 * Math.PI * k) / RING), Math.sin((2 * Math.PI * k) / RING), 0));
// The controls are drawn on meshes made once and set in place as they change, so nothing is made or freed while the
// pointer moves: the points and handle ends as one sphere's instances, the handles' arms as one rod's, the twist ring,
// the Proportional Size ring facing the view, and the Temporal Editing ellipse about the stretch of curve it reaches.
function controlsOf3D(scene, layered) {
  const b = B(), instanced = (mesh) => Object.assign(layered(mesh), { renderingGroupId: 2, alwaysSelectAsActiveMesh: true, thinInstanceEnablePicking: false });
  const dots = instanced(b.MeshBuilder.CreateSphere('motion curve points', { diameter: 1, segments: 8 }, scene));
  const rods = instanced(b.MeshBuilder.CreateCylinder('motion curve handles', { height: 1, diameter: 1, tessellation: 6 }, scene));
  const twist = Object.assign(layered(b.MeshBuilder.CreateTorus('motion curve twist', { diameter: 2, thickness: 0.07, tessellation: RING }, scene)), { renderingGroupId: 2, rotationQuaternion: b.Quaternion.Identity() });
  const line = (name) => Object.assign(b.MeshBuilder.CreateLines(name, { points: circle(), colors: circle().map(() => new b.Color4(...rgbOf('--text-hi'), 0.9)), useVertexAlpha: true }, scene), { isPickable: false, layerMask: 1, renderingGroupId: 2 });
  const ring = Object.assign(line('motion curve brush'), { billboardMode: b.Mesh.BILLBOARDMODE_ALL }), ellipse = line('motion curve time');
  const all = [dots, rods, twist, ring, ellipse];
  all.forEach((m) => m.setEnabled(false));
  // (instances from [{ matrix, colour }], none hiding the mesh)
  const place = (mesh, items) => {
    mesh.setEnabled(items.length > 0); if (!items.length) return;
    const matrices = new Float32Array(16 * items.length), colours = new Float32Array(4 * items.length);
    items.forEach(({ matrix, colour }, i) => { matrix.copyToArray(matrices, 16 * i); colours.set([...colour, 1], 4 * i); });
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false); mesh.thinInstanceSetBuffer('color', colours, 4, false);
  };
  const dot = (at, size, colour) => ({ matrix: b.Matrix.Compose(new b.Vector3(size, size, size), b.Quaternion.Identity(), b.Vector3.FromArray(at)), colour });
  const rod = (from, to, radius, colour) => {
    const d = sub(to, from), length = Math.hypot(...d) || 1e-6, turn = new b.Quaternion();
    b.Quaternion.FromUnitVectorsToRef(b.Vector3.Up(), b.Vector3.FromArray(scale(d, 1 / length)), turn);
    return { matrix: b.Matrix.Compose(new b.Vector3(2 * radius, length, 2 * radius), turn, b.Vector3.FromArray(add(from, scale(d, 0.5)))), colour };
  };
  let tinted = '';
  return {
    // the points, handles and twist ring as they are now
    controls(controls, pick, width) {
      const chosen = rgbOf('--vertex-select'), arm = rgbOf('--text-hi'), size = (k) => Math.max(SIZES[k] * width, SIZES[k] / 100);
      const open = controls.filter((x) => x.id === pick.hover || x.id === pick.chosen), picked = controls.find((x) => x.id === pick.chosen);
      const marks = controls.map((x) => dot(x.p.at, size(x.p.now ? 'now' : 'key') * (x.id === pick.hover ? 1.25 : 1), x.id === pick.chosen ? chosen : x.id === pick.hover ? lighter(x.c.handleColour, LIFT) : x.c.handleColour));
      const ends = open.flatMap((x) => x.p.arms.map((a) => { const over = pick.arm === `${x.id}|${a.side}`; return dot(a.at, size('end') * (over ? 1.4 : 1), over ? chosen : arm); }));
      place(dots, [...marks, ...ends]);
      place(rods, open.flatMap((x) => x.p.arms.map((a) => rod(x.p.at, a.at, Math.max(0.25 * width, 0.002), arm))));
      const shows = !!picked && !BRUSHES.includes(overlays.onionCurveTool);
      twist.setEnabled(shows); if (!shows) return;
      const colour = pick.ring ? chosen : lighter(picked.c.handleColour, LIFT), tint = colour.join();
      if (tint !== tinted) { tinted = tint; coloured(twist, colour); }
      b.Quaternion.FromUnitVectorsToRef(b.Vector3.Up(), b.Vector3.FromArray(picked.p.twist), twist.rotationQuaternion);
      twist.position.fromArray(picked.p.at); twist.gizmo = picked.p.at;
    },
    // the Proportional Size ring about the brush, or none
    ring(at, radius) { ring.setEnabled(!!at); if (at) { ring.position.fromArray(at); ring.scaling.setAll(radius); } },
    // the ellipse about points weighed in time ([{ at, w }]): about their weighed middle, its long axis along their
    // weighed heading as far as they reach, its short one across it as the view sees it; or none
    ellipse(points, toward) {
      const reached = points?.filter((q) => q.w > 0.01) ?? [];
      ellipse.setEnabled(reached.length > 1); if (reached.length < 2) return;
      const total = reached.reduce((a, q) => a + q.w, 0), mid = reached.reduce((a, q) => add(a, scale(q.at, q.w / total)), [0, 0, 0]);
      const heading = unit(reached.slice(1).reduce((a, q, i) => add(a, scale(sub(q.at, reached[i].at), q.w)), [0, 0, 0])) ?? [1, 0, 0];
      const across = unit(cross(toward, heading)) ?? unit(cross(heading, [0, 1, 0])) ?? [0, 0, 1], normal = cross(heading, across);
      const long = Math.max(...reached.map((q) => Math.abs(dot(sub(q.at, mid), heading)))) + ELLIPSE_PAD;
      const short = Math.max(long * ELLIPSE_LEAST, ...reached.map((q) => Math.abs(dot(sub(q.at, mid), across)))) + ELLIPSE_PAD;
      ellipse.freezeWorldMatrix(b.Matrix.FromValues(...scale(heading, long), 0, ...scale(across, short), 0, ...normal, 0, ...mid, 1));
    },
    hide() { all.forEach((m) => m.setEnabled(false)); },
  };
}
// (the ellipse's room past the points it reaches, and its least width for its length)
const ELLIPSE_PAD = 0.02, ELLIPSE_LEAST = 0.2;

// ---- the view and its gestures. Curves are built again only when what they show changes; each frame they are placed
// and shaded. Paused, they are editable, their controls drawn again when what is hovered or chosen or the brush moves.
// A press finds what is under the pointer (the twist ring of the point chosen, a handle of a point open, a point, the
// curve between them, or with a brush the curve anywhere), its tool (curve-tools.js) makes the drag into a Field, and the
// model (curve-edit.js) makes the Field into the Clip's edits: the draft, drawn as it would be, written as one change when
// confirmed. Every gesture runs as one modal, as Blender's transform (drive).
// (for scripts: the curves and controls shown; what is hovered: a point or a handle's end by its point, the curve, the
// twist ring; the point chosen and the brush; the last gesture; builds: how many times the curves were built)
// an instance's curves, their controls, what the pointer picks and the gesture on them (view.curves); those of the
// instance under the pointer
export const curvesHere = () => viewHere()?.curves;
// (the wheel's step of the brush's sizes, each from 0 to its least and back, and up to its most; the twist ring's
// radius on screen in px; Shift's finer pointer)
const GIZMO = 36, PRECISE = 0.1;
// (Ctrl's steps: a move in metres, a scale, a turn in radians, a slide in frames)
const SNAP = { move: 0.01, scale: 0.1, rotate: Math.PI / 36, slide: 1 };
const AXES = ['X', 'Y', 'Z'];
// (how a tool reads the pointer: a move, a scale or turn about the point, a slide in time, or a brush's steps)
const KIND = { point: 'move', handle: 'move', grab: 'move', scale: 'scale', rotate: 'rotate', turn: 'rotate', twist: 'rotate', slide: 'slide', move: 'brush', smear: 'brush' };
const LABEL = { point: 'Move', handle: 'Handle', grab: 'Grab', scale: 'Scale', rotate: 'Rotate', turn: 'Rotate', twist: 'Twist', slide: 'Slide', move: 'Move', smear: 'Smear' };
// (the frame of a curve's point chosen, its id the curve's and the frame's)
const chosenFrame = (id, c) => (id?.slice(0, id.lastIndexOf('|')) === c.id ? +id.slice(id.lastIndexOf('|') + 1) : null);
const unTracked = (id) => id.split('|').filter((_, i) => i !== 1).join('|');
const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]], dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
// (the share of the way along segment a + u e nearest a ray from o along d)
const nearestOn = (o, d, a, e) => { const w = sub(a, o), ee = dot(e, e), ed = dot(e, d), dd = dot(d, d), den = ee * dd - ed * ed; return den > 1e-12 ? Math.max(0, Math.min(1, (ed * dot(w, d) - dd * dot(w, e)) / den)) : 0; };
const snapped = (v, step, on) => (on ? Math.round(v / step) * step : v);
const fixed = (v, n = 3) => String(+v.toFixed(n));

export function startMotionCurves(view) {
  let drawn = [], made = '', madeOf = null, madeDraft = null, settled = null, marked = null;
  // (the skeleton the curves are made on, based on the body's pose as they are built)
  const { scene, canvas } = view;
  let posed = null;
  const characterFrame = () => { const p = view.followed(), f = frameOf(p); return f && { ...f, skeleton: posed ?? posedOn(p) }; };
  const motionCurves = (view.curves = { curves: [], controls: [], pick: { hover: null, arm: null, curve: null, ring: false, chosen: null, brush: null }, gesture: null, builds: 0 }), { pick } = motionCurves;
  if (view.play) globalThis.aya = { ...globalThis.aya, motionCurves };
  // (for scripts: each Clip's curve at its exact time now, in the world, and its joint)
  motionCurves.placed = () => drawn.filter((d) => d.at).map((d) => ({ joint: d.c.joint, at: d.at.apply(splineAt(d.c.local, d.at.exact - d.c.from)), drawn: view.followed()?.drawn?.[d.c.joint] ?? null, motion: view.followed()?.joints?.[d.c.joint] ?? null }));
  const material = Object.assign(new (B().StandardMaterial)('motion curves', scene), { diffuseColor: B().Color3.White(), specularColor: B().Color3.Black(), emissiveColor: new (B().Color3)(0.35, 0.35, 0.35), backFaceCulling: false });
  // (lines keep their own colours)
  const layered = (m) => Object.assign(m, { isPickable: false, layerMask: 1, renderingGroupId: 1, ...(!(m instanceof B().LinesMesh) && { material }) });
  const brushing = () => BRUSHES.includes(overlays.onionCurveTool);
  const shown3D = controlsOf3D(scene, layered);
  // (a pixel's size in the world at a point)
  const pixel = (at) => { const camera = scene.activeCamera; return (2 * B().Vector3.Distance(camera.globalPosition, B().Vector3.FromArray(at)) * Math.tan(camera.fov / 2)) / (canvas.getBoundingClientRect().height || 1); };
  scene.onBeforeRenderObservable.add(() => {
    if (refining?.view === view) refining();
    const frame = characterFrame(), views = trackViews(view), resolve = resolver(state.value), playing = view.playing();
    const on = shown('onion') && overlays.onionCurves && frame && views.length;
    // (built again only when what they show changes: the Clips a track plays, an edit, a setting; a track that keeps
    // its joints at each ghosts' step)
    const key = on ? JSON.stringify([views.map((v) => { const clips = clipsOn(v.h, v.s, resolve).map((p) => p.clip); return [v.track.id, v.track.tone, clips, clips.length || [playing ? Math.floor(v.h.time(v.s) / overlays.onionEvery) : v.s, playing || v.h.end]]; }), !!draft.value, joint.bone,
      ...['onionCurvesOf', 'onionCurvesCount', 'onionCurveStyle', 'onionCurveColour', 'onionCurveWidth', 'onionCurveDash', 'onionCurveThin', 'onionBefore', 'onionAfter', 'onionEvery', ...Object.keys(ONION_SHADING)].map((k) => overlays[k])]) : '';
    if (key !== made || (on && (state.value !== madeOf || draft.value !== madeDraft))) {
      made = key; madeOf = state.value; madeDraft = draft.value; settled = null; motionCurves.builds++;
      if (on) frame.skeleton = posed = posedOn(view.followed());
      // (a curve shown again in the same style keeps its mesh, set in place: none made or freed while a drag redraws)
      const was = new Map(drawn.map((d) => [d.c.id, d]));
      drawn = (on ? gathered(view, frame.skeleton) : []).flatMap((c) => {
        const old = was.get(c.id)?.style === overlays.onionCurveStyle ? was.get(c.id) : null; was.delete(c.id);
        const d = STYLES[overlays.onionCurveStyle](scene, samplesOf(c.local ? { points: c.local, across: c.localAcross, fps: c.data.fps, from: c.from } : c), old);
        if (old && d?.mesh !== old.mesh) old.mesh.dispose();
        if (!d) return [];
        if (d.mesh !== old?.mesh) layered(d.mesh);
        d.mesh.refreshBoundingInfo(); if (c.shade) paint(d, c.shade);
        return [{ ...d, c, style: overlays.onionCurveStyle }];
      });
      was.forEach((d) => d.mesh.dispose());
    }
    // (each frame: a Clip's curve turned and shifted onto the Character, shaded about the Clip's exact time, lighter
    // while the pointer is over it)
    for (const d of drawn) {
      if (!d.c.local) continue;
      const at = views.find((v) => v.track.id === d.c.track.id), p = at && placing(d.c, at, resolve);
      d.at = p; d.mesh.setEnabled(!!p); if (!p) continue;
      d.mesh.freezeWorldMatrix(p.M);
      const lift = d.c.id === pick.curve ? LIFT : 0, w = reachOn(d.c, pick), look = `${p.exact} ${lift} ${w ? w.made : ''}`;
      if (d.painted !== look) { d.painted = look; paint(d, w ? weighed(shadesAt(d.c, p.exact), w, d.c.from) : shadesAt(d.c, p.exact), lift); }
    }
    // (the ellipse about the stretch of the curve Temporal Editing reaches, as a drag edits it or the brush hovers)
    const timed = toolSettings.temporal && drawn.find((d) => d.at && reachOn(d.c, pick));
    shown3D.ellipse(timed ? timed.c.local.map((q, i) => ({ at: timed.at.apply(q), w: reachOn(timed.c, pick)(timed.c.from + i) })) : null, scene.activeCamera.getForwardRay().direction.asArray());
    // (paused, the curves are editable: their points in the world, the controls about the frame shown; a move taken back
    // into the Clip by the transpose of its turn, which may mirror)
    const settle = playing || !on ? '' : JSON.stringify([pick.chosen, drawn.map((d) => d.at && [d.at.exact, ...d.at.M.m])]);
    if (settle !== settled) {
      // (hidden as they stop showing: the controls, the ring and the ellipse)
      if (!settle) shown3D.hide();
      settled = settle; marked = null;
      const editable = settle ? drawn.filter((d) => d.at).map(({ c, at: p }) => {
        const now = Math.round(p.exact), span = [overlays.onionBefore, overlays.onionAfter].map((k) => Math.round(k * overlays.onionEvery * c.data.fps)), out = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p.linear);
        return Object.assign(c, { apply: p.apply, now, lo: Math.max(c.from, now - span[0]), hi: Math.min(c.to, now + span[1]), points: c.local.map(p.apply), across: c.localAcross.map(p.linear),
          axes: c.localAxes.map((a) => a.map(p.linear)), twist: c.localTwist.map(p.linear),
          unturn: (v) => out.map((e) => dot(e, v)), handleColour: shadesAt(c, p.exact)[now - c.from]?.colour ?? c.own });
      }) : [];
      // (the point chosen kept on the same Clip, joint and frame when its track changes, as an edit replays onto a branch;
      // kept while the stage plays)
      if (settle && pick.chosen && !editable.some((c) => chosenFrame(pick.chosen, c) != null)) {
        const f = pick.chosen.slice(pick.chosen.lastIndexOf('|') + 1), c = editable.find((k) => unTracked(`${k.id}|${f}`) === unTracked(pick.chosen));
        pick.chosen = c ? `${c.id}|${f}` : null;
      }
      motionCurves.curves = editable;
      motionCurves.controls = brushing() ? [] : editable.flatMap((c) => controlsOf(c, frame.skeleton, chosenFrame(pick.chosen, c)).map((p) => ({ c, p, id: `${c.id}|${p.f}` })));
      if (settle && pick.chosen && !motionCurves.controls.some((x) => x.id === pick.chosen)) pick.chosen = null;
    }
    if (!settle) return;
    const look = JSON.stringify([pick.hover, pick.arm, pick.ring, pick.chosen, pick.brush?.at, overlays.onionCurveWidth]);
    // (drawn over the curves, as a handle along a curve would be inside it)
    if (look !== marked) { marked = look; shown3D.controls(motionCurves.controls, pick, overlays.onionCurveWidth); }
    shown3D.ring(toolSettings.proportional && pick.brush?.at, toolSettings.proportionalSize);
    const gizmo = scene.getMeshByName('motion curve twist'); if (gizmo?.isEnabled() && gizmo.gizmo) gizmo.scaling.setAll(GIZMO * pixel(gizmo.gizmo));
  });

  // ---- what is under the pointer (in the canvas's px): with a brush the nearest frame of a curve; else the twist ring
  // of the point chosen, a handle's arm of a point open (its outer part), a point, or the curve between them
  const projector = () => ({ onScreen: view.projector(true) });
  function frameNear(curves, at) {
    const { onScreen } = projector();
    return curves.flatMap((c) => c.points.map((p, i) => ({ c, f: c.from + i, at: p, d: Math.hypot(...sub2(onScreen(p), at)) }))).filter((h) => h.d <= REACH && h.f >= h.c.lo && h.f <= h.c.hi).sort((a, b) => a.d - b.d)[0] ?? null;
  }
  // (the ring's distance on screen: its circle about the twist axis, as drawn)
  function ringDistance({ at, twist }, onScreen, to) {
    const u = unit(cross(twist, Math.abs(twist[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(twist, u), r = GIZMO * pixel(at);
    return Math.min(...Array.from({ length: RING }, (_, k) => { const a = (2 * Math.PI * k) / RING; return Math.hypot(...sub2(onScreen(add(at, add(scale(u, r * Math.cos(a)), scale(v, r * Math.sin(a))))), to)); }));
  }
  // (a bone's joint nearer the pointer than a curve's point, handle or line takes the click, as a bone; a brush keeps it)
  const boneNearer = (hit, e) => hit && hit.kind !== 'brush' && bonesAt(e.clientX, e.clientY, view, { joints: true, within: hit.d ?? Infinity }).length > 0;
  function hitAt(at) {
    const { onScreen } = projector();
    if (brushing()) { const h = frameNear(motionCurves.curves, at); return h && { ...h, kind: 'brush' }; }
    const toSegment = (a, b) => { const [p, q] = [onScreen(a), onScreen(b)], d = sub2(q, p), u = Math.max(0.3, Math.min(1, dot2(sub2(at, p), d) / (dot2(d, d) || 1))); return Math.hypot(p[0] + u * d[0] - at[0], p[1] + u * d[1] - at[1]); };
    const { controls } = motionCurves, picked = controls.find((x) => x.id === pick.chosen);
    const near = [
      ...(picked ? [{ ...picked, f: picked.p.f, kind: 'ring', d: ringDistance(picked.p, onScreen, at) }] : []),
      ...controls.filter((x) => x.id === pick.hover || x.id === pick.chosen).flatMap((x) => x.p.arms.map((arm) => ({ ...x, f: x.p.f, kind: 'arm', arm, d: toSegment(x.p.at, arm.at) }))),
      ...controls.map((x) => ({ ...x, f: x.p.f, kind: 'point', d: Math.hypot(...sub2(onScreen(x.p.at), at)) })),
    ].filter((h) => h.d <= REACH).sort((a, b) => a.d - b.d);
    if (near[0]) return near[0];
    const h = frameNear(motionCurves.curves, at);
    return h && { ...h, kind: 'curve', id: `${h.c.id}|${h.f}` };
  }
  const canvasAt = view.toCanvas;
  function hover(hit) {
    Object.assign(pick, { hover: hit?.kind === 'point' || hit?.kind === 'arm' ? hit.id : null, arm: hit?.kind === 'arm' ? `${hit.id}|${hit.arm.side}` : null,
      curve: hit?.kind === 'curve' || hit?.kind === 'brush' ? hit.c.id : null, ring: hit?.kind === 'ring',
      brush: hit && hit.kind !== 'ring' && (brushing() || toolSettings.proportional || toolSettings.temporal) ? { at: hit.p?.at ?? hit.at, key: hit.c?.key, joint: hit.c?.joint, f: hit.f } : null });
    canvas.style.cursor = !hit ? '' : brushing() ? 'crosshair' : 'pointer';
  }
  canvas.addEventListener('pointermove', (e) => { if (e.buttons || modals.length) return; const hit = hitAt(canvasAt(e.clientX, e.clientY)); hover(boneNearer(hit, e) ? null : hit); });
  canvas.addEventListener('pointerleave', () => { if (!modals.length) hover(null); });

  // a gesture on a curve's Clip: its tool's session, gripping the curve's joint at f (or, from the body, another joint
  // and a point by it), the brush made again as its sizes change; the Clip's edits drafted at each update (as `drag`,
  // the tool's input), one undoable change when kept
  function gesture(c, f, name, held = {}) {
    const frame = characterFrame(), stored = storedBody(c.key); if (!stored || !frame) return null;
    const { skeleton } = frame, tool = TOOLS[name], joint = held.joint ?? c.joint, own = joint === c.joint ? c : { ...c, joint, channel: null };
    // (Auto IK's chain past the limb; off, -1: the parent bone alone)
    const chainLength = () => (toolSettings.autoIk ? held.chain ?? 0 : -1);
    const influence = clipAt(state.value, pathOf(c.key), true)?.influence, points = controlsOf(c, skeleton, f).map((p) => p.f), solvers = new Map();
    // (what it moves: the selected bones' joints when the joint gripped is one of them, else that joint, by a point on
    // the skin when gripped there)
    const selected = poseMode.selected.includes(skeleton.names[joint]) ? poseMode.selected.map((n) => skeleton.names.indexOf(n)).filter((j) => j >= 0 && j !== joint) : [];
    const bones = [joint, ...selected].flatMap((j) => [skeleton.names[j], ...chainOf(skeleton, j, chainLength())]), start = hingesLeant(withBonesKeyed(stored, bones, f, skeleton), bones, f, skeleton);
    const added = start.fcurves?.filter((ch) => !stored.fcurves.some((s) => s.part === ch.part)).map((ch) => ch.part) ?? [];
    const seedsAt = (g) => [...(g === f && held.seeds ? held.seeds : [[joint, 0]]), ...selected.map((j) => [j, 0])];
    const toward = () => scene.activeCamera.getForwardRay().direction.asArray();
    const gripOn = (data, places, g) => ({ data, joint, f: g, at: (g === f && held.at) || places[g][joint], places, arm: held.arm,
      brush: brushOf(skeleton, places, data.fps, { f: g, seeds: seedsAt(g), view: toward() }, points, settingsOf()) });
    const solverOf = ({ brush }) => {
      const joints = brush.joints.map((j) => j.joint), k = `${joints} ${brush.holds} ${chainLength()}`;
      // (a component chosen keeps the edit to its channels)
      const ids = tool.own ? formatOf(start).channels(start).map((ch) => ch.id).filter((id) => joints.some((j) => id.startsWith(`${skeleton.names[j]}[`))) : componentChosen.value?.channels ?? null;
      return solvers.get(k) ?? solvers.set(k, solverFor(start, skeleton, own, f, { turns: !!tool.turns, joints, holds: brush.holds, influence, within: toolSettings.proportional, chain: chainLength(), ...(ids?.length && { ids }) })).get(k);
    };
    const places = placesOf(start, skeleton, c.apply);
    // (a hand or foot with IK moves its target; its limb is solved to it as it is kept)
    const targetOf = (field) => { const { move } = field.joints?.find((j) => j.joint === joint) ?? field; return targetMoved(clipAt(state.value, pathOf(c.key), true).data.points, held.ik, (t) => c.unturn(move(t)), field); };
    let sized = '', grip = null, session = null, made = 0, solve = null;
    const refine = () => {
      if (!solve || solve.done) return;
      const t0 = performance.now(); solve.step(); motionCurves.gesture?.costs.push(performance.now() - t0);
      draft.value = { path: pathOf(c.key), kind: 'body', edits: editsOf(unchangedDropped(solve.data, added)) };
    };
    refining = Object.assign(refine, { view });
    const show = (g) => { reach = { key: c.key, brush: g.brush, made: ++made }; showReach(pathOf(c.key), ...brushShown(g.brush, start.fps)); };
    const resize = () => { const now = JSON.stringify([settingsOf(), held.chain]); if (now !== sized) { sized = now; grip = gripOn(start, places, f); session = tool.begin(grip); solve = null; show(grip); } };
    resize();
    motionCurves.gesture = { tool: name, curve: c.id, f, joint, costs: [], joints: grip.brush.joints.map((j) => j.joint), holds: grip.brush.holds };
    return {
      tool,
      update(drag) {
        resize();
        const data = tool.adds ? drafted(c.key, start) : start, g = tool.adds ? gripOn(data, placesOf(data, skeleton, c.apply), drag.f ?? f) : grip;
        if (tool.adds) show(g);
        const field = session.field({ ...drag, grip: g }); if (!field) return;
        if (held.ik) { draft.value = { path: pathOf(c.key), kind: 'points', edits: editsOf(targetOf(field)) }; return; }
        // (a drag's solve starts warm from the last one's and goes on a step each frame while held: refine, before the frame draws)
        solve = fieldSolve(data, solverOf(g), own, field, tool.adds ? null : solve?.data);
      },
      // (Auto IK's chain, as the wheel sets it with Proportional Editing off: how many branches past the limb)
      chain(more) { held.chain = Math.max(0, (held.chain ?? 0) + more); resize(); },
      chainLength,
      end(keep) {
        refining = null;
        // (kept, its solve is finished, so what is kept is where the pointer let go however few frames the drag had)
        for (let k = 0; keep && solve && !solve.done && k < FINISH; k++) refine();
        const done = draft.value; reach = null; showReach();
        if (!done || !keep) { draft.value = null; return; }
        // (let go, the change is folded into the keys, keyed only where the curve needs to follow it)
        const fps = clipAt(state.value, done.path, true)?.data?.[done.kind]?.fps ?? start.fps;
        run('clip.curves_set', { path: done.path, kind: done.kind, edits: warpsSettled(done.edits, fps, (e) => limitOf(done.kind, e, keyTolerance())) }).catch(() => {}).finally(() => { draft.value = null; });
      },
    };
  }
  // (the world point under the pointer on the plane through `origin` square to `normal`)
  const planeAt = (origin, normal) => {
    const plane = B().Plane.FromPositionAndNormal(B().Vector3.FromArray(origin), B().Vector3.FromArray(normal));
    return (at) => { const ray = view.rayAt(at), along = ray.intersectsPlane(plane); return along == null ? null : ray.origin.add(ray.direction.scale(along)).asArray(); };
  };

  // A gesture as Blender's transform, one modal from its start to its end. The pointer drives it, Shift held finer.
  // X Y Z keep a move, scale or rotation to that axis, again in the joint's own axes, a third time free; Shift X Y Z
  // keep a move or scale off that axis. Typed numbers give it exactly (metres, a factor, degrees or frames), Ctrl snaps
  // it to steps, the wheel sizes the brush's Space and Alt wheel its Time, and G on a point slides it in time instead
  // (G again moves it). The press's release, a click, Return or Enter confirms; Esc or the right button cancels, the
  // curve as it was.
  function drive(c, f, name, { held = false, arm, origin, grip = {} }) {
    let mode = name, g = gesture(c, f, mode, { ...grip, arm }); if (!g) return false;
    const { onScreen } = projector(), forward = scene.activeCamera.getForwardRay().direction.asArray(), centre = onScreen(origin);
    let start = canvasAt(pointer.x, pointer.y), moved = [0, 0], last = [pointer.x, pointer.y], axis = null, typed = null, turned = 0, raw = 0, text = '';
    let brushed = { total: [0, 0, 0], at: start };
    const waiting = new Set(held ? ['LEFTMOUSE'] : []);
    const here = () => [start[0] + moved[0], start[1] + moved[1]];
    const number = () => (typed === null || typed === '-' || typed === '' ? null : +typed);
    const direction = () => axis && (axis.local ? c.axes[f - c.from][axis.i] : [0, 1, 2].map((k) => +(k === axis.i)));
    const off = (v, n) => sub(v, scale(n, dot(v, n)));
    // (a move: along the axis by the pointer's travel along it on screen; else on the view's plane, or the plane off the axis)
    function moveOf(p, ctrl) {
      const n = direction(), typedAt = number();
      if (n && !axis.plane) {
        const s = sub2(onScreen(add(origin, n)), centre), amount = snapped(typedAt ?? dot2(sub2(p, start), s) / Math.max(1, dot2(s, s)), SNAP.move, ctrl);
        text = `${fixed(amount)} m`; return scale(n, amount);
      }
      if (typedAt !== null) { const e = n ? [0, 1, 2].find((k) => k !== axis.i) : 0; text = `${fixed(typedAt)} m`; return [0, 1, 2].map((k) => (k === e ? typedAt : 0)); }
      const edgeOn = n && Math.abs(dot(n, forward)) < 0.1, onPlane = planeAt(origin, n && !edgeOn ? n : forward), [a, b] = [onPlane(start), onPlane(p)];
      if (!a || !b) return null;
      const total = (n ? off(sub(b, a), n) : sub(b, a)).map((v) => snapped(v, SNAP.move, ctrl));
      text = total.map((v) => fixed(v)).join(', ') + ' m'; return total;
    }
    // (an angle about the point: the pointer's turn about it on screen, unwrapped, about an axis toward the view)
    function turnOf(p, ctrl) {
      const now = Math.atan2(...sub2(p, centre).reverse()) - Math.atan2(...sub2(start, centre).reverse());
      turned += Math.atan2(Math.sin(now - raw), Math.cos(now - raw)); raw = now;
      const n = mode === 'twist' ? c.twist[f - c.from] : direction() ?? scale(forward, -1), toward = dot(n, forward) > 0 ? scale(n, -1) : n;
      const angle = number() !== null ? (number() * Math.PI) / 180 : snapped(turned, SNAP.rotate, ctrl);
      text = `${fixed((angle * 180) / Math.PI, 1)}°`; return { angle, axis: toward };
    }
    function scaleOf(p, ctrl) {
      const factor = number() ?? snapped(Math.hypot(...sub2(p, centre)) / Math.max(1, Math.hypot(...sub2(start, centre))), SNAP.scale, ctrl), n = direction();
      text = fixed(factor); return { factor, along: !n ? (v) => v : axis.plane ? (v) => off(v, n) : (v) => scale(n, dot(v, n)) };
    }
    // (a slide: the pointer's travel along the curve's direction on screen there, in frames)
    function slideOf(p, ctrl) {
      const j = f - c.from, s = scale(sub2(onScreen(c.points[Math.min(c.points.length - 1, j + 1)]), onScreen(c.points[Math.max(0, j - 1)])), 0.5);
      const shift = number() ?? snapped(dot2(sub2(p, start), s) / Math.max(1, dot2(s, s)), SNAP.slide, ctrl);
      text = `${fixed(shift, 2)} frames`; return { shift };
    }
    // (a brush's step: its frame under the pointer before it, on the curve as it is now)
    function brushStep(p) {
      const to = planeAt(origin, forward)(p); if (!to) return;
      const total = sub(to, origin), now = motionCurves.curves.find((k) => k.id === c.id) ?? c, under = frameNear([now], brushed.at);
      const drag = { total, step: sub(total, brushed.total), f: under?.f ?? f };
      brushed = { total, at: p };
      if (!under) return;
      g.update(drag); text = '';
      if (pick.brush) pick.brush = { at: to };
    }
    function update(ctrl) {
      const p = here(), kind = KIND[mode];
      if (kind === 'brush') return brushStep(p);
      if (kind === 'move') { const total = moveOf(p, ctrl); if (total) g.update({ total }); }
      else if (kind === 'scale') g.update(scaleOf(p, ctrl));
      else if (kind === 'rotate') g.update(turnOf(p, ctrl));
      else g.update(slideOf(p, ctrl));
    }
    // (G on a point: the same point slid in time, or moved again)
    function switchTo(next) {
      g.end(false); g = gesture(c, f, next, grip) ?? g; mode = next; axis = null; typed = null; turned = raw = 0; moved = [0, 0]; start = canvasAt(pointer.x, pointer.y);
    }
    function key(e) {
      const a = AXES.indexOf(e.type), d = typedChar(e.type), constrains = ['move', 'scale', 'rotate'].includes(KIND[mode]) && mode !== 'twist';
      if (a >= 0 && constrains) {
        const plane = e.shift && KIND[mode] !== 'rotate';
        axis = axis?.i === a && axis.plane === plane ? (axis.local ? null : { ...axis, local: true }) : { i: a, plane, local: false };
      } else if (e.type === 'G' && (mode === 'point' || mode === 'slide')) switchTo(mode === 'point' ? 'slide' : 'point');
      else if (d && KIND[mode] !== 'brush') typed = (typed ?? '') + d;
      else if ((e.type === 'MINUS' || e.type === 'NUMPAD_MINUS') && KIND[mode] !== 'brush') typed = typed?.startsWith('-') ? typed.slice(1) : `-${typed ?? ''}`;
      else if (e.type === 'BACK_SPACE' && typed !== null) typed = typed.length > 1 ? typed.slice(0, -1) : null;
      else if (e.type === 'WHEELUPMOUSE' || e.type === 'WHEELDOWNMOUSE' || e.type === 'PAGE_UP' || e.type === 'PAGE_DOWN') {
        // (as Blender's: the wheel sizes Proportional Editing when it is on, else Auto IK's chain; Alt, Temporal Editing's)
        const up = e.type === 'WHEELDOWNMOUSE' || e.type === 'PAGE_UP', size = e.alt ? (toolSettings.temporal && 'temporalSize') : toolSettings.proportional ? 'proportionalSize' : null;
        if (size) run('tool.settings_set', { [size]: resized(size, grown(up)) }).then(() => KIND[mode] !== 'brush' && update(pointer.ctrl)).catch(() => {});
        else if (!e.alt && toolSettings.autoIk) { g.chain(up ? 1 : -1); if (KIND[mode] !== 'brush') update(pointer.ctrl); }
        return;
      }
      if (KIND[mode] !== 'brush') update(e.ctrl);
    }
    // (ended on a release, the click it makes is swallowed too; a button still held, its release)
    let done = false;
    function finish(keep, e) {
      done = true; g.end(keep); canvas.style.cursor = '';
      if (!waiting.size) (e.value === 'RELEASE' ? setTimeout(stop) : stop());
    }
    const axisText = () => (!axis ? '' : ` ${axis.plane ? 'off' : 'along'} ${axis.local ? 'local ' : ''}${AXES[axis.i]}`);
    const stop = addModal({
      hints: () => [
        { keys: '', label: `${LABEL[mode]}${text || typed ? ` ${typed !== null ? `[${typed}|]` : text}` : ''}${axisText()}` },
        { keys: held ? 'Release' : 'Click', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' },
        ...(['move', 'scale', 'rotate'].includes(KIND[mode]) && mode !== 'twist' ? [{ keys: 'X Y Z', label: 'Axis' }, ...(KIND[mode] === 'rotate' ? [] : [{ keys: 'Shift X Y Z', label: 'Plane' }])] : []),
        ...(mode === 'point' ? [{ keys: 'G', label: 'Slide in Time' }] : mode === 'slide' ? [{ keys: 'G', label: 'Move' }] : []),
        ...(KIND[mode] === 'brush' ? [] : [{ keys: 'Ctrl', label: 'Snap' }, { keys: 'Shift', label: 'Precise' }]),
        ...(toolSettings.proportional ? [{ keys: 'Wheel', label: `Proportional Size ${fixed(toolSettings.proportionalSize, 2)} m` }] : toolSettings.autoIk ? [{ keys: 'Wheel', label: `Auto IK Length ${g.chainLength()}` }] : []),
        ...(toolSettings.temporal ? [{ keys: 'Alt Wheel', label: `Time Size ${fixed(toolSettings.temporalSize, 2)} ${toolSettings.temporalAlongPath ? 'm' : 's'}` }] : []),
      ],
      handle(e) {
        if (done) {
          if (e.value === 'RELEASE' && waiting.delete(e.type) && !waiting.size) setTimeout(stop);
          return true;
        }
        if (e.value === 'PRESS' && isMouse(e.type) && !e.type.startsWith('WHEEL')) waiting.add(e.type);
        if (e.value === 'RELEASE') waiting.delete(e.type);
        if (e.type === 'MOUSEMOVE') {
          const k = e.shift ? PRECISE : 1; moved = [moved[0] + k * (pointer.x - last[0]), moved[1] + k * (pointer.y - last[1])]; last = [pointer.x, pointer.y];
          update(e.ctrl);
        } else if ((held ? e.type === 'LEFTMOUSE' && e.value === 'RELEASE' : e.type === 'LEFTMOUSE' && e.value === 'PRESS') || ((e.type === 'RET' || e.type === 'NUMPAD_ENTER') && e.value === 'PRESS')) finish(true, e);
        else if ((e.type === 'ESC' || e.type === 'RIGHTMOUSE') && e.value === 'PRESS') finish(false, e);
        else if (e.value === 'PRESS' || ((e.type.endsWith('_CTRL') || e.type.endsWith('_SHIFT')) && e.value === 'RELEASE')) key(e);
        return true;
      },
    });
    canvas.style.cursor = held ? 'grabbing' : 'move';
    return true;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || modals.length) return;
    const hit = hitAt(canvasAt(e.clientX, e.clientY));
    if (!hit) { pick.chosen = null; return; }
    if (boneNearer(hit, e)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    // (a curve picks its joint's bone, as a click on it would: Shift adds it or lets it go, else it is taken alone unless
    // it is selected already, so a drag moves the whole selection)
    const bone = characterFrame()?.skeleton.names[hit.c.joint];
    if (e.shiftKey) { if (bone) pickBone(bone, true); return; }
    if (bone && !poseMode.selected.includes(bone)) pickBone(bone, false);
    pick.chosen = hit.kind === 'brush' ? null : hit.id;
    const tool = { ring: 'twist', arm: 'handle', point: 'point', curve: 'point', brush: overlays.onionCurveTool }[hit.kind];
    drive(hit.c, hit.f, tool, { held: true, arm: hit.arm, origin: hit.arm?.at ?? hit.p?.at ?? hit.at });
  }, { capture: true });

  // the point on the Character's skin under the pointer at the frame shown, on its bone between its two joints: the
  // first curve's Clip there, the nearer joint, the point and each joint's distance from it
  let skin = null, skinned = null;
  function skinAt([x, y]) {
    const p = view.followed(), bound = p?.bound, c = motionCurves.curves[0], frame = characterFrame(); if (!bound || !c || !frame) return null;
    if (bound !== skinned) { skinned = bound; skin = skinOf(bound.model.meshes); }
    const ray = view.rayAt([x, y]), name = skin.pick(ray); if (!name) return null;
    const { skeleton } = frame, j = skeleton.names.indexOf(p.model.skeleton.names[jointOf(bound.binding, name)]); if (j < 0) return null;
    const child = skeleton.parents.indexOf(j), [a, b] = child >= 0 ? [j, child] : [Math.max(0, skeleton.parents[j]), j];
    const pose = jointsOf(c.data, formatOf(c.data).valuesAt(c.data, c.now, null), skeleton).at.map(c.apply), e = sub(pose[b], pose[a]);
    const u = a === b ? 0 : nearestOn(ray.origin.asArray(), ray.direction.asArray(), pose[a], e), length = Math.hypot(...e);
    return { c, f: c.now, joint: u < 0.5 ? a : b, at: add(pose[a], scale(e, u)), seeds: [[a, u * length], [b, (1 - u) * length]] };
  }
  // A drag on the body, paused with no point chosen, moves the point on the skin under the pointer (drive)
  motionCurves.tweak = (x, y) => {
    if (view.playing() || pick.chosen || modals.length) return false;
    const s = skinAt(canvasAt(x, y)); if (!s) return false;
    pick.brush = toolSettings.proportional ? { at: s.at } : null;
    return drive(s.c, s.f, 'point', { held: true, origin: s.at, grip: { joint: s.joint, at: s.at, seeds: s.seeds } });
  };

  // G, S and R on the point chosen, as Blender's: the pointer moves it on the plane facing the view, scales the curve
  // about it by its distance from it, or turns the curve about it around the view's axis (drive)
  motionCurves.transform = (mode) => {
    const x = motionCurves.controls.find((k) => k.id === pick.chosen);
    return !!x && drive(x.c, x.p.f, mode === 'grab' ? 'point' : mode, { origin: x.p.at });
  };

  // ---- the bones in pose mode, edited as their curves are: a joint's curve made from the Clip shown through the whole
  // Clip, placed in the world where the Character shows it (fitted to its joints: the turn about the up axis and the
  // shift that best lay the Clip's joints on them, through the one handedness conversion)
  function placement() {
    const frame = characterFrame(), p = view.followed(), key = preview.clip ? PREVIEW : '', stored = key && storedBody(key);
    if (!frame || !p?.drawn || !stored) return null;
    const { skeleton } = frame, data = drafted(key, stored), last = lengthOf(data) - 1, now = Math.max(0, Math.min(last, Math.round(clipEditor.time * data.fps)));
    const pose = jointsOf(data, formatOf(data).valuesAt(data, now, null), skeleton), names = p.model.skeleton.names;
    const pairs = skeleton.names.flatMap((n, j) => { const w = p.drawn[names.indexOf(n)]; return w ? [[pose.at[j], fromEngine(w)]] : []; }); if (pairs.length < 2) return null;
    const mean = (k) => [0, 1, 2].map((e) => pairs.reduce((a, q) => a + q[k][e], 0) / pairs.length), [mc, md] = [mean(0), mean(1)];
    const th = Math.atan2(...pairs.reduce(([y, x], [c, d]) => { const [cx, cz, dx, dz] = [c[0] - mc[0], c[2] - mc[2], d[0] - md[0], d[2] - md[2]]; return [y + dx * cz - dz * cx, x + dx * cx + dz * cz]; }, [0, 0]));
    const [co, si] = [Math.cos(th), Math.sin(th)], turn = ([x, y, z]) => [co * x + si * z, y, -si * x + co * z], unturnY = ([x, y, z]) => [co * x - si * z, y, si * x + co * z];
    const shift = sub(md, turn(mc)), linear = (v) => toEngine(turn(v)), apply = (v) => toEngine(add(turn(v), shift));
    return { key, skeleton, data, stored, last, now, linear, apply, unturn: (v) => unturnY(fromEngine(v)) };
  }
  function bodyCurve(joint) {
    const c = placement(); if (!c) return null;
    const { key, skeleton, data, stored, last, now, linear, apply, unturn } = c, places = placesOf(data, skeleton), bone = boneOf(skeleton, joint);
    const axes = places.map((_, f) => { const r = jointsOf(data, formatOf(data).valuesAt(data, f, null), skeleton).rot[joint]; return [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => linear(qrot(r, e))); });
    return { key, id: `${key}|bones|${joint}`, joint, data, stored, track: { id: 'bones' }, from: 0, to: last, now, lo: 0, hi: last, apply,
      unturn, points: places.map((q) => apply(q[joint])), axes, twist: places.map((q) => linear(bone(q))) };
  }
  // the shown Clip's IK targets at the playhead, in the world: [{ limb, at }]
  motionCurves.ikTargets = () => {
    const c = placement(), clip = c && clipAt(state.value, pathOf(c.key)); if (!clip?.data.points) return [];
    return ikLimbs(clip).map((limb) => ({ limb, at: c.apply(targetAt(clip.data.points, limb, c.now / c.data.fps)) }));
  };
  // G, R or S on the selected bones, as Blender's pose mode: G moves them (their chains following, as Auto IK), R turns
  // each about its joint, S scales them about their middle; from a press on a bone (held), its release keeps it
  motionCurves.transformBones = (mode, held = false) => {
    const frame = characterFrame(); if (!frame || view.playing() || modals.length) return false;
    const joints = poseMode.selected.map((n) => frame.skeleton.names.indexOf(n)).filter((j) => j >= 0), active = frame.skeleton.names.indexOf(poseMode.active);
    const c = bodyCurve(joints.includes(active) ? active : joints[0]); if (!c) return false;
    const at = joints.map((j) => c.apply(placesOf(c.data, frame.skeleton)[c.now][j])), origin = [0, 1, 2].map((e) => at.reduce((a, q) => a + q[e], 0) / at.length);
    const limb = limbEndedBy(poseMode.active), ik = mode === 'grab' && joints.length === 1 && limb && ikLimbs(clipAt(state.value, pathOf(c.key), true)).includes(limb) ? limb : null;
    return drive(c, c.now, { grab: 'point', rotate: 'turn', scale: 'scale' }[mode], { held, origin, grip: mode === 'grab' ? { ...(ik && { ik }) } : { at: origin } });
  };
}
