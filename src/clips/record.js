// Recording into the Clip shown, from the playhead: everything the camera captures (the body with its fingers, and the
// face), solved into one Clip of its own in Global's "recorded" dataset and placed on a new track where the playhead
// was. The Clip shown plays on meanwhile. A video read frame by frame lands the same way. The 3D Viewport frames what
// the person wants to watch with its own Head, Torso and Body views.
import { z } from 'zod';
import { run, saving, state } from '@/aya.js';
import { defineCommand } from '@/core/commands.js';
import { capture, setupNow, startCamera, startRecording, stopRecording } from '@/mocap/capture.js';
import { keepTake } from '@/mocap/takes.js';
import { session, fitCapture, mocapLayer } from '@/mocap/session.js';
import { followed } from '@/playground/character.js';
import { setView } from '@/playground/camera.js';
import { viewport } from '@/viewport/stage.js';
import { clipEditor } from './editor.js';
import { faceData } from './face.js';
import { staged } from './clips.commands.js';
import { clipKeys } from './library.js';
import { weightsOf } from '@/mocap/match.js';

export const DATASET = 'mocap';
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');

// the 3D Viewport's Free view on the followed Character's joint, from in front of it (its front: across its hips, turned
// a quarter about up)
export function frameJoint(joint, distance, lift = 0) {
  const p = followed(), names = p?.model.skeleton.names ?? [], [i, l, r] = [joint, 'LeftHip', 'RightHip'].map((n) => names.indexOf(n));
  if (!p?.joints || [i, l, r].some((k) => k < 0)) return;
  const across = [0, 2].map((k) => p.joints[l][k] - p.joints[r][k]);
  setView('free');
  const cam = viewport.camera, [x, y, z] = p.joints[i]; cam.target.set(x, y + lift, z);
  Object.assign(cam, { radius: distance, alpha: Math.atan2(-across[0], across[1]), beta: Math.PI / 2 - 0.08 });
}

let video = null;
async function cameraOn() {
  if (capture.source === 'camera') return;
  fitCapture();
  video = session.video ?? (video ?? Object.assign(document.createElement('video'), { muted: true, playsInline: true }));
  await startCamera(video);
}

defineCommand({
  name: 'clip.record', label: 'Record', effect: 'view',
  describe: 'Record from the camera into the Clip shown, from the playhead onto a new track, while it plays; again to stop. It keeps the body, its fingers and the face, as the camera saw them',
  input: z.object({}),
  run: () => (clipEditor.recording ? stop() : record()),
});
async function record() {
  await cameraOn();
  const missing = await startRecording();
  clipEditor.recording = { start: clipEditor.time, status: missing.length ? `Recording without ${missing.map((m) => `${m.label} (${m.why})`).join(', ')}` : 'Recording' };
  await run('clip.play', { on: true });
}
async function stop() {
  const { start } = clipEditor.recording;
  clipEditor.recording = { start, status: 'Solving', solving: true };
  await run('clip.play', { on: false });
  try { await keepInClip(await stopRecording(), start); } finally { clipEditor.recording = null; }
}

// A capture kept as one Clip, a strip of the Clip shown at `start`: the body as a take (with its video and checks) where
// the camera saw one, the face where it saw one; a take read again into its Clip in place. The take keeps the pace it
// was performed at; its strip plays it back at full speed. `here` keeps the Clip in the project, not Global, and
// no strip of it. Its take's id
// Every channel is kept as captured; the capture mask painted on the Mocap layer is kept as the Clip's influence.
export async function keepInClip(read, start, settings = {}, { here = false } = {}) {
  const s = mocapLayer.value?.settings, weights = s ? Object.fromEntries(Object.entries(weightsOf(s.match, s.weights)).filter(([, w]) => w < 1)) : null;
  const take = await keepTake(read, { ...setupNow(), detail: 'face', ...settings }).catch(() => null), face = faceData(read.samples);
  if (!take && !face) throw new Error('the camera saw no one in that take');
  const key = `${DATASET}/${take ?? `face-${stamp()}`}`;
  if (!clipKeys(state.value).includes(key)) {
    if (face) staged.set(key, Object.fromEntries(Object.entries({ face: face.face, shapes: face.shapes, expression: face.expression, body: !take && face.body }).filter(([, v]) => v)));
    await run('clip.new', { key, here, ...(take && { take }), ...(face && { staged: key }) });
    if (Object.keys(weights ?? {}).length) await run('clip.influence_set', { path: `clips["${key}"]`, weights });
    if (!here) await run('clip.strip_add', { path: clipEditor.path || undefined, clip: key, start, speed: 1 / clipEditor.pace });
    await run('clip.change_frame', { time: start });
  }
  // (a recording is saved as it is kept, as its video is: never lost to a reload)
  await saving.saveOnly([`clips/${key}`, `global:clips/${key}`, ...(take ? [`takes/${take}`] : [])]);
  return take;
}
