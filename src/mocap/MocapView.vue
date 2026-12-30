<script setup>
import { context2d } from '@/ui/canvas.js';
// The Mocap editor: the camera or clip with its landmarks drawn over it (the body's bones, each hand's fingers, the face's
// mesh, and each
// contact's target, the one hovered in the header ringed), each camera beside it in a thumbnail, and the takes kept, each with its grade, foot slide, jitter
// and floating.
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue';
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { X, Camera, FileVideo } from '@lucide/vue';
import { state, run } from '@/aya.js';
import { capture, latest } from './capture.js';
import { session, listCameras, match, rawMatch, layerWeights, pickPreset, setMatch, toggleCamera } from './session.js';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import MatchFigure from './MatchFigure.vue';
import { PRESETS, presetOf } from './match.js';
import { feed } from './feed.js';
import { hovered } from './highlight.js';
import { EYE_CORNERS, IRISES, irisShift } from '@/clips/face-cage.js';
import { videoOf, takesOf, deleteTake } from './takes.js';
import { guide } from './guide.js';
import { BODY } from './bones.js';
import RoomView from './RoomView.vue';
import ImportVideos from './ImportVideos.vue';
import { several, startCalibrating } from './views.js';
import { review } from './review.js';
import { leaveOut } from './moved.js';
import { shareCameras } from './phones.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { pref, setPref } from '@/store/device.js';
// (a take's body motion as its checks grade it)
const GRADES = { clean: { label: 'good', say: 'Nothing found wrong' }, fixed: { label: 'fixed', say: 'Trimmed or repaired where it was wrong' },
  flagged: { label: 'check', say: 'Some moments look wrong: watch it before using it' }, excluded: { label: 'poor', say: 'Too much of it looks wrong to use for the body' } };
// (the guide's tone as its edge)
const TONES = { busy: 'var(--select)', warn: 'var(--weak)', good: 'var(--good)' };
const presetOn = computed(() => presetOf(match.value));

const video = useTemplateRef('video'), canvas = useTemplateRef('canvas');
onMounted(() => { session.video = video.value; listCameras().catch(() => {}); });

