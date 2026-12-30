<script setup>
// The Room view: the calibrated cameras, the marker sheets and landmarks they share, and your skeleton among them, on
// the floor, seen from a point you orbit (drag), zoom (wheel) and reset (double-click), as the 3D Viewport does. Seen from
// the main camera's axes; a camera set aside after a move is drawn as moving.
import { onBeforeUnmount, onMounted, reactive, useTemplateRef } from 'vue';
import { several } from './views.js';
import { capture, latest } from './capture.js';
import { moves } from './moved.js';
import { BODY } from './bones.js';
import { rebase, mulv, tmulv, centreOf } from './triangulate.js';
import { add, sub, scale, dot, cross, unit } from './solve.js';

// (a take's rig, main camera and body at a moment, as review.js gives them; else what is calibrated and read now)
const props = defineProps({ rig: { type: Object, default: undefined }, camera: { type: String, default: undefined }, body: { type: Array, default: undefined } });
const canvas = useTemplateRef('canvas');
// (the orbit: turn about up and tilt, radians; distance, m)
const HOME = { yaw: 0.6, tilt: 0.5, distance: 6 };
const orbit = reactive({ ...HOME });
const colour = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
// (the frustum's depth drawn, m; the floor's rings, m)
const FRUSTUM = 0.35, RINGS = [1, 2, 3, 4, 5];

function draw() {
  const c = canvas.value, rig = props.rig ?? several.rig; if (!c || !rig) return;
  const { width, height } = c.getBoundingClientRect(), dpr = devicePixelRatio;
  if (c.width !== Math.round(width * dpr)) { c.width = Math.round(width * dpr); c.height = Math.round(height * dpr); }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, width, height);
  const at = Math.max(0, rig.cameras.findIndex((cam) => cam.id === (props.camera ?? capture.camera))), placed = rebase(rig, at), main = rig.cameras[at];
  // (points kept in the rig's axes into the main camera's)
  const inMain = (X) => add(mulv(main.R, X), main.t);
  const up = placed.floor ? placed.floor.up : [0, -1, 0], body = props.body !== undefined ? props.body : latest.value?.room, hips = body?.[23] && body?.[24] ? scale(add(body[23], body[24]), 0.5) : null;
  const centres = placed.cameras.map(centreOf), middle = hips ?? scale(centres.reduce(add), 1 / centres.length);
  const ground = (X) => (placed.floor ? sub(X, scale(up, dot(up, X) + placed.floor.height)) : X);
  const target = hips ?? ground(middle);
  // (the eye: about the target, its forward the main camera's look laid flat)
  const ahead = unit(sub([0, 0, 1], scale(up, dot(up, [0, 0, 1])))), side = cross(up, ahead);
  const way = add(add(scale(ahead, -Math.cos(orbit.tilt) * Math.cos(orbit.yaw)), scale(side, Math.cos(orbit.tilt) * Math.sin(orbit.yaw))), scale(up, Math.sin(orbit.tilt)));
  const eye = add(target, scale(way, orbit.distance)), fw = scale(way, -1), right = unit(cross(fw, up)), down = cross(fw, right), f = 0.9 * height;
  const shown = (X) => { const d = sub(X, eye), z = dot(d, fw); return z > 0.05 ? [width / 2 + f * dot(d, right) / z, height / 2 + f * dot(d, down) / z] : null; };
  const line = (a, b) => { const p = shown(a), q = shown(b); if (p && q) { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); } };
  const text = (X, words) => { const p = shown(X); if (p) g.fillText(words, p[0] + 6, p[1] - 6); };
  g.font = '11px system-ui, sans-serif'; g.lineWidth = 1;
  // the floor: rings round where you stand
  const floorAt = ground(target);
  g.strokeStyle = colour('--outline');
  for (const r of RINGS) { g.beginPath(); for (let k = 0; k <= 48; k++) { const a = (k / 48) * 2 * Math.PI, p = shown(add(floorAt, add(scale(ahead, r * Math.cos(a)), scale(side, r * Math.sin(a))))); if (p) g[k ? 'lineTo' : 'moveTo'](...p); } g.stroke(); }
  // landmarks
  g.fillStyle = colour('--muted-foreground');
  for (const m of rig.landmarks ?? []) { const p = shown(inMain(m.X)); if (p) g.fillRect(p[0] - 1, p[1] - 1, 2, 2); }
  // marker sheets
  g.strokeStyle = g.fillStyle = colour('--weak');
  for (const s of rig.sheets?.places ?? []) { const q = s.corners.map(inMain); q.forEach((X, k) => line(X, q[(k + 1) % 4])); text(q[0], `${s.id + 1}`); }
  // cameras: each a frustum to its picture's corners, named
  placed.cameras.forEach((cam, k) => {
    const C = centres[k], corner = ([x, y]) => add(C, tmulv(cam.R, [((x - 0.5) * cam.aspect) / cam.f * FRUSTUM, (y - 0.5) / cam.f * FRUSTUM, FRUSTUM]));
    const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(corner);
    g.strokeStyle = g.fillStyle = moves[cam.id] && moves[cam.id].state !== 'placed' ? colour('--weak') : k === at ? colour('--select') : colour('--foreground');
    q.forEach((X, i) => { line(C, X); line(X, q[(i + 1) % 4]); });
    text(C, several.views.find((v) => v.id === cam.id)?.label ?? cam.label ?? cam.id);
  });
  // what is shown, or how landmarks come
  const marks = rig.landmarks?.length ?? 0, sheets = rig.sheets?.places?.length ?? 0;
  g.fillStyle = colour('--muted-foreground'); g.font = '12px system-ui, sans-serif';
  g.fillText(`${placed.cameras.length} cameras · ${sheets} sheets · ${marks} landmarks`, 10, height - 26);
  g.fillText(marks ? 'Drag to turn, wheel to zoom, double-click to go back' : 'Landmarks appear as the cameras agree on corners around you; a patterned floor helps', 10, height - 10);
  // you
  if (body) {
    g.strokeStyle = g.fillStyle = colour('--good'); g.lineWidth = 2;
    for (const [a, b] of BODY) if (body[a] && body[b]) line(body[a], body[b]);
    if (placed.floor && hips) { g.lineWidth = 1; g.setLineDash([3, 3]); line(hips, ground(hips)); g.setLineDash([]); }
  }
}

let frame = 0;
const loop = () => { draw(); frame = requestAnimationFrame(loop); };
onMounted(() => { frame = requestAnimationFrame(loop); });
onBeforeUnmount(() => cancelAnimationFrame(frame));
// (drag turns, the wheel zooms, a double-click goes home)
function drag(e) {
  const move = (m) => { orbit.yaw -= m.movementX * 0.008; orbit.tilt = Math.max(-1.4, Math.min(1.5, orbit.tilt + m.movementY * 0.008)); };
  const stop = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', stop); };
  addEventListener('pointermove', move); addEventListener('pointerup', stop); e.preventDefault();
}
const zoom = (e) => { orbit.distance = Math.max(1, Math.min(30, orbit.distance * Math.exp(e.deltaY * 0.001))); };
</script>

<template>
  <canvas ref="canvas" class="size-full cursor-grab active:cursor-grabbing" data-mocap-room @pointerdown="drag" @wheel.prevent="zoom" @dblclick="Object.assign(orbit, HOME)" />
</template>
