// How upright a swimmer stays and how true its course is, flat out in deep open water with no roll asked: held straight ahead,
// swung from side to side, tilted up and down, or turned 90 degrees in 0.7 s every 6 s (quick). Per run: the back's roll off up (deg; median, 90th, worst, share over 45 and
// 60), how far the path of a second lies off the way asked, the speed, how soon after a quick turn it is level and on course, which way it leans, how often it rolls right round, how many different strokes it played, and how fast the strokes' own turn and the water's each roll it.
// (the water's turn is kept in the runtime's own handedness, the mirror of the world's: motion/handedness.js)
// Usage: node scripts/swim-upright.mjs [--project sophie] [--character sophie-swimmer] [--ways straight,weave,tilt,quick] [--fps 30,60,144] [--seconds 60] [--starts 1] [--from 0] (each start another stroke) [--rows]
import { readProject, projectRoot } from '../server/blocks.js';
import { setupOf } from './recordings.mjs';
import { speedsFor } from '../src/input/intent.js';
import { gaitScale } from '../src/motion/runtime.js';

const option = (n, own) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : own), DEG = 180 / Math.PI, BED = -200, HALF = 5000;
const setup = await setupOf({ version: 'play', data: readProject(projectRoot(option('project', 'sophie'))) }, `character:${option('character', 'sophie-swimmer')}`, 'pool');
const SPRINT = speedsFor(gaitScale(setup.model)).fastest, names = setup.model.skeleton.names, [HIPS, CHEST, LEFT, RIGHT] = ['Hips', 'Chest', 'LeftHip', 'RightHip'].map((n) => names.indexOf(n));
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const water = { tags: ['water'], at: [0, 0, 0], centre: [0, 0, 0], size: [2 * HALF, 0, 2 * HALF] }, world = { ground: () => BED, markup: () => [water] };
const LEVEL = 30, COURSE = 20, WAYS = {
  straight: () => [0, 0], weave: (t) => [0.9 * Math.sin(1.3 * t), 0], tilt: (t) => [0, 0.6 * Math.sin(0.7 * t)], quick: (t) => { const k = Math.floor(t / 6), u = Math.min(1, (t % 6) / 0.7); return [(Math.PI / 2) * (k % 2 ? 1 - u : u), 0]; },
};
const at = (l, k) => [...l].sort((a, b) => a - b)[Math.floor(k * (l.length - 1))] ?? 0;
const told = (l) => { const done = l.filter((v) => v !== null); return `${at(done, 0.5).toFixed(1)} s (9 in 10 ${at(done, 0.9).toFixed(1)}), not at all ${l.length - done.length} of ${l.length}`; };
function swum(way, fps, start) {
  const dt = 1 / fps, body = setup.make([0, BED, 0], Math.PI / 2), rolls = [], courses = [], speeds = [], made = [], given = [], path = [], rows = [], strokes = new Set(), levels = [], courses2 = [], leans = [], spun = []; let turn = null, was = 0, spirals = 0, wrapped = 0; let before = null, sea = null;
  for (let t = 0; t < +option('seconds', 60) + 8; t += dt) {
    // (down to the deep first, each start for a little longer, so it comes into the test on another stroke; then flat out along the look)
    const [yaw, pitch] = t < 3 + 0.31 * (start % 7) ? [0, -1.2 + 0.05 * (start % 3)] : t < 6 ? [0, 0] : WAYS[way](t - 6), look = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)], flat = unit([look[0], 0, look[2]]);
    body.update(dt, { intent: { velocity: [SPRINT * flat[0], SPRINT * flat[2]], camera: { from: [...(path.at(-1) ?? [0, 0, 0])], look, dir: look }, style: {} }, world });
    const seen = body.inspect(), j = seen.joints, spine = unit(sub(j[CHEST], j[HIPS])), back = unit(cross(sub(j[LEFT], j[RIGHT]), spine)), up = sub([0, 1, 0], spine.map((v) => v * spine[1])), roll = Math.atan2(dot(cross(up, back), spine), dot(up, back)) * DEG;
    path.push([...j[HIPS]]); if (path.length > fps) path.shift();
    if (t > 8 && path.length === fps) {
      const v = sub(j[HIPS], path[0]).map((c) => c * fps / (fps - 1)), off = Math.acos(Math.max(-1, Math.min(1, dot(unit(v), look)))) * DEG; rolls.push(Math.abs(roll)); courses.push(off); speeds.push(Math.hypot(...v));
      sea = body.save().sea ?? sea; if (before !== null && sea?.turning) { const [x, y, z] = sea.turning, all = (((roll - before + 540) % 360) - 180) * fps, by = dot([x, -y, -z], spine) * DEG; given.push(Math.abs(by)); made.push(Math.abs(all - by)); }
      if (Math.floor(t * 4) !== Math.floor((t - dt) * 4)) rows.push(`${t.toFixed(2)} roll ${roll.toFixed(0)} off ${off.toFixed(0)} ${Math.hypot(...v).toFixed(1)} m/s ${setup.model.cycles.sources[seen.atom]?.clip ?? seen.atom}`);
    }
    wrapped = before === null ? 0 : ((roll - before + 540) % 360) - 180; before = roll; if (t > 8) strokes.add(seen.atom);
    // (after each quick turn, s: until its back is within LEVEL of up and stays so for half a second, and until it goes within
    // COURSE of the way asked; null where not before the next. And whether it ever rolls right round, one way, within 3 s)
    if (t > 8) { spun.push(wrapped); while (spun.length > 3 * fps) spun.shift(); const all = spun.reduce((a, b) => a + b, 0); if (Math.abs(all) > 330) { spirals++; spun.length = 0; } }
    if (way === 'quick' && t > 8) { const into = (t - 6) % 6; if (into < was) { if (turn) { levels.push(turn.level); courses2.push(turn.course); leans.push(turn.lean); } turn = { level: null, course: null, held: 0, lean: 0 }; } was = into;
      if (turn && into < 1.5 && Math.abs(roll) > Math.abs(turn.lean)) turn.lean = roll * (Math.floor((t - 6) / 6) % 2 ? -1 : 1);
      if (turn && into > 0.7) { turn.held = Math.abs(roll) < LEVEL ? turn.held + dt : 0; if (turn.level === null && turn.held >= 0.5) turn.level = into - 0.7 - turn.held; const last = courses.at(-1); if (turn.course === null && last < COURSE) turn.course = into - 0.7; } }
  }
  return { rolls, courses, speeds, made, given, rows, strokes, levels, courses2, leans, spirals };
}
for (const way of option('ways', 'straight,weave,tilt').split(',')) for (const fps of option('fps', '60').split(',').map(Number)) {
  const runs = Array.from({ length: +option('starts', 1) }, (_, i) => swum(way, fps, i + +option('from', 0))), all = (k) => runs.flatMap((r) => r[k]), share = (l, over) => `${Math.round(100 * l.filter((v) => v > over).length / l.length)}%`, r = all('rolls'), c = all('courses');
  console.log(way.padEnd(8), String(fps).padStart(3), 'fps | roll', [0.5, 0.9, 1].map((k) => at(r, k).toFixed(0)).join(' / '), 'over 45', share(r, 45), 'over 60', share(r, 60), '| off course', [0.5, 0.9, 1].map((k) => at(c, k).toFixed(0)).join(' / '), 'over 10', share(c, 10), '| speed', at(all('speeds'), 0.5).toFixed(2), 'least', at(all('speeds'), 0).toFixed(2), ...(all('levels').length ? [`| after a turn: level in ${told(all('levels'))}, on course in ${told(all('courses2'))}, leans into it ${all('leans').filter((v) => v > 10).length}, out ${all('leans').filter((v) => v < -10).length}`] : []), `| right round ${runs.reduce((n, r) => n + r.spirals, 0)} times`, '| strokes a run', Math.round(runs.reduce((n, r) => n + r.strokes.size, 0) / runs.length), '| roll by strokes', at(all('made'), 0.9).toFixed(0), 'by water', at(all('given'), 0.9).toFixed(0), 'deg/s at 90%');
  if (process.argv.includes('--rows')) console.log(runs[0].rows.join('\n'));
}