// (the Pose Landmarker's bones and a hand's, by point index)
const HAND = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const FACE = FaceLandmarker.FACE_LANDMARKS_TESSELATION.map(({ start, end }) => [start, end]);
const colour = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
// each eye's gaze: an arrow from its iris the way it has moved in its opening, as the Character's eyes turn by it
const GAZE_LENGTH = 6;
function gaze(g, image, c, w) {
  const px = image.map(([x, y]) => [x * c.width, -y * c.height]);
  g.strokeStyle = g.fillStyle = colour('--vertex-select'); g.lineWidth = w * 0.6;
  for (const side of ['Right', 'Left']) {
    const [o, i] = EYE_CORNERS[side], width = Math.hypot(px[o][0] - px[i][0], px[o][1] - px[i][1]), [dx, dy] = irisShift(px, side);
    const ax = px[EYE_CORNERS.Left[0]][0] - px[EYE_CORNERS.Right[0]][0], ay = px[EYE_CORNERS.Left[0]][1] - px[EYE_CORNERS.Right[0]][1], n = Math.hypot(ax, ay) || 1;
    const across = [ax / n, ay / n], up = [-across[1], across[0]], from = [px[IRISES[side]][0], px[IRISES[side]][1]];
    const to = [0, 1].map((k) => from[k] + (dx * across[k] + dy * up[k]) * width * GAZE_LENGTH);
    g.beginPath(); g.moveTo(from[0], -from[1]); g.lineTo(to[0], -to[1]); g.stroke();
    g.beginPath(); g.arc(to[0], -to[1], w, 0, 2 * Math.PI); g.fill();
  }
}
// a fedora on the head the body's ears and eyes place, tilted with it: brim, pinched crown and band, in ear spans
const fedora = ref(false);
const FELT = '#5b4636', BAND = '#1d1612';
function hat(g, image, c) {
  const px = (j) => [image[j][0] * c.width, image[j][1] * c.height], [l, r, el, er, sl, sr] = [7, 8, 2, 5, 11, 12].map(px);
  const s = Math.hypot(l[0] - r[0], l[1] - r[1]); if (!s) return;
  const eyes = [(el[0] + er[0]) / 2, (el[1] + er[1]) / 2], below = [(sl[0] + sr[0]) / 2 - eyes[0], (sl[1] + sr[1]) / 2 - eyes[1]];
  let up = [(l[1] - r[1]) / s, (r[0] - l[0]) / s]; if (up[0] * below[0] + up[1] * below[1] > 0) up = [-up[0], -up[1]];
  g.save(); g.translate(eyes[0] + up[0] * s * 0.55, eyes[1] + up[1] * s * 0.55); g.rotate(Math.atan2(up[0], -up[1])); g.scale(s, s);
  g.fillStyle = FELT;
  g.beginPath(); g.moveTo(-0.72, 0); g.lineTo(-0.6, -0.95); g.quadraticCurveTo(-0.3, -1.08, 0, -0.9); g.quadraticCurveTo(0.3, -1.08, 0.6, -0.95); g.lineTo(0.72, 0); g.closePath(); g.fill();
  g.fillStyle = BAND; g.beginPath(); g.moveTo(-0.71, -0.05); g.lineTo(-0.68, -0.27); g.lineTo(0.68, -0.27); g.lineTo(0.71, -0.05); g.closePath(); g.fill();
  g.fillStyle = FELT; g.beginPath(); g.ellipse(0, 0, 1.25, 0.16, 0, 0, 2 * Math.PI); g.fill();
  g.restore();
}
// a camera's sample drawn over its video: the main camera's with its gaze and contacts besides
function draw(c, v, sample, main = true, sheets = []) {
  if (!c || !v) return;
  c.width = v.videoWidth || c.clientWidth; c.height = v.videoHeight || c.clientHeight;
  const g = context2d(c); g.clearRect(0, 0, c.width, c.height);
  sheetsDrawn(g, c, sheets);
  if (!sample) return;
  const line = (points, pairs, style, width) => {
    g.strokeStyle = style; g.lineWidth = width; g.beginPath();
    for (const [a, b] of pairs) { g.moveTo(points[a][0] * c.width, points[a][1] * c.height); g.lineTo(points[b][0] * c.width, points[b][1] * c.height); }
    g.stroke();
    g.fillStyle = style; for (const p of points) g.fillRect(p[0] * c.width - width, p[1] * c.height - width, 2 * width, 2 * width);
  };
  const w = Math.max(2, c.width / 320, 1.5 * c.width / (c.clientWidth || c.width));
  if (sample.body) line(sample.body.image, BODY, colour('--select'), w);
  if (fedora.value && sample.body) hat(g, sample.body.image, c);
  for (const h of sample.hands ?? []) line(h.image, HAND, colour('--good'), w * 0.7);
  // (a face in another engine's layout as its points alone: the mesh and the eyes are MediaPipe's)
  const mesh = sample.face && !sample.face.layout && !sample.face.gnm;
  if (sample.face) line(sample.face.image, mesh ? FACE : [], colour('--select'), w * (mesh ? 0.15 : 0.4));
  if (!main) return;
  if (mesh) gaze(g, sample.face.image, c, w);
  for (const t of feed.touches.filter((t) => t.image)) {
    g.strokeStyle = colour('--good'); g.lineWidth = w; g.beginPath();
    g.arc(t.image[0] * c.width, t.image[1] * c.height, w * (hovered.contact === t.side ? 9 : 4), 0, 2 * Math.PI); g.stroke();
  }
}
// the marker sheets a camera sees: each outlined, its number at its printed top left
function sheetsDrawn(g, c, sheets) {
  const w = Math.max(2, c.width / 240);
  g.strokeStyle = g.fillStyle = colour('--good'); g.lineWidth = w; g.font = `bold ${8 * w}px sans-serif`;
  for (const { id, corners } of sheets) {
    const at = corners.map(([x, y]) => [x * c.width, y * c.height]);
    g.beginPath(); at.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
    g.save(); g.translate(at[0][0], at[0][1] - w * 2); if (mirrored.value) g.scale(-1, 1); g.fillText(String(id + 1), 0, 0); g.restore();
  }
}
// (what is read now, else the reviewed take's moment at the playhead)
const shownSample = computed(() => (capture.source ? latest.value : review.main));
watch([shownSample, fedora, () => hovered.contact, () => several.sheets[capture.camera]], () => draw(canvas.value, video.value, shownSample.value, true, capture.source ? several.sheets[capture.camera] : []));
// (each camera beside the main one: its video placed in its thumbnail, its body drawn over it)
const thumbs = {};
const placeVideo = (view, el) => { if (!el || view.video.parentElement === el) return; el.querySelectorAll('video').forEach((v) => v.remove()); el.prepend(view.video); };
const views = computed(() => (review.id ? review.views : several.views));
const sees = (v) => (review.id ? !!v.latest : several.seen[v.id]?.sees);
watch(() => [...views.value.map((v) => v.latest), several.sheets, fedora.value], () => { for (const v of views.value) draw(thumbs[v.id], v.video, v.latest, false, review.id ? [] : several.sheets[v.id]); }, { deep: 1 });

