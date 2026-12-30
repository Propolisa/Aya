// The swim course, a benchmark to improve against: the Swimmer driven as a player would through the Pool's rings in
// order, each at its own depth and angle, speed and roll (upside down, on the side, diving, rising). A ring is made when
// the hips cross it inside it. Reports the time to the goal, each ring's split with the body's roll and pitch as it
// crossed, rings missed, rings touched by any joint, the clips played, how far the spine
// lies off the way at speed (median, 90th, share feet first) and the motion measures. Keeps the run as the
// Recording try-swim/course, its numbers in data/exams/swim-course.json and its captions (each ring's ask, the playing
// clip and how many clips have played) in data/exams/swim-course.srt.
// Usage: node scripts/swim-course.mjs [--project try-swim] [--character swimmer] [--plan] [--starts 9] (that many runs from beside the start, to compare versions by)
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { readProject, projectRoot, GLOBAL } from '../server/blocks.js';
import { setupOf, recordingOf } from './recordings.mjs';
import { POOL_COURSE, POOL_START } from '../src/scenes/pool.js';
import { measures } from './swim-measures.mjs';
import { speedsFor } from '../src/input/intent.js';
import { gaitScale } from '../src/motion/runtime.js';

const STARTS = process.argv.includes('--starts') ? +process.argv[process.argv.indexOf('--starts') + 1] : 1, FPS = 30, dt = 1 / FPS, DEG = 180 / Math.PI, LIMIT = 180, LEAD = 2.5, NEAR = 3.5, TUBE = 0.06 + 0.06;
const { q, bodyFrames, turns } = measures(FPS);
const PLAN = process.argv.includes('--plan');
const PROJECT = process.argv.includes('--project') ? process.argv[process.argv.indexOf('--project') + 1] : 'try-swim';
const SWIMMER = process.argv.includes('--character') ? process.argv[process.argv.indexOf('--character') + 1] : 'swimmer';
const data = readProject(projectRoot(PROJECT)), settings = { version: 'play', data }, setup = await setupOf(settings, `character:${SWIMMER}`, 'pool');
const SPRINT = speedsFor(gaitScale(setup.model)).fastest;
const names = setup.model.skeleton.names, [HIPS, CHEST, LEFT, RIGHT] = ['Hips', 'Chest', 'LeftHip', 'RightHip'].map((n) => names.indexOf(n));
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const rollName = (r) => (r === null ? '' : Math.abs(r - Math.PI) < 0.1 ? ', upside down' : Math.abs(r - Math.PI / 2) < 0.1 ? ', on the side' : `, rolled ${Math.round(r * DEG)}°`);

// the stick and rise: at a sprint to the ring's axis LEAD m on from where the body is along it, held short of the ring
// until the body is in line with it (from past it, round to before it); within NEAR m of it at its speed and roll. With --plan it
// also says what is coming (an Intent's wants): through the ring that way, flat, and off toward the one after
const FLAT = { Head: [0, 0.64, 0.03], RightWrist: [0.2, 0, 0.05], LeftWrist: [-0.2, 0, 0.05], RightAnkle: [0.1, -0.86, -0.03], LeftAnkle: [-0.1, -0.86, -0.03] };
function coming(at, g, after) {
  const w = sub(at, g.at), t = Math.hypot(...w) / Math.max(0.6, (g.speed + 1) / 2); if (dot(w, g.through) > 0 || t > 3) return [];
  return [{ at: t, way: g.through, speed: g.speed, ...(g.roll !== null && { roll: g.roll }), pose: FLAT }, ...(after ? [{ at: t + 1.2, way: unit(sub(after.at, g.at)), speed: SPRINT }] : [])];
}
function steer(at, g, after) {
  const w = sub(at, g.at), along = dot(w, g.through), off = Math.hypot(...sub(w, g.through.map((v) => v * along))), near = Math.hypot(...w) < NEAR;
  const aim = g.at.map((c, k) => c + g.through[k] * (off > g.radius * 0.8 ? Math.min(along + LEAD, -LEAD * 0.6) : along + LEAD)), to = sub(aim, at), d = unit(to);
  // (easing off toward a point too near to turn to at a sprint)
  const speed = near ? g.speed : Math.min(SPRINT, Math.max(0.4, Math.hypot(...to)));
  return { velocity: [speed * d[0], speed * d[2]], rise: speed * d[1], wants: [...(near && g.roll !== null ? [{ at: 0, roll: g.roll }] : []), ...(PLAN ? coming(at, g, after) : [])], style: {} };
}
// the body's spine pitch (deg up) and roll (deg its back turns off up about the way it goes)
function attitude(j, way) {
  const spine = unit(sub(j[CHEST], j[HIPS])), back = unit(cross(sub(j[LEFT], j[RIGHT]), spine)), w = unit(way), up = unit(sub([0, 1, 0], w.map((v) => v * w[1])));
  const b = unit(sub(back, w.map((v) => v * dot(back, w))));
  return { pitch: Math.round(Math.asin(spine[1]) * DEG), roll: Math.round(Math.abs(Math.atan2(dot(cross(up, b), w), dot(up, b))) * DEG) };
}

