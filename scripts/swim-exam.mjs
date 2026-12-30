// The Swimmer examined as a player drives it, against the swimmers in the footage: every stick direction, sudden and
// gradual changes of way, stops, restarts and a burst. Per part: how well travel follows the stick (speed against the
// ask, the way against the asked way, seconds to 90% of the asked speed), how fast it turns, how much the body wobbles
// (its roll and pitch speed, yaw left out) and its joints' acceleration; the same wobble and turn measured on the swim
// set's own swimmers, and how fast the body's attitude (its spine's tilt from upright, over half a second) changes. Keeps the play as the Recording try-swim/exam and its numbers and path in data/exams/swim.json.
// Usage: node scripts/swim-exam.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readProject, projectRoot, GLOBAL } from '../server/blocks.js';
import { setupOf, recordingOf } from './recordings.mjs';
import { speedsFor } from '../src/input/intent.js';
import { gaitScale } from '../src/motion/runtime.js';
import '../src/training/host.node.mjs';
import { readFrames } from '../src/training/pipeline/twins.js';
import { targetSkeleton } from '../src/corpus/retarget.js';
import { worldJoints } from '../src/corpus/analysis.js';
import { measures } from './swim-measures.mjs';
import { POOL_OPEN as OPEN } from '../src/scenes/pool.js';

const FPS = 30, dt = 1 / FPS, DEG = 180 / Math.PI, SWIM = join(import.meta.dirname, '..', 'data', 'mocap', 'swim');
const { sub, norm, unit, cross, dot, q, bodyFrames, turns } = measures(FPS);

// ---- the footage's swimmers: the swim set's spans on the Character's own skeleton
const { real, ...skel } = await targetSkeleton(), index = JSON.parse(readFileSync(join(SWIM, 'index.json'), 'utf8')).motions;
const seen = { wobble: [], turn: [], attitude: [] };
for (const m of index.filter((_, i) => i % 4 === 0)) {
  const frames = await readFrames({ name: m.file, set: 'swim', file: m.file }, readFileSync(join(SWIM, m.file), 'utf8'));
  const t = turns(bodyFrames(frames.map((f) => worldJoints(f, skel)), skel.names));
  seen.wobble.push(...t.wobble); seen.turn.push(...t.turn); seen.attitude.push(...t.attitude);
}

// ---- the Swimmer, asked as a player's pushes ask (input/intent.js), in the Pool's open water facing east
const data = readProject(projectRoot('try-swim')), settings = { version: 'play', data }, setup = await setupOf(settings, 'character:swimmer', 'pool');
const { walk, run, fastest } = speedsFor(gaitScale(setup.model)), parts = [], inputs = [];
const hold = (name, seconds, way) => { parts.push({ name, from: inputs.length, to: inputs.length + Math.round(seconds * FPS) }); for (let t = 0; t < seconds; t += dt) inputs.push([dt, { velocity: way(t), style: {} }]); };
const toward = (deg, speed) => () => [speed * Math.sin(deg / DEG), speed * Math.cos(deg / DEG)];
const still = () => [0, 0];
for (let a = 0; a < 360; a += 45) { hold(`push ${a}°`, 3, toward(90 + a, run)); hold('let go', 1.5, still); }
hold('east', 3, toward(90, run)); hold('snap 90° north', 3, toward(0, run)); hold('snap 180° south', 3, toward(180, run)); hold('let go', 1.5, still);
hold('gradual circle', 2 * Math.PI / 0.5, (t) => [run * Math.sin(Math.PI / 2 + 0.5 * t), run * Math.cos(Math.PI / 2 + 0.5 * t)]);
hold('figure eight, left', Math.PI / 0.8 * 2, (t) => [run * Math.sin(0.8 * t), run * Math.cos(0.8 * t)]);
hold('figure eight, right', Math.PI / 0.8 * 2, (t) => [run * Math.sin(-0.8 * t), run * Math.cos(-0.8 * t)]);
hold('let go', 2, still); hold('slow', 3, toward(270, walk)); hold('burst', 3, toward(270, fastest)); hold('let go', 2, still);

