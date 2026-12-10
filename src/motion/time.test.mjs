// node src/motion/time.test.mjs: each Time preset steps motion by the real time frames cover (240 Hz paced by 4,
// 30 fps, a 200 ms hitch, variable refresh jitter), within what it is meant to drop; a press acts once; replays keep
// real time at any rate; the pose drawn between steps is a rotation
import assert from 'node:assert/strict';
import { TIME_PRESETS, TimeSettings, createStepper, presetTime, between } from './time.js';

// (a seeded sequence, so jitter is the same every run)
const seeded = (seed) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const jitter = seeded(7);
const SEQUENCES = {
  'paced 240 Hz by 4': Array(240).fill(4 / 240),
  '240 Hz': Array(480).fill(1 / 240),
  '30 fps': Array(60).fill(1 / 30),
  '200 ms hitch': [...Array(60).fill(1 / 60), 0.2, ...Array(60).fill(1 / 60)],
  'variable refresh': Array.from({ length: 200 }, () => 0.007 + 0.018 * jitter()),
};
const PRESS_AT = 9;
const sum = (a) => a.reduce((x, y) => x + y, 0);

function play(settings, elapsed) {
  const stepper = createStepper(), steps = [];
  let dropped = 0;
  elapsed.forEach((e, i) => {
    const frame = stepper.frame(e, settings, { velocity: [0, 1], ...(i === PRESS_AT && { action: 'jump' }) });
    steps.push(...frame.steps); dropped += frame.dropped;
    assert.ok(frame.alpha >= 0 && frame.alpha <= 1, 'alpha within a step');
  });
  return { motion: sum(steps.map(([dt]) => dt)), presses: steps.filter(([, i]) => i.action).length, dropped, steps };
}
// (a frame's capacity: the time it can play, past which a preset that drops lets time go)
const capacity = (s) => (s.mode === 'fixed' ? s.substeps / s.rate : s.mode === 'variable' ? s.step : s.substeps * s.step);

for (const id of Object.keys(TIME_PRESETS)) {
  const s = presetTime(id);
  for (const [name, elapsed] of Object.entries(SEQUENCES)) {
    const real = sum(elapsed), { motion, presses, dropped } = play(s, elapsed), what = `${id}, ${name}`;
    // what a frame cannot play is dropped only where the preset drops
    const over = s.behind === 'drop' ? sum(elapsed.map((e) => Math.max(0, e - capacity(s)))) : 0;
    assert.ok(Math.abs(real - over - motion) <= 1 / (s.mode === 'fixed' ? s.rate : 1e3) + 1e-9, `${what}: motion ${motion.toFixed(4)} s for ${real.toFixed(4)} s real, ${over.toFixed(4)} s meant to drop`);
    assert.ok(Math.abs(dropped - over) < 1e-6, `${what}: dropped ${dropped.toFixed(4)} s, meant ${over.toFixed(4)}`);
    assert.equal(presses, 1, `${what}: one press acts once`);
  }
}

// each mode in its plain settings keeps real time over a paced 240 Hz display and over 30 fps
for (const mode of ['variable', 'substeps', 'fixed']) {
  const s = TimeSettings.parse({ mode, step: 0.05 });
  for (const name of ['paced 240 Hz by 4', '30 fps']) assert.ok(Math.abs(play(s, SEQUENCES[name]).motion - sum(SEQUENCES[name])) < 1 / 60 + 1e-9, `${mode}, ${name}`);
}

// a press on a frame with no step (fixed 60 Hz steps on a 240 Hz display) acts on the next step, once
{
  const s = presetTime('smooth'), stepper = createStepper(), got = [];
  for (let i = 0; i < 8; i++) got.push(...stepper.frame(1 / 240, s, { velocity: [0, 0], ...(i === 1 && { action: 'jump' }) }).steps);
  assert.equal(got.filter(([, i]) => i.action === 'jump').length, 1);
}
// a press on the last step, or on every step of its frame
{
  const steps = (press) => createStepper().frame(0.2, TimeSettings.parse({ press }), { action: 'use', offer: 'vault' }).steps;
  assert.deepEqual(steps('last').map(([, i]) => i.action ?? null), [null, null, null, 'use']);
  assert.deepEqual(steps('every').map(([, i]) => i.offer), ['vault', 'vault', 'vault', 'vault']);
}
// catching up plays what a hitch owes over the next frames, within the substep limit
{
  const s = TimeSettings.parse({ mode: 'fixed', rate: 60, substeps: 2, behind: 'catch_up' }), stepper = createStepper();
  const counts = [0.2, 1 / 60, 1 / 60, 1 / 60, 1 / 60, 1 / 60, 1 / 60, 1 / 60, 1 / 60, 1 / 60, 1 / 60, 1 / 60].map((e) => stepper.frame(e, s).steps.length);
  assert.ok(counts.every((n) => n <= 2), 'within the limit');
  assert.equal(sum(counts), 12 + 11, 'every step the hitch owed is played');
}
// a time scale: motion at half or twice the real time; a hitch past the longest frame counts as the longest
assert.ok(Math.abs(play(TimeSettings.parse({ scale: 0.5 }), SEQUENCES['30 fps']).motion - 1) < 1e-9);
assert.ok(Math.abs(play(TimeSettings.parse({ scale: 2, substeps: 8 }), SEQUENCES['30 fps']).motion - 4) < 1e-9);
assert.ok(Math.abs(play(TimeSettings.parse({ behind: 'catch_up', substeps: 8 }), [30]).motion - 0.25) < 1e-9);