const takes = computed(() => Object.values(takesOf(state.value)).slice(-6).reverse());
const mirrored = computed(() => capture.mirror && capture.source === 'camera');
// the Room view in place of the camera's picture, while there is a calibration to show
// (the reviewed take's rig, else this device's)
const rig = computed(() => (review.id ? review.take.rig : several.rig));
const roomShown = ref(pref('aya:mocap-room') === '1'), room = computed(() => roomShown.value && !!rig.value);
const setRoom = (on) => { roomShown.value = on; setPref('aya:mocap-room', on ? 1 : 0); };
</script>

<template>
  <div class="bl-ui flex h-full flex-col gap-2 overflow-auto bg-background p-2">
    <ImportVideos />
    <div class="relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-widget bg-black" :class="mirrored && '-scale-x-100'" @click="$event.detail === 3 && (fedora = !fedora)">
      <div class="relative max-h-full max-w-full" :class="room && 'invisible'">
        <video ref="video" class="block max-h-full max-w-full" playsinline muted data-mocap-video />
        <canvas ref="canvas" class="pointer-events-none absolute inset-0 size-full" />
      </div>
      <div v-if="room" class="absolute inset-0" :class="mirrored && '-scale-x-100'"><RoomView v-bind="review.id ? { rig: review.take.rig, camera: review.take.camera, body: review.main?.room ?? null } : {}" /></div>
      <div v-if="rig" class="absolute right-2 top-2 flex overflow-hidden rounded-widget bg-black/60 text-xs text-white" :class="mirrored && '-scale-x-100'" data-mocap-shows @click.stop>
        <button v-for="(on, name) in { Camera: false, Room: true }" :key="name" type="button" class="px-2 py-1" :class="room === on ? 'bg-select' : 'hover:bg-white/10'" :title="on ? 'The cameras, sheets and landmarks around your skeleton, on the floor: drag to turn, wheel to zoom, double-click to go back' : 'The picture from the main camera'" @click="setRoom(on)">{{ name }}</button>
      </div>
      <div v-if="views.length" v-show="!room" class="absolute bottom-2 left-2 flex gap-2" data-mocap-views>
        <div v-for="v in views" :key="v.id" :ref="(el) => el && placeVideo(v, el)" class="relative w-40 overflow-hidden rounded-widget border border-widget bg-black [&>video]:block [&>video]:w-full">
          <canvas :ref="(el) => (thumbs[v.id] = el)" class="pointer-events-none absolute inset-0 size-full" />
          <span class="absolute left-1 top-0.5 text-xs text-white drop-shadow" :class="mirrored && '-scale-x-100'">{{ v.label }}</span>
          <span class="absolute right-1 top-1.5 size-1.5 rounded-full" :class="sees(v) ? 'bg-good' : 'bg-fail'" />
        </div>
      </div>
      <div v-if="guide" class="absolute left-1/2 top-3 flex w-96 -translate-x-1/2 flex-col gap-1.5 rounded-widget border-t-4 bg-black/75 p-3 text-center text-white" :class="mirrored && '-scale-x-100'" :style="{ borderTopColor: TONES[guide.tone] }" data-mocap-prompt-big>
        <b class="text-lg">{{ guide.title }}</b>
        <span v-if="guide.detail" class="text-sm text-white/80">{{ guide.detail }}</span>
        <div v-if="guide.progress != null" class="h-1.5 overflow-hidden rounded-full bg-white/20"><div class="h-full bg-select" :style="{ width: `${guide.progress * 100}%` }" /></div>
        <div v-if="guide.camera && guide.tone !== 'good'" class="flex justify-center gap-2 pt-1" data-mocap-move-actions @click.stop>
          <button type="button" class="rounded-widget bg-white/15 px-2 py-1 text-xs hover:bg-white/25" title="Calibrate every camera again, this one where it now stands" @click="startCalibrating">Calibrate Again</button>
          <button type="button" class="rounded-widget bg-white/15 px-2 py-1 text-xs hover:bg-white/25" title="Capture on without this camera until the cameras are calibrated again" @click="leaveOut(guide.camera)">Leave Out</button>
        </div>
      </div>
      <div v-if="!capture.source && !review.id && !room" class="absolute flex w-[26rem] max-w-[90%] flex-col gap-3 text-ui text-text" :class="mirrored && '-scale-x-100'" data-mocap-start @click.stop>
        <h3 class="m-0 text-base font-semibold text-text-hi">Capture yourself</h3>
        <ol class="m-0 flex list-none flex-col gap-2.5 p-0">
          <li class="flex flex-col gap-1"><span><b>1.</b> Choose what to capture</span>
            <span class="flex flex-wrap gap-1"><button v-for="(p, id) in PRESETS" :key="id" type="button" class="ui-button" :class="presetOn === id && 'primary'" @click="pickPreset(id)">{{ p.label }}</button>
              <Popover>
                <PopoverTrigger class="ui-button" :class="!presetOn && 'primary'" title="Choose each part of you yourself, from its animation through your pose to your touches" data-mocap-start-custom><MatchFigure compact :model-value="rawMatch" :weights="layerWeights" class="pointer-events-none" />Custom</PopoverTrigger>
                <PopoverContent class="bl-ui w-[23rem] p-3"><MatchFigure :model-value="rawMatch" :weights="layerWeights" @commit="(s) => setMatch(s.match, s.weights)" /></PopoverContent>
              </Popover></span></li>
          <li class="flex flex-col gap-1"><span><b>2.</b> Start the camera. {{ PRESETS[presetOn]?.stand ?? 'Stay where it sees what you capture' }}</span>
            <span><button type="button" class="ui-button primary" data-mocap-start-camera @click="toggleCamera"><Camera class="size-3" />Start Camera</button></span></li>
          <li class="flex flex-col gap-1"><span><b>3.</b> Press Record below (Shift R) to keep it as a Clip, or read a video you have</span>
            <span class="flex items-center gap-2"><button type="button" class="ui-button" @click="run('mocap.import_videos')"><FileVideo class="size-3" />Open Video</button><span class="text-xs text-label">or drop videos here</span></span></li>
        </ol>
        <p class="m-0 flex items-center gap-2 text-xs text-label">Another computer runs the capture?<button type="button" class="ui-button" data-mocap-share-view @click="shareCameras">Share My Camera</button></p>
      </div>
    </div>
    <div v-if="takes.length" class="flex flex-col gap-1 text-ui">
      <div v-for="t in takes" :key="t.id" class="flex items-center gap-2 rounded-widget bg-widget px-2 py-1">
        <b class="text-text-hi">{{ t.name }}</b>
        <span class="text-muted-foreground">{{ t.count ? `${t.count} frames` : 'in its Clip' }}, {{ t.sides.length ? `${1 + t.sides.length} cameras` : '1 camera' }}, {{ t.source }}, {{ t.licence }}</span>
        <span v-for="m in t.missing" :key="m.id" v-tip="m.why" class="text-fail" data-take-missing>no video from {{ m.label }}</span>
        <span v-if="!t.quality.grade" class="ml-auto text-muted-foreground">not read yet: Clip ▸ Re-read from Footage reads it</span>
        <span v-else v-tip="{ label: GRADES[t.quality.grade].say, description: `Body motion only: feet slide ${t.quality.skate} m/s, jitter ${t.quality.jitter} m/s², floating ${((t.quality.floating ?? 0) * 100).toFixed(0)}% of the time. The face and hands are not judged.` }" class="ml-auto font-bold" :class="{ clean: 'text-good', fixed: 'text-weak', flagged: 'text-fail', excluded: 'text-fail' }[t.quality.grade]">Body: {{ GRADES[t.quality.grade].label }}</span>
        <a :href="videoOf(t)" target="_blank" class="text-select">video</a>
        <button v-tip="{ command: 'clip.delete', label: 'Delete Take' }" type="button" class="rounded-widget p-0.5 text-muted-foreground hover:bg-widget-hover hover:text-text-hi" data-take-remove @click="deleteTake(t.id)"><X class="size-3.5" /></button>
      </div>
    </div>
  </div>
</template>
