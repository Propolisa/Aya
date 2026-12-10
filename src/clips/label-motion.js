// The motion labeler: computed markers from a Clip's own motion, played at 30 fps on a skeleton. Each foot's footfalls
// (mocap's contact measure, corpus/analysis.js contactOf) are markers firing the runtime's footfall event for that foot;
// the corpus detectors' spans (gait, posture, jumps, steps, hands on a top: corpus/taxonomy/detectors.js) are ranges,
// noted with what each saw. Pure: no app state.
import { FPS, contactOf, worldPose } from '../corpus/analysis.js';
import { detect, trackOf } from '../corpus/taxonomy/detectors.js';
import { compileClip } from './program.js';

export const LABELER = 'motion';
// (a foot's contact points, ankle and toe, as contactOf orders them; contact past this is down)
const FEET = [['Right Foot', 'RightAnkle', [0, 1]], ['Left Foot', 'LeftAnkle', [2, 3]]], DOWN = 0.5;

// the Clip's frames as { root, q } on the skeleton ({ names, parents, rest }), the rest pose where it has no turn
function framesOf(clip, resolve, skeleton) {
  const program = compileClip(clip, resolve), body = program.layout.kinds.get('body'); if (!body) return [];
  const base = new Float64Array(body.size), rest = [1, 0, 0, 0];
  body.parts.forEach((p, o) => base.set(body.types[o].size === 4 ? rest : [0, 0, 0], body.at[o]));
  const n = Math.max(1, Math.round(program.length * FPS));
  return Array.from({ length: n }, (_, i) => {
    const out = program.poseOver(program.evaluate(i / FPS), 'body', base), value = (p) => { const o = body.parts.indexOf(p); return o < 0 ? null : [...out.subarray(body.at[o], body.at[o] + body.types[o].size)]; };
    return { root: value('root') ?? [0, 0, 0], q: skeleton.names.map((b) => value(b) ?? rest) };
  });
}

// the computed markers of a Clip's motion: [{ name, at, end?, by, note, event }] (ids, colours and source left to the caller)
export function labelMotion(clip, resolve, skeleton) {
  const skel = { names: skeleton.names, parents: skeleton.parents, offsets: skeleton.rest }, frames = framesOf(clip, resolve, skeleton);
  if (frames.length < 3) return [];
  const worlds = frames.map((f) => worldPose(f, skel).at), { contact } = contactOf(worlds, skel, frames);
  const footfalls = FEET.flatMap(([name, part, points]) => {
    const down = contact.map((c) => Math.max(...points.map((p) => c[p])) > DOWN);
    return down.flatMap((d, i) => (d && i && !down[i - 1] ? [{ name, at: +(i / FPS).toFixed(3), note: 'Footfall: the foot planted', event: { on: true, kind: 'footfall', part } }] : []));
  });
  const spans = detect(trackOf(frames, skel, FPS)).filter((l) => l.to > l.from)
    .map((l) => ({ name: l.type, at: l.from, end: l.to, note: `${l.why} (${Math.round(l.confidence * 100)}% sure)` }));
  return [...footfalls, ...spans].map((m) => ({ ...m, by: LABELER })).sort((a, b) => a.at - b.at);
}
