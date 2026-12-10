// A Recording played again in Node from its kept start state, under the settings it was recorded with, as a line a move
// change or every --every s: time, root, vertical speed, ground under it, speed, move and clip, the style held.
// --layers adds the gait's clip and the layers on. Every frame from --from to --to s; --strip draws those frames as a side view onion skin over the ground along the way.
// --branch [label] keeps the play as a branch of the Recording in Global, from its first frame, so the Timeline compares
// it with what was kept: a fix shown against the behaviour reported. The label is after <commit> when left out; a branch
// of the same label is replaced. It prints the link that opens it.
// --set path=json (as trial.mjs has it) plays it under those settings changed. A Recording with a lock resolves its linked
// datablocks through it, as they were when it was made; --latest plays it under their latest instead.
// Usage: node scripts/replay.mjs <recording id> [--project name] [--every s] [--from s] [--to s] [--strip file.png] [--layers] [--set path=json ...] [--branch [label]] [--latest]
import { readFileSync, existsSync } from 'node:fs';
import { GLOBAL, projectRoot, readCollection } from '../server/blocks.js';
import { realBrowser, svgPicture } from './browser.mjs';
import { setupOf, startOf, branchOf, settled, throughLock } from './recordings.mjs';
import { readRecording, writeRecording, linkOf, gitVersion } from './review.mjs';

const args = process.argv.slice(2), flag = (name, or) => { const i = args.indexOf(name); return i < 0 ? or : args[i + 1]; };
const [id] = args, project = flag('--project', 'project'), every = +flag('--every', 1 / 6), from = +flag('--from', Infinity), to = +flag('--to', Infinity), strip = flag('--strip'), layers = args.includes('--layers');
const named = flag('--branch'), branch = args.includes('--branch') && (named && !named.startsWith('--') ? named : `after ${gitVersion()}`);
const rec = readRecording(`${project}/${id}`) ?? (() => { throw new Error(`no recordings/${project}/${id} in Global`); })();
const sets = args.flatMap((a, i) => (a === '--set' ? [args[i + 1]] : []));
// (through the Recording's lock, so its linked datablocks are as it played them, unless --latest)
const missing = args.includes('--latest') ? [] : await throughLock(rec);
if (rec.lock) console.error(`${args.includes('--latest') ? 'under the latest, not its lock' : `through its lock (${Object.keys(rec.lock).length} datablocks)`}${missing.length ? `; not kept, so as now: ${missing.join(', ')}` : ''}`);
// (a Recording made before Scripts were kept plays with its project's Scripts as they are now)
const scripts = rec.settings.data.scripts ?? (projectRoot(project) && readCollection('scripts', projectRoot(project)));
if (!rec.settings.data.scripts && Object.keys(scripts ?? {}).length) console.log(`its project's ${Object.keys(scripts).length} Scripts as they are now (it kept none)`);
const setup = await setupOf({ ...rec.settings, data: settled({ ...rec.settings.data, scripts }, sets) }, rec.runtime, rec.level), { model, world } = setup;

if (branch) {
  rec.branches = [...rec.branches.filter((b) => b.label !== branch), branchOf(setup, rec, branch)];
  await writeRecording(`${project}/${id}`, rec);
  const reviews = `${GLOBAL}/reviews/recordings/${project}/${id}.json`, threads = existsSync(reviews) ? JSON.parse(readFileSync(reviews, 'utf8')).threads.map((t) => t.id) : [];
  console.log(`branch "${branch}" kept on ${id}: ${linkOf(rec.level, threads.length ? { review: threads.at(-1) } : { recording: id })}`);
  process.exit(0);
}
const { character, at } = startOf(setup, rec);
const step = ([dt, intent]) => character.update(dt, { intent, world }).root.delta.forEach((v, k) => (at[k] += v));

let t = 0, next = 0, last = '', shot = 0;
const frames = [];
for (const input of rec.inputs) {
  const y = at[1]; step(input); t += input[0];
  const i = character.inspect(), move = `${i.move ? `${i.move.kind} ${i.move.clip} (${i.move.rule})` : '-'}${i.airborne ? ' air' : ''}`;
  if (t > to) break;
  if (strip && t >= from && t >= shot) { frames.push({ t, joints: i.joints.map((j) => [...j]) }); shot = t + 1 / 15; }
  if (move === last && t < next && t < from) continue;
  const ground = world.ground(at[0], at[2]) ?? NaN, style = Object.keys(input[1].style ?? {}).join('+');
  console.log(`${t.toFixed(2)}  ${at.map((v) => v.toFixed(2)).join(',')}  vy ${((at[1] - y) / input[0]).toFixed(1)}  ground ${ground.toFixed(2)}  base ${i.base.toFixed(2)}  speed ${i.speed.toFixed(2)}  ${move}  ${style}${input[1].action ? ` ${input[1].action}` : ''}`);
  if (layers) console.log(`   clip ${i.clip}  ${Object.entries(i.layers).filter(([, w]) => w > 0.05).map(([k, w]) => `${k} ${w.toFixed(2)}`).join('; ')}`);
  last = move; next = t + every;
}

// the frames seen from the side of the way they go: across, the distance along it; up, the height; the ground under it
async function drawStrip(file) {
  const hips = frames.map((f) => f.joints[0]), [a, b] = [hips[0], hips.at(-1)], way = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, u = [(b[0] - a[0]) / way, (b[2] - a[2]) / way];
  const along = (p) => (p[0] - a[0]) * u[0] + (p[2] - a[2]) * u[1], ys = frames.flatMap((f) => f.joints.map((j) => j[1]));
  const lo = Math.min(...ys) - 0.5, hi = Math.max(...ys) + 0.3, left = -1, right = way + 1, S = Math.min(1600 / (right - left), 500 / (hi - lo));
  const X = (d) => ((d - left) * S).toFixed(1), Y = (y) => ((hi - y) * S).toFixed(1), parents = model.skeleton.parents;
  const ground = Array.from({ length: Math.ceil((right - left) / 0.05) + 1 }, (_, k) => { const d = left + k * 0.05; return `${X(d)},${Y(world.ground(a[0] + u[0] * d, a[2] + u[1] * d))}`; }).join(' ');
  const bones = frames.map((f, k) => { const hue = Math.round(240 * k / Math.max(1, frames.length - 1)); return `<g stroke="hsl(${hue} 80% 45%)">${parents.map((p, j) => (p < 0 ? '' : `<line x1="${X(along(f.joints[p]))}" y1="${Y(f.joints[p][1])}" x2="${X(along(f.joints[j]))}" y2="${Y(f.joints[j][1])}"/>`)).join('')}</g>`; }).join('');
  const w = Math.round((right - left) * S), h = Math.round((hi - lo) * S);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="white"/><polyline points="${ground}" fill="none" stroke="#888" stroke-width="2"/><g stroke-width="1.5">${bones}</g><text x="8" y="18" font-family="sans-serif" font-size="14">${id} ${frames[0].t.toFixed(2)} to ${frames.at(-1).t.toFixed(2)} s, red to blue</text></svg>`;
  const { browser } = await realBrowser({ headless: true });
  await svgPicture(browser, svg, file); await browser.close();
  console.log(`strip: ${file}`);
}
if (strip && frames.length) await drawStrip(strip);