// a recording kept at any rate replays at real speed: a 30 fps tape on a 240 Hz display, a 240 Hz one at 30 fps
for (const [kept, shown] of [[1 / 30, 1 / 240], [1 / 240, 1 / 30]]) {
  const tape = Array.from({ length: Math.round(2 / kept) }, (_, i) => [kept, { velocity: [0, 1], n: i }]), stepper = createStepper(), s = presetTime('default');
  let played = 0;
  for (let t = 0; t < 1 - 1e-9; t += shown) played += sum(stepper.replay(shown, s, tape).steps.map(([dt]) => dt));
  assert.ok(Math.abs(played - 1) <= kept + 1e-9, `kept every ${(kept * 1000).toFixed(1)} ms, shown every ${(shown * 1000).toFixed(1)} ms: ${played.toFixed(3)} s in 1 s`);
}

// the pose drawn halfway between two steps: positions and heading halfway (across ±π), rotations unit length
{
  const q = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)], a = { at: [0, 0, 0], heading: 3, pose: Float32Array.from([...q(0), ...q(1)]) };
  const b = { at: [2, 0, 4], heading: -3, pose: Float32Array.from([0, 0, 0, -1, ...q(2)]) }, mid = between(a, b, 0.5);
  assert.deepEqual(mid.at, [1, 0, 2]);
  assert.ok(Math.abs(Math.abs(mid.heading) - Math.PI) < 1e-9, 'the short way round');
  for (let j = 0; j < 2; j++) assert.ok(Math.abs(Math.hypot(...mid.pose.slice(4 * j, 4 * j + 4)) - 1) < 1e-6);
  assert.ok(Math.abs(mid.pose[7] - Math.cos(0.75)) < 1e-6, 'a rotation halfway');
  assert.ok(Math.abs(Math.abs(mid.pose[3]) - 1) < 1e-6, 'a quaternion and its negative are one rotation');
  assert.equal(between(a, b, 1), b);
}

// slow motion asked by the motion (ctx.time.scale): a factor eased 1 to 0.3 and back by motion time, read at each
// frame's last step, owes real time times that factor; every step still its length, nothing dropped or doubled, a press
// once; and a tape replayed at the factor its steps asked keeps the real time it was played in
{
  const ramp = (t) => (t < 0.3 ? 1 : t < 0.6 ? 1 - 0.7 * (t - 0.3) / 0.3 : t < 1.2 ? 0.3 : t < 1.5 ? 0.3 + 0.7 * (t - 1.2) / 0.3 : 1);
  for (const id of Object.keys(TIME_PRESETS)) {
    const s = presetTime(id), stepper = createStepper(), elapsed = [...SEQUENCES['variable refresh'], ...SEQUENCES['variable refresh']], tape = [], factors = [];
    let clock = 0, factor = 1, owedMotion = 0, presses = 0;
    elapsed.forEach((e, i) => {
      owedMotion += Math.min(e, s.longest) * s.scale * factor;
      const frame = stepper.frame(e, s, { velocity: [0, 1], ...(i === PRESS_AT && { action: 'jump' }) }, factor);
      for (const [dt, intent] of frame.steps) {
        assert.ok(dt > 0 && dt <= Math.max(s.step, 1 / s.rate) + 1e-9, `${id}: a step keeps its length (${dt})`);
        clock += dt; factor = ramp(clock); tape.push([dt, intent]); factors.push(factor);
        if (intent.action) presses++;
      }
      owedMotion -= frame.dropped;
    });
    assert.equal(presses, 1, `${id}: a press once`);
    assert.ok(Math.abs(owedMotion - clock) <= 1 / (s.mode === 'fixed' ? s.rate : 1e3) + 1e-9, `${id}: motion ${clock.toFixed(4)} s for ${owedMotion.toFixed(4)} s owed`);
    assert.ok(clock > 1.5, `${id}: it played through the ramp (${clock.toFixed(2)} s)`);
    // (replayed a frame of 1/60 s at a time, each frame at the factor its last step asked)
    const replayer = createStepper(), played = [];
    let real = 0, kept = 1;
    const queue = [...tape];
    while (queue.length && real < 10) {
      const { steps } = replayer.replay(1 / 60, s, queue, kept); real += 1 / 60;
      played.push(...steps); if (steps.length) kept = factors[played.length - 1];
    }
    assert.deepEqual(played, tape, `${id}: the tape replayed whole, in order`);
    const live = elapsed.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(real - live) < 0.12, `${id}: replayed in ${real.toFixed(3)} s real, played live in ${live.toFixed(3)} s`);
  }
}

// the presets parse whole: each a Time with every setting
for (const id of Object.keys(TIME_PRESETS)) assert.ok(TimeSettings.safeParse(presetTime(id)).success, id);
assert.equal(presetTime('low-end-mobile').pacing.cap, 30);
assert.equal(presetTime('default').pacing.mode, 'adaptive');
console.log('time: ok');
