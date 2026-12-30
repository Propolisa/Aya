// How a Character starts and stops on flat ground: seconds and metres from letting go of the stick to standing, from a walk and at its
// fastest, and seconds to nine tenths of its speed. node scripts/land-measures.mjs [--project sophie] [--character sophie] [--fps 60] [--speeds walk,run,fastest]
// [--times 6] [--travel '{"brake":8}' settings of its travel method to try] [--rows]
import { readProject, projectRoot } from '../server/blocks.js';
import { setupOf } from './recordings.mjs';

const option = (n, own) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : own), fps = +option('fps', 60), dt = 1 / fps, STANDS = 0.1, OPEN = [40, 0, 40]; // (m/s; a place with nothing before it)
const data = readProject(projectRoot(option('project', 'sophie'))), tried = JSON.parse(option('travel', 'null')); if (tried) { const p = data.pipelines.default; p.override = { ...p.override, stages: { ...p.link?.base?.stages, ...p.override?.stages, travel: { method: p.link?.base?.stages?.travel?.method ?? 'paced', settings: { ...p.link?.base?.stages?.travel?.settings, ...tried } } } }; }
const setup = await setupOf({ version: 'play', data }, `character:${option('character', 'sophie')}`, 'flat'), hips = setup.model.skeleton.names.indexOf('Hips');
for (const [name, speed] of Object.entries({ walk: 1.4, run: 3.5, fastest: 6.2 }).filter(([n]) => option('speeds', 'walk,run,fastest').split(',').includes(n))) {
  // (let go at six moments of the stride, as where the feet are then sets how soon it can stand)
  const runs = Array.from({ length: +option('times', 6) }, (_, k) => {
    const body = setup.make(OPEN, 0), log = [], go = 3.6 + 0.11 * k; for (let t = 0; t < go + 2.8; t += dt) { body.update(dt, { intent: { velocity: [0, t > 1 && t < go ? speed : 0], style: speed > 5 ? { freerun: 1 } : {} }, world: setup.world }); log.push([t, ...body.inspect().joints[hips]]); }
    const over = Math.round(0.1 * fps), at = (i) => Math.hypot(log[i][1] - log[i - over][1], log[i][3] - log[i - over][3]) / (over * dt), left = Math.round(go * fps), top = at(left - 1), up = log.findIndex((_, i) => i > fps && at(i) > 0.9 * top), end = log.findIndex((_, i) => i > left && at(i) < STANDS);
    return { top, up: up * dt - 1, stop: end < 0 ? 9 : (end - left) * dt, far: end < 0 ? 99 : Math.hypot(log[end][1] - log[left][1], log[end][3] - log[left][3]), row: Array.from({ length: 12 }, (_, q) => at(Math.min(log.length - 1, left + Math.round(q * 0.2 * fps))).toFixed(1)).join(' ') };
  }), mid = (k) => runs.map((r) => r[k]).sort((a, b) => a - b)[runs.length >> 1], most = (k) => Math.max(...runs.map((r) => r[k]));
  console.log(name.padEnd(8), `${mid('top').toFixed(1)} m/s | there in ${mid('up').toFixed(2)} s | stands after ${mid('stop').toFixed(2)} s (longest ${most('stop').toFixed(2)}) and ${mid('far').toFixed(2)} m (furthest ${most('far').toFixed(2)})`); if (process.argv.includes('--rows')) console.log('   speed every 0.2 s:', runs[0].row);
}