const at = [OPEN[0], setup.world.ground(OPEN[0], OPEN[2]), OPEN[2]], body = setup.make(at, Math.PI / 2), names = setup.model.skeleton.names, played = [];
for (const [step, intent] of inputs) {
  const was = [...at]; body.update(step, { intent, world: setup.world }).root.delta.forEach((v, k) => (at[k] += v));
  const seen = body.inspect();
  played.push({ at: [...at], velocity: [(at[0] - was[0]) / step, (at[2] - was[2]) / step], asked: intent.velocity, joints: seen.joints.map((j) => [...j]), clip: seen.atom });
}
const frames = bodyFrames(played.map((p) => p.joints), names), { wobble, turn, attitude } = turns(frames);
const smoothVelocity = (i) => { const lo = Math.max(0, i - 7), hi = Math.min(played.length, i + 8), v = [0, 0]; for (let k = lo; k < hi; k++) { v[0] += played[k].velocity[0] / (hi - lo); v[1] += played[k].velocity[1] / (hi - lo); } return v; };
const accel = (i) => played[i].joints.map((j, b) => norm(j.map((v, k) => (played[i + 1].joints[b][k] - 2 * v + played[i - 1].joints[b][k]) * FPS * FPS - (played[i + 1].at[k] - 2 * played[i].at[k] + played[i - 1].at[k]) * FPS * FPS * (k === 1 ? 0 : 1))));
const report = parts.map(({ name, from, to }) => {
  const asked = played[from].asked, speed = norm(asked), settled = [], reach = [];
  for (let i = from; i < to; i++) {
    const v = smoothVelocity(i), a = played[i].asked;
    if (i >= (from + to) / 2) settled.push({ ratio: norm(a) ? norm(v) / norm(a) : norm(v), off: norm(a) ? Math.abs(Math.atan2(v[0] * a[1] - v[1] * a[0], v[0] * a[0] + v[1] * a[1])) * DEG : 0 });
    if (speed && norm(v) >= 0.9 * speed && !reach.length) reach.push((i - from) / FPS);
  }
  const span = (xs) => xs.slice(from, Math.min(to, xs.length));
  return { name, asked: +speed.toFixed(2), speed: +q(settled.map((s) => s.ratio), 0.5).toFixed(2), off: +q(settled.map((s) => s.off), 0.5).toFixed(0), reach: reach[0] ?? null,
    turn: +q(span(turn), 0.9).toFixed(0), attitude: +q(span(attitude), 0.9).toFixed(0), wobble: +q(span(wobble), 0.5).toFixed(0), wobble90: +q(span(wobble), 0.9).toFixed(0),
    strokes: new Set(played.slice(from, to).map((p) => p.clip)).size, changes: played.slice(from + 1, to).filter((p, k) => p.clip !== played[from + k].clip).length,
    accel: +q(Array.from({ length: Math.max(0, Math.min(to, played.length - 1) - Math.max(from, 1)) }, (_, k) => accel(Math.max(from, 1) + k)).flat(), 0.9).toFixed(1) };
});
// ---- reach: ten minutes driven as players drive, every way, sudden and gradual changes, every speed, stops; the share of
// the strokes it encounters (a stroke no ask reaches is dead storage)
const free = setup.make([OPEN[0], setup.world.ground(OPEN[0], OPEN[2]), OPEN[2]], Math.PI / 2), met = new Map();
let seed = 7, way = 0, spin = 0, pace = run, left = 0;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const MINUTES = +(process.env.REACH_MINUTES ?? 10);
for (let t = 0; t < MINUTES * 60; t += dt) {
  if ((left -= dt) <= 0) {
    const r = rand(); left = 0.5 + 3 * rand();
    if (r < 0.15) pace = 0; else { pace = [walk, run, fastest][Math.floor(rand() * 3)] * (0.6 + 0.4 * rand()); if (r < 0.45) way = rand() * 2 * Math.PI; spin = rand() < 0.5 ? 0 : (rand() - 0.5) * 2.4; }
  }
  way += spin * dt;
  const where = free.inspect().position, home = Math.hypot(where[0] - OPEN[0], where[2] - OPEN[2]) > 6 ? Math.atan2(OPEN[0] - where[0], OPEN[2] - where[2]) : null;
  if (home !== null && pace) way = home;
  free.update(dt, { intent: { velocity: [pace * Math.sin(way), pace * Math.cos(way)], style: {} }, world: setup.world });
  const c = free.inspect().atom; met.set(c, (met.get(c) ?? 0) + dt);
}
const all = new Set(setup.model.actions.flatMap((a) => a.cycles)), reach = { strokes: all.size, met: [...met.keys()].filter((c) => all.has(c)).length, longest: +Math.max(...met.values()).toFixed(1) };
reach.share = +(reach.met / reach.strokes).toFixed(2);
{
  const { coeffs, stride } = setup.model.cycles, ctl = (j) => [Math.hypot(coeffs[j * stride + 1], coeffs[j * stride + 2]), coeffs[j * stride + 3]];
  const describe = (js) => { const sp = js.map((j) => ctl(j)[0]).sort((a, b) => a - b), tu = js.map((j) => Math.abs(ctl(j)[1])).sort((a, b) => a - b), at = (xs, p) => xs[Math.floor(p * (xs.length - 1))]?.toFixed(2);
    return `${js.length}: speed p10/50/90 ${at(sp, 0.1)} ${at(sp, 0.5)} ${at(sp, 0.9)}, |turn| p50/90 ${at(tu, 0.5)} ${at(tu, 0.9)}`; };
  console.log('met', describe([...all].filter((j) => met.has(j))), '| unmet', describe([...all].filter((j) => !met.has(j))));
}
console.log(`reach in ${MINUTES} minutes of free play:`, JSON.stringify(reach));

