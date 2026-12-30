// A take reviewed in the Mocap editor: while no camera or video is read and the Clip shown is a take's, its footage
// follows the Clip's playhead (the main camera's video, each camera beside it in a thumbnail) with the landmarks its
// last read found drawn over each, and the Room view shows its rig with the body placed at that moment.
// A read keeps its landmarks beside its videos (<take>.read.json): each moment's points in the picture and in the room.
import { computed, markRaw, reactive, watch } from 'vue';
import { PROJECT, state } from '@/aya.js';
import { clipEditor, shownClip } from '@/clips/editor.js';
import { capture } from './capture.js';
import { session } from './session.js';
import { mediaOf, readName, takesOf, SET } from './takes.js';

// the sample nearest `time` (s) within a frame and a half, else none
const FRAME = 1 / 30;
function at(samples, time) {
  let lo = 0, hi = samples.length - 1;
  if (hi < 0) return null;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (samples[mid].time < time) lo = mid + 1; else hi = mid; }
  const best = [samples[lo - 1], samples[lo]].filter(Boolean).reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a));
  return Math.abs(best.time - time) <= 1.5 * FRAME ? best : null;
}

// ---- The take shown, its videos and the moment's landmarks
export const review = reactive({ id: '', take: null, read: null, main: null, views: [], time: -1 });
const reviewed = computed(() => {
  const key = clipEditor.path.match(/^clips\["(.+)"\]$/)?.[1], id = !capture.source && (shownClip.value?.take?.id ?? (key?.startsWith(`${SET}/`) && key.slice(SET.length + 1)));
  const take = id && takesOf(state.value)[id];
  return take?.video ? { id, take } : null;
});
const videoAt = (name, take) => mediaOf(name, take.project || PROJECT);
const labelOf = (take, camera, k) => take.rig?.cameras.find((c) => c.id === camera)?.label ?? `Camera ${k + 2}`;

function open(shown) {
  close();
  if (!shown) return;
  const { id, take } = shown, main = session.video;
  Object.assign(review, { id, take, read: null, main: null });
  if (main) { main.srcObject = null; main.src = videoAt(take.video, take); main.muted = true; main.pause(); main.addEventListener('loadedmetadata', follow, { once: true }); }
  review.views = take.sides.map((s, k) => {
    const video = markRaw(Object.assign(document.createElement('video'), { src: videoAt(s.video, take), muted: true, playsInline: true, preload: 'auto' }));
    video.addEventListener('loadedmetadata', follow, { once: true });
    return { id: s.camera || `side-${k}`, label: labelOf(take, s.camera, k), video, start: s.start ?? 0, latest: null };
  });
  // (the read is kept by the project that keeps the take, its videos perhaps in another's)
  fetch(mediaOf(readName(id))).then((r) => (r.ok ? r.json() : null)).then((read) => { if (review.id === id) { review.read = read; follow(); } }, () => {});
  follow();
}
function close() {
  const main = session.video;
  if (review.id && main && !capture.source) { main.pause(); main.removeAttribute('src'); main.load(); }
  for (const v of review.views) { v.video.pause(); v.video.removeAttribute('src'); v.video.load(); }
  Object.assign(review, { id: '', take: null, read: null, main: null, views: [], time: -1 });
}
// each video at the playhead: seeked while it stands, played along while it moves (set again where it drifts), and
// paused once it stops moving, as where the Clip plays in no viewport
const DRIFT = 0.15, STILL = 0.3;
let stood = 0;
const videos = () => [session.video, ...review.views.map((v) => v.video)];
function place(video, time, moving) {
  if (!video?.src || !(video.readyState >= 1)) return;
  const t = Math.max(0, time);
  if (!moving) { if (!video.paused) video.pause(); if (Math.abs(video.currentTime - t) > FRAME / 2) video.currentTime = t; return; }
  video.playbackRate = clipEditor.pace || 1;
  if (Math.abs(video.currentTime - t) > DRIFT) video.currentTime = t;
  if (video.paused) video.play().catch(() => {});
}
function follow() {
  if (!review.id) return;
  const time = clipEditor.time, moving = clipEditor.playing && time > review.time && time - review.time < DRIFT;
  review.time = time;
  clearTimeout(stood);
  if (moving) stood = setTimeout(() => videos().forEach((v) => v?.pause()), STILL * 1000);
  place(session.video, time, moving);
  review.main = review.read ? at(review.read.main, time) : null;
  review.views.forEach((v, k) => { place(v.video, time - v.start, moving); v.latest = review.read?.sides[k] ? at(review.read.sides[k], time) : null; });
}
// (opened again for another take, after a read, or when the Mocap editor's video is made again)
watch([() => reviewed.value?.id, () => session.video], () => open(reviewed.value));
watch(() => [clipEditor.time, clipEditor.playing, clipEditor.pace], follow);
