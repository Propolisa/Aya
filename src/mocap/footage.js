// Camera moves found in a take's footage as it is read again, the way they are found live (moved.js) but knowing the
// whole take: each camera's room compared at every LOOK s of its video, the move timed to the picture it began at, and
// the camera placed again from every frame after it settled, not just those seen before it was placed live. Gives the
// rig the take is placed by as it changed.
import { sceneOf, personBox, detailed } from './scene.js';
import { slidFrom, settled, turnedBack, placingOf } from './moved.js';
import { triangulate, seesJoint, around, sampleAround } from './triangulate.js';
import { sampson } from './relocate.js';

// (s between the pictures compared; the joints a placing reads)
export const LOOK = 0.5;
const JOINTS = [0, 2, 5, 7, 8, 13, 14, 15, 16, 25, 26, 27, 28];

// The rig as each camera moved in the footage (`rig`: the take's, { floor, cameras }, the main one first; `cameras`: each
// { greys: [{ time, grey }] its pictures, samples } on the main camera's clock, in the rig's order): each change { time,
// rig } from the take's start, none where no camera moved. One camera is placed again at a time.
export function rigsFromFootage(rig, cameras) {
  const changes = [];
  cameras.forEach((camera, k) => {
    if (!rig.cameras[k]) return;
    const scenes = camera.greys.map(({ time, grey }) => ({ time, scene: sceneOf(grey, personBox(sampleAt(camera.samples, time))) })).filter((s) => detailed(s.scene));
    let ref = scenes[0]?.scene, cam = rig.cameras[k];
    for (let i = 1; i < scenes.length - 1; i++) {
      if (!slidFrom(ref, scenes[i].scene) || !slidFrom(ref, scenes[i + 1].scene)) continue;
      // (moved since the last picture that matched; settled at the first of two pictures in a row alike)
      const movedAt = scenes[i - 1].time + LOOK / 2;
      changes.push({ time: movedAt, k, cam: null });
      let s = i + 1; while (s < scenes.length - 1 && !settled(scenes[s].scene, scenes[s + 1].scene)) s++;
      if (s >= scenes.length - 1) break;
      const from = scenes[s].time, next = scenes.findIndex((o, n) => n > s && slidFrom(scenes[s].scene, o.scene)), until = next < 0 ? Infinity : scenes[next - 1].time;
      const placed = placingOf(cam, { ...gathered(rig, cameras, k, movedAt, from, until), from: turnedBack(cam, ref, scenes[s].scene) });
      if (placed) { changes.push({ time: from, k, cam: placed }); cam = placed; ref = scenes[s].scene; }
      i = next < 0 ? scenes.length : next - 1;
    }
  });
  // (the rig from each change on: every camera as its latest change left it)
  const now = [...rig.cameras];
  return changes.sort((a, b) => a.time - b.time).map(({ time, k, cam }) => { now[k] = cam; return { time, rig: { floor: rig.floor, cameras: [...now] } }; });
}

// camera k's sample nearest `time` (its own samples, on the main clock)
const sampleAt = (samples, time) => { const { a, b } = around(samples, time); return [a, b].filter(Boolean).sort((x, y) => Math.abs(x.time - time) - Math.abs(y.time - time))[0]; };
// What camera k saw of the person from `from` to `until` (s), paired with where the other cameras place them: joints
// two or more place ({ pairs, noise }), joints one other sees with it (twos), and how well they agreed before it moved
// (`movedAt`); at most MOST of each, spread over the time
const MOST = 3000;
function gathered(rig, cameras, k, movedAt, from, until) {
  const pairs = [], noise = [], twos = [], twoNoise = [], volume = [], offset = (n) => rig.cameras[n]?.offset ?? 0;
  for (const sample of cameras[k].samples) {
    const before = sample.time < movedAt;
    if (!sample.body || sample.time >= until || (!before && sample.time < from)) continue;
    for (const j of JOINTS) {
      if (!seesJoint(sample.body, j)) continue;
      const others = cameras.flatMap((c, n) => {
        const o = n !== k && rig.cameras[n] && sampleAround(around(c.samples, sample.time - offset(k) + offset(n)));
        return o?.body && seesJoint(o.body, j) ? [{ cam: rig.cameras[n], at: o.body.image[j], w: o.body.seen[j] }] : [];
      });
      if (others.length === 1) {
        if (before) twoNoise.push(Math.abs(sampson(others[0].cam, others[0].at, rig.cameras[k], sample.body.image[j]) * rig.cameras[k].f));
        else twos.push({ other: others[0], at: sample.body.image[j] });
      }
      if (others.length < 2 || before) continue;
      const r = triangulate(others); if (!r) continue;
      pairs.push({ X: r.X, at: sample.body.image[j] }); noise.push(r.error); volume.push(r.X);
    }
  }
  const spread = (list) => list.filter((_, i) => i % Math.ceil(list.length / MOST) === 0);
  return { pairs: spread(pairs), noise, twos: spread(twos), twoNoise, volume: spread(volume) };
}