const summary = { reach,
  footage: { wobble: +q(seen.wobble, 0.5).toFixed(0), wobble90: +q(seen.wobble, 0.9).toFixed(0), turn90: +q(seen.turn, 0.9).toFixed(0), attitude90: +q(seen.attitude, 0.9).toFixed(0), attitude99: +q(seen.attitude, 0.99).toFixed(0) },
  swimmer: { wobble: +q(wobble, 0.5).toFixed(0), wobble90: +q(wobble, 0.9).toFixed(0), turn90: +q(turn, 0.9).toFixed(0), attitude90: +q(attitude, 0.9).toFixed(0), attitude99: +q(attitude, 0.99).toFixed(0) },
  speeds: { walk: +walk.toFixed(2), run: +run.toFixed(2), fastest: +fastest.toFixed(2) },
};
console.table(report);
const partAt = (i) => parts.find((p) => i >= p.from && i < p.to)?.name;
console.log('fastest turns:', turn.map((v, i) => [v, i + 1]).sort((a, b) => b[0] - a[0]).slice(0, 12).map(([v, i]) => `${partAt(i)} ${(i / FPS).toFixed(2)}s ${v.toFixed(0)} stroke ${played[i].clip}`).join('; '));
console.log('roll and pitch speed deg/s (median, 90th) and turn 90th, footage vs Swimmer:', JSON.stringify(summary));
mkdirSync(join(import.meta.dirname, '..', 'data', 'exams'), { recursive: true });
writeFileSync(join(import.meta.dirname, '..', 'data', 'exams', 'swim.json'), JSON.stringify({ summary, report, parts, path: played.map((p) => [p.at[0], p.at[2], ...p.asked]) }));
const rec = await recordingOf(setup, settings, { at: [OPEN[0], setup.world.ground(OPEN[0], OPEN[2]), OPEN[2]], heading: Math.PI / 2, inputs, level: 'pool', note: 'the swim exam' });
mkdirSync(join(GLOBAL, 'recordings', 'try-swim'), { recursive: true });
writeFileSync(join(GLOBAL, 'recordings', 'try-swim', 'exam.json'), JSON.stringify({ id: 'exam', ...rec }));
console.log(`${rec.frames.count} frames kept as try-swim/exam`);
