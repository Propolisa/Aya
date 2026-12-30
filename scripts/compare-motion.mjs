// An animation change judged against what it changes, by the Gym's checks (src/checks): the same inputs played on open
// ground under each set of settings, every check's score side by side, then its problems.
//   node scripts/compare-motion.mjs <project> <character> [--scenario stop|walk|turn] [--snaps] ["label: path=json path=json" ...]
// Paths are the Pipeline's stages: "smoother: synthesis.settings.ease=0.1". The project as it is comes first.
import { readProject, projectRoot } from '../server/blocks.js';
import { setupOf } from './recordings.mjs';
import { CONTACT_POINTS } from '../src/motion/body.js';
import { checks, judge, judgedToo, realism } from '../src/checks/index.js';

const FPS = 60, OPEN = [40, 40], argv0 = process.argv.slice(2), argv = argv0.filter((a) => a !== '--snaps'), at = argv.indexOf('--scenario'), scenario = at < 0 ? 'stop' : argv.splice(at, 2)[1], [project, who, ...changes] = argv;
// [until s, speed m/s, way rad]
const SCENARIOS = {
  stop: [[0.7, 0, 0], [3.7, 6.2, 0], [6.7, 0, 0], [8.7, 3.5, 0], [11, 0, 0]],
  walk: [[0.7, 0, 0], [3.7, 1.4, 0], [5.7, 0, 0], [8, 1.4, 1.6], [10, 0, 1.6]],
  turn: [[0.7, 0, 0], [3, 3.5, 0], [5, 3.5, 1.6], [7, 6.2, 3.1], [9, 6.2, 0], [11, 0, 0]],
};
const asked = (t) => { const [, v, way] = SCENARIOS[scenario].find(([until]) => t < until) ?? [0, 0, 0]; return { velocity: [v * Math.sin(way), v * Math.cos(way)], style: v > 5 ? { freerun: 1 } : {} }; };

async function played(change) {
  const data = readProject(projectRoot(project)), id = data.characters[who]?.pipeline ?? 'default';
  const setup = await setupOf({ version: 'play', data: change ? { ...data, pipelines: { ...data.pipelines, [id]: changed(data, id, change) } } : data }, `character:${who}`, 'flat');
  const { model, world } = setup, body = setup.make([OPEN[0], world.ground(...OPEN), OPEN[1]], 0), skeleton = { names: model.skeleton.names, parents: model.skeleton.parents }, frames = [], hips = skeleton.names.indexOf('Hips'), neck = skeleton.names.indexOf('Neck');
  for (let k = 0; k < SCENARIOS[scenario].at(-1)[0] * FPS; k++) {
    body.update(1 / FPS, { intent: asked(k / FPS), world });
    const now = body.inspect(), C = now.channels.length, joints = now.joints.map((j) => [...j]);
    frames.push({ skeleton, dt: 1 / FPS, at: [...now.position], joints, contact: Object.fromEntries(CONTACT_POINTS.map((p, i) => [p, now.channels[C - CONTACT_POINTS.length + i]])), move: now.move && { kind: now.move.kind, clip: now.move.clip }, row: 'gait', plausibility: now.plausibility, plausible: now.plausibility });
  }
  const results = judge({ ...skeleton, frames }, [...realism(), ...judgedToo(), { id: 'accel' }, { id: 'jerk' }, { id: 'slide' }, { id: 'snap' }].filter((c, i, all) => all.findIndex((o) => o.id === c.id) === i), world);
  // the trunk's lean, how hard it turns (deg/s²): the hardest, and where
  const lean = frames.map(({ joints: j }) => (Math.atan2(Math.hypot(j[neck][0] - j[hips][0], j[neck][2] - j[hips][2]), j[neck][1] - j[hips][1]) * 180) / Math.PI), turning = lean.slice(2).map((v, i) => Math.abs(v - 2 * lean[i + 1] + lean[i]) * FPS * FPS), hardest = Math.max(...turning.slice(30));
  const drop = frames.map((f, i) => { const { ground } = world; return ['LeftToe', 'RightToe'].map((n) => f.joints[skeleton.names.indexOf(n)]).map((p) => ground(p[0], p[2]) - p[1]); });
  return { results, lean: `${hardest.toFixed(0)} at ${((turning.indexOf(hardest) + 2) / FPS).toFixed(2)} s`, sunk: Math.max(...drop.flat()) };
}
// (a linked Pipeline's stage is overridden whole, so what the change leaves out is as the preset has it)
function changed(data, id, change) {
  const block = structuredClone(data.pipelines[id]), was = block.link ? { ...block.link.base.stages, ...block.override?.stages } : block.stages, stages = structuredClone(was);
  for (const set of change) {
    const keys = set.slice(0, set.indexOf('=')).split('.'); stages[keys[0]] ??= { method: { travel: 'paced' }[keys[0]], settings: {} };
    keys.slice(0, -1).reduce((o, k) => (o[k] ??= {}), stages)[keys.at(-1)] = JSON.parse(set.slice(set.indexOf('=') + 1));
  }
  return block.link ? { ...block, override: { ...block.override, stages } } : { ...block, stages };
}

const sets = [['as it is', null], ...changes.map((c) => [c.slice(0, c.indexOf(':')), c.slice(c.indexOf(':') + 1).trim().split(' ')])], got = [];
for (const [label, change] of sets) got.push([label, await played(change)]);
const row = (name, values) => console.log(`${name.padEnd(28)}${values.map((v) => String(v).padStart(20)).join('')}`);
row(scenario, got.map(([l]) => l));
row('trunk turning, °/s²', got.map(([, g]) => g.lean)); row('toe joint under ground, m', got.map(([, g]) => g.sunk.toFixed(3)));
for (const id of Object.keys(got[0][1].results)) { const { score } = checks.get(id); if (score) row(`${score.label}${score.unit ? `, ${score.unit}` : ''}`, got.map(([, g]) => { const v = score.of(g.results[id].summary); return typeof v === 'number' ? +v.toFixed(3) : v ?? '-'; })); }
if (argv0.includes('--snaps')) for (const [label, g] of got) for (const n of g.results.snap.summary) console.log(`${label}: snap at ${(n.frame / FPS).toFixed(2)} s, ${n.joint} ${n.ratio}x, ${(100 * n.metres).toFixed(1)} cm, ${n.event ?? n.row}`);
for (const [label, g] of got) for (const p of Object.values(g.results).flatMap((r) => r.problems)) console.log(`${label}: ${p}`);
