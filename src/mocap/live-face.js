// The camera's face live on the followed Character, as the Mocap workspace shows the body: each sample with a face solved
// into offsets and blend shapes (clips/face.js liveFace), which the Character plays wherever its own motion has no face.
import { watch } from 'vue';
import { liveFace } from '../clips/face.js';
import { capture, latest } from './capture.js';

export const live = { face: null, shapes: null };
let solve = null;
watch(() => capture.source, () => { solve = capture.source ? liveFace() : null; Object.assign(live, { face: null, shapes: null }); });
// (as much of it as the Match's Face follows)
watch(latest, (sample) => {
  // (a face in another engine's layout has no expression to read: it drives the face's points only)
  const now = sample && capture.face && !sample.face?.layout && solve?.(sample), w = capture.faceWeight;
  if (now && w < 1) { now.offsets.forEach((v, i) => (now.offsets[i] = v * w)); for (const n in now.shapes) now.shapes[n] *= w; }
  Object.assign(live, now ? { face: now.offsets, shapes: now.shapes } : { face: null, shapes: null });
});