// one run from `aside` m off the start: what it scored and what it played
function swum(aside) {
  const start = [POOL_START[0], setup.world.ground(POOL_START[0], POOL_START[2]), POOL_START[2] + aside];
  const body = setup.make(start, Math.PI / 2);
  const played = [], inputs = [], splits = [], offWay = [], clipsSeen = new Set();
  let next = 0, missed = 0, touches = 0, touching = false, hipsBefore = null;
  for (let t = 0; t < LIMIT && next < POOL_COURSE.length; t += dt) {
    const g = POOL_COURSE[next], hips = body.inspect().joints[HIPS], intent = steer(hips, g, POOL_COURSE[next + 1]);
    inputs.push([dt, intent]);
    body.update(dt, { intent, world: setup.world });
    const seen = body.inspect(), j = seen.joints, now = j[HIPS], clip = setup.model.cycles.sources[seen.atom]?.clip ?? `stroke ${seen.atom}`;
    clipsSeen.add(clip);
    played.push({ at: [...now], joints: j.map((p) => [...p]), clip, clips: clipsSeen.size, gate: g.name, ask: `${(played.length < 15 ? 0 : Math.hypot(...sub(now, played[played.length - 15].at)) / (15 * dt)).toFixed(1)} m/s${rollName(intent.wants.find((w) => !w.at)?.roll ?? null)}` });
    // (the ring crossed this frame: inside it made, just outside it missed; its plane crossed further off is no try at it)
    if (hipsBefore && dot(sub(hipsBefore, g.at), g.through) < 0 && dot(sub(now, g.at), g.through) >= 0) {
      const w = sub(now, g.at), off = Math.hypot(...sub(w, g.through.map((v) => v * dot(w, g.through))));
      if (off < 2 * g.radius) { splits.push({ ring: g.name, t: +(t + dt).toFixed(2), made: off <= g.radius, off: +off.toFixed(2), asked: g.roll === null ? '-' : Math.round(g.roll * DEG), ...attitude(j, sub(now, hipsBefore)), clip });
        if (off > g.radius) missed++;
        next++; }
    }
    // (how far the spine lies off the way the hips go, head first)
    if (hipsBefore) { const v = sub(now, hipsBefore), sp = sub(j[CHEST], j[HIPS]); if (Math.hypot(...v) / dt > 0.7) offWay.push(Math.acos(Math.max(-1, Math.min(1, dot(unit(v), unit(sp))))) * DEG); }
    hipsBefore = now;
    // (a joint within the ring's tube of it touches it)
    const near = j.some((p) => { const w = sub(p, g.at), h = dot(w, g.through), radial = Math.hypot(...sub(w, g.through.map((v) => v * h))); return Math.hypot(h, radial - g.radius) < TUBE; });
    if (near && !touching) touches++;
    touching = near;
  }
  const frames = bodyFrames(played.map((p) => p.joints), names), { wobble, turn, attitude: att } = turns(frames);
  // (how far out from each ring's axis the body reaches, head to feet, as it goes through its plane)
  const wide = splits.map(({ ring, t }) => { const g = POOL_COURSE.find((r) => r.name === ring), f = Math.round(t / dt); let most = 0; for (const { joints } of played.slice(Math.max(0, f - 25), f + 40)) for (const p of joints) { const w = sub(p, g.at), h = dot(w, g.through), r = Math.hypot(...sub(w, g.through.map((v) => v * h))); if (Math.abs(h) < 0.06 && r < 2.2) most = Math.max(most, r); } return most; });
  const result = {
    time: next === POOL_COURSE.length ? splits.at(-1).t : null, rings: POOL_COURSE.length, made: splits.filter((s) => s.made).length, missed, touches, wide: +q(wide, 0.5).toFixed(2), clips: clipsSeen.size, offWay: [0.5, 0.9].map((k) => +q(offWay, k).toFixed(0)), feetFirst: +(offWay.filter((a) => a > 90).length / offWay.length).toFixed(2),
    wobble: +q(wobble, 0.5).toFixed(0), wobble90: +q(wobble, 0.9).toFixed(0), turn90: +q(turn, 0.9).toFixed(0), attitude90: +q(att, 0.9).toFixed(0),
  };
  return { start, result, splits, played, inputs };
}
const { start, result, splits, played, inputs } = swum(0);
console.table(splits);
console.log('course:', JSON.stringify(result));
// (strokes follow on from one another, so a hand's breadth at the start changes the whole run: one is a throw of the dice)
if (STARTS > 1) {
  const runs = [result, ...Array.from({ length: STARTS - 1 }, (_, k) => swum(((k >> 1) + 1) * (k % 2 ? -0.15 : 0.15)).result)], col = (k) => runs.map((r) => (Array.isArray(r[k]) ? r[k][0] : r[k] ?? LIMIT)).sort((a, b) => a - b), of = (k) => { const c = col(k); return `${c[c.length >> 1]} (${c[0]} to ${c.at(-1)})`; };
  console.log(`over ${STARTS} starts, the middle one (and the range): time ${of('time')} s, missed ${of('missed')}, touches ${of('touches')}, reach out in a ring ${of('wide')} m, clips ${of('clips')}, spine off its way ${of('offWay')} deg, wobble ${of('wobble')}, turn ${of('turn90')}`);
}
// captions: the ring asked, the clip playing and the count of clips played so far, a cue while they stay the same
const stamp = (s) => { const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
const cues = [];
played.forEach((p, i) => { const text = `${p.gate}: ${p.ask}\nclip ${p.clip}   (${p.clips} clips)`; if (cues.at(-1)?.text === text) cues.at(-1).to = (i + 1) * dt; else cues.push({ from: i * dt, to: (i + 1) * dt, text }); });
const exams = join(import.meta.dirname, '..', 'data', 'exams');
mkdirSync(exams, { recursive: true });
writeFileSync(join(exams, 'swim-course.srt'), cues.map((c, k) => `${k + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join('\n'));
writeFileSync(join(exams, 'swim-course.json'), JSON.stringify({ result, splits, rings: POOL_COURSE, path: played.map((p) => p.at) }));
const rec = await recordingOf(setup, settings, { at: start, heading: Math.PI / 2, inputs, level: 'pool', note: 'the swim course' });
mkdirSync(join(GLOBAL, 'recordings', PROJECT), { recursive: true });
writeFileSync(join(GLOBAL, 'recordings', PROJECT, 'course.json'), JSON.stringify({ id: 'course', ...rec }));
console.log(`${rec.frames.count} frames kept as ${PROJECT}/course`);
