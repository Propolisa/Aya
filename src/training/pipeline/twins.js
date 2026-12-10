// Training's mirror augmentation, in Node only (the app reads no twins): a clip's mirrored
// twin, the same take with its sides swapped by aya's mirrorClip, its props and joint weights with it.
import { readClip } from '../../corpus/clip.js';
import { targetSkeleton } from '../../corpus/retarget.js';
import { mirrorClip, partnerOf, toEngine } from '../../motion/handedness.js';

export const TWIN = ' mirrored', twinOf = (clip) => ({ ...clip, name: `${clip.name}${TWIN}`, mirrored: true });

// a clip's frames as readClip reads them, a twin's mirrored
export async function readFrames(clip, text) {
  const frames = await readClip(clip, text);
  return clip.mirrored ? mirrored(frames, await targetSkeleton()) : frames;
}

// frames mirrored across the body's middle with their props (each still prop once, so it stays still) and joint weights
function mirrored(frames, { names }) {
  const partner = names.map((n) => names.indexOf(partnerOf(n))), B = names.length, props = new Map();
  const propsOf = (list) => props.get(list) ?? props.set(list, list.map((b) => ({ ...b, centre: toEngine(b.centre), yaw: -(b.yaw ?? 0) }))).get(list);
  const out = mirrorClip(frames, { names }).map((f) => (f.props ? { ...f, props: propsOf(f.props) } : f));
  if (frames.unmeasured) out.unmeasured = frames.unmeasured.map((b) => partner[b]);
  if (frames.weights) out.weights = Float32Array.from(frames.weights, (_, i) => frames.weights[i - (i % B) + partner[i % B]]);
  return out;
}
