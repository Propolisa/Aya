// The camera's face live on the followed Character, as the Mocap workspace shows the body: each sample with a face solved
// into offsets and blend shapes (clips/face.js liveFace), which the Character plays wherever its own motion has no face.
import { watch } from 'vue';
import { gazeFromCamera, liveFace } from '../clips/face.js';
import { openingsOf, restOf, shutOf } from '../clips/gnm-face.js';
import { OneEuro } from './solve.js';
import { capture, latest } from './capture.js';
import { weightsOf } from './match.js';
import { maskFace } from './capture-mask.js';
import { mocapLayer } from './session.js';

export const live = { face: null, shapes: null };
let solve = null;
watch(() => capture.source, () => { solve = capture.source ? liveFace() : null; gnmFilters = null; gnmSeen = []; gnmRest = null; gnmCount = 0; Object.assign(live, { face: null, shapes: null }); });
// (as much of it as the Match's Face follows, each region as far as the capture's mask takes it in)
watch(latest, (sample) => {
  // (a face in another engine's layout has no expression to read: it drives the face's points only)
  const now = sample && capture.face && (sample.face?.gnm ? gnmNow(sample) : !sample.face?.layout && solve?.(sample)), w = capture.faceWeight;
  if (now && w < 1) { for (const a of now.offsets.expression ? [now.offsets.expression, now.offsets.eyes, now.offsets.gaze] : [now.offsets]) a.forEach((v, i) => (a[i] = v * w)); for (const n in now.shapes) now.shapes[n] *= w; }
  if (mocapLayer.value) maskFace(now, weightsOf(mocapLayer.value.settings.match, mocapLayer.value.settings.weights));
  Object.assign(live, now ? { face: now.offsets, shapes: now.shapes } : { face: null, shapes: null });
});

// a GNM face now: its expression and eyes' openings filtered as a MediaPipe face's points are, from the performer's rest
// as seen so far (restOf the latest SEEN frames, found again every few)
const SEEN = 600, AGAIN = 30;
let gnmFilters = null, gnmSeen = [], gnmRest = null, gnmCount = 0;
function gnmNow(sample) {
  const seen = [...sample.face.gnm.expression, ...openingsOf(sample)]; gnmFilters ??= seen.map(() => new OneEuro(2, 1));
  const now = Float32Array.from(seen, (v, k) => gnmFilters[k].filter(v, sample.time));
  gnmSeen.push(Float32Array.from(now)); if (gnmSeen.length > SEEN) gnmSeen.shift();
  if (++gnmCount <= AGAIN || gnmCount % AGAIN === 0) gnmRest = restOf(gnmSeen);
  const shut = shutOf([...now.subarray(383)], gnmRest.subarray(383));
  now.forEach((v, k) => (now[k] = k < 383 ? v - gnmRest[k] : shut[k - 383]));
  return { offsets: { expression: now.subarray(0, 383), eyes: now.subarray(383), gaze: gazeFromCamera(sample.face.gnm.gaze) }, shapes: {} };
}
