// node src/mocap/sync.test.mjs: a person swinging an arm fast, seen by the main camera at 30 fps and by one beside it
// at 12 fps. Joints placed from both against where they truly were: with steady clocks, the side camera read between
// its samples on a line or on the curve; with its clock drifting 40 ms late over a minute, read at the calibrated
// offset or at the one kept in step live; a start not known found from the content.
import assert from 'node:assert/strict';
import { around, sampleAround, triangulate, picturePoint } from './triangulate.js';
import { clockOf, stepped, refit, startOf, WINDOW } from './sync.js';

// (the body's 33 points standing 3 m ahead, y down; the right arm circling at 1.5 turns a second, 0.5 m round)
const STAND = Array.from({ length: 33 }, (_, j) => [((j % 2) - 0.5) * 0.3, -0.7 + (1.6 * j) / 32, 3 + 0.05 * Math.sin(j)]);
const SHOULDER = 12, ELBOW = 14, WRIST = 16, HAND = [18, 20, 22];
function bodyAt(t, chirp = 0) {
  const sway = 0.3 * Math.sin(0.5 * t), a = 2 * Math.PI * (1.5 * t + chirp * t * t), at = STAND.map(([x, y, z]) => [x + sway, y, z]);
  const s = at[SHOULDER], circle = (r) => [s[0] - 0.1 - r * Math.cos(a), s[1] + r * Math.sin(a), s[2] - 0.2];
  at[ELBOW] = circle(0.25); at[WRIST] = circle(0.5); for (const j of HAND) at[j] = circle(0.58);
  return at;
}
const look = (C, z) => { const y = [0, 1, 0], x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]], R = [x, y, z]; return { R, t: R.map((r) => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2])), f: 1.2, aspect: 16 / 9, offset: 0 }; };
const main = look([0, 0, 0], [0, 0, 1]), side = look([3, 0, 3], [-1, 0, 0]);
// (a pixel's noise, the same every run)
let seed = 1; const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) / 540;
const seenBy = (cam, t, time, chirp) => ({ time, body: { image: bodyAt(t, chirp).map((X) => picturePoint(cam, X).map((v) => v + noise())), seen: Array(33).fill(1) } });

const SECONDS = 60, mains = Array.from({ length: SECONDS * 30 }, (_, k) => seenBy(main, k / 30, k / 30));
const sidesFor = (late) => Array.from({ length: SECONDS * 12 }, (_, k) => { const t = k / 12 + 0.013; return seenBy(side, t, t + late(t)); });
const steady = sidesFor(() => 0), drifting = sidesFor((t) => 0.04 * t / SECONDS);

function run({ sides, linear = false, live = false }) {
  const clock = clockOf(0), errors = [], wrists = [];
  const fitting = [];
  let fitTime = 0;
  // (this process's own time, so the tests running beside it in the gate do not count)
  const cpuMs = () => process.cpuUsage().user / 1000;
  for (const [k, m] of mains.entries()) {
    const t = m.time, have = sides.filter((s) => s.time <= t + 0.1 && s.time > t - WINDOW);
    if (live) { const started = cpuMs(), before = clock.fitted; refit(clock, t, mains.slice(Math.max(0, k - 150), k + 1), have, [main, side]); fitTime += cpuMs() - started; if (clock.fitted !== before) fitting.push(t); stepped(clock, t); }
    const s = sampleAround(around(have, t + clock.at), linear);
    if (!s?.body || t < SECONDS / 2) continue;
    const truth = bodyAt(t);
    for (let j = 0; j < 33; j++) {
      const X = triangulate([{ cam: main, at: m.body.image[j], w: 1 }, { cam: side, at: s.body.image[j], w: 1 }], Infinity)?.X;
      if (!X) continue;
      const e = Math.hypot(X[0] - truth[j][0], X[1] - truth[j][1], X[2] - truth[j][2]) * 1000;
      errors.push(e); if (j === WRIST) wrists.push(e);
    }
  }
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return { mean: mean(errors), wrist: mean(wrists), late: clock.at * 1000, fitMs: fitting.length ? fitTime / fitting.length : 0 };
}
const results = { 'steady, on a line': run({ sides: steady, linear: true }), 'steady, on the curve': run({ sides: steady }), 'drifting, calibrated offset': run({ sides: drifting }), 'drifting, kept in step': run({ sides: drifting, live: true }) };
for (const [name, r] of Object.entries(results)) console.log(`sync ${name}: joints ${r.mean.toFixed(1)} mm, wrist ${r.wrist.toFixed(1)} mm, offset at the end ${r.late.toFixed(1)} ms${r.fitMs ? `, a fit ${r.fitMs.toFixed(2)} ms (mean CPU)` : ''}`);
const kept = results['drifting, kept in step'];
assert.ok(results['steady, on the curve'].wrist < 0.85 * results['steady, on a line'].wrist, 'the curve keeps a fast swing better than a line');
assert.ok(Math.abs(kept.late - 40) < 5, `the offset follows the drift (${kept.late.toFixed(1)} ms at the end, 40 true)`);
assert.ok(kept.wrist < 0.5 * results['drifting, calibrated offset'].wrist, 'kept in step, the fast wrist is placed far better');
// (a fit never costs a frame: under half of one at 60 fps, with the gate's other tests running beside it)
assert.ok(kept.fitMs < 8, `a fit is quick (${kept.fitMs.toFixed(2)} ms)`);
// (a video beside the main one begun 1.234 s after it, its start not known: found from what both see, the arm
// circling ever faster, as no two moments of a take look alike)
const LATER = 1.234, CHIRP = 0.05;
const unsynced = Array.from({ length: 20 * 12 }, (_, k) => { const t = k / 12 + LATER; return seenBy(side, t, t - LATER, CHIRP); });
const found = startOf(Array.from({ length: 20 * 30 }, (_, k) => seenBy(main, k / 30, k / 30, CHIRP)), unsynced, [main, side]);
console.log(`sync a start not known: found ${found.toFixed(3)} s, ${LATER} true`);
assert.ok(Math.abs(found - LATER) < 0.02, 'a start not known is found from the content');
console.log('sync ok');
