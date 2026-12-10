// The live capture's newest sample, which the Mocap layer reads each frame, and how fast and late it runs, as medians
// over the last few seconds: frames a second solved, inference, and the time from the camera's frame to the pose the
// layer laid on the character.
import { reactive } from 'vue';

export const feed = { sample: null, serial: 0, touches: [] };
export const stats = reactive({ fps: 0, inference: 0, latency: 0, applied: 0 });

const KEPT = 90, kept = { gap: [], inference: [], latency: [] };
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };
const note = (key, v) => { const list = kept[key]; list.push(v); if (list.length > KEPT) list.shift(); return median(list); };
let last = 0;

// a solved sample: { time (s, the video's), captured (ms, performance.now when the camera took it), inference (ms), body, hands }
export function publish(sample) {
  feed.sample = sample; feed.serial++;
  if (last) stats.fps = 1000 / Math.max(1, note('gap', sample.captured - last));
  last = sample.captured; stats.inference = note('inference', sample.inference);
}
// a sample laid on the character now: its latency from the camera
export function applied(sample) { stats.latency = note('latency', performance.now() - sample.captured); stats.applied++; }
export function stop() {
  feed.sample = null; last = 0; touched([]);
  for (const list of Object.values(kept)) list.length = 0;
  Object.assign(stats, { fps: 0, inference: 0, latency: 0 });
}
// the contacts the Mocap layer holds now ({ side, id, weight, image: the target in the picture }): `feed.touches` each
// frame, `touches.now` (reactive) as their targets change
export const touches = reactive({ now: [] });
export function touched(list) {
  feed.touches = list;
  const key = list.map((t) => `${t.side} ${t.id}`).join();
  if (key !== touches.key) Object.assign(touches, { key, now: list.map(({ side, id }) => ({ side, id })) });
}
