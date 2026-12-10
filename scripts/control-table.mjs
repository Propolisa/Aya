// The control gym's table: each action's measures (src/checks/control.js) summed or averaged over its tapes, one
// column a runtime, the better of each row marked, as a picture.
// Usage: node scripts/control-table.mjs <out.png> <label=tracks.json>... [--project name]
//   the tracks files are what scripts/gym.mjs writes with TRACKS=<file>
import { readFileSync } from 'fs';
import path from 'path';
import { realBrowser } from './browser.mjs';
import { projectRoot } from '../server/blocks.js';
import { judge } from '../src/checks/index.js';
import { useBabylon, buildLevel, babylonWorld, levelWorld } from '../src/engines/babylon/index.js';

const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const project = flag('--project') ?? 'parkour', [out, ...runs] = args;
const gym = JSON.parse(readFileSync(path.join(projectRoot(project), 'gyms', 'control.json'), 'utf8')), world = await levelWorld(gym.level);
// (the walls alone, the ground lowered out of reach: how deep the body goes into a wall, not the floor)
const B = await useBabylon(), scene = new B.Scene(new B.NullEngine());
buildLevel(scene, { boxes: gym.level.boxes.filter((b) => /^wall( turned)?$/.test(b.name)) }).ground.position.y = -10;
const walls = babylonWorld(scene);
const columns = runs.map((r) => { const [label, file] = r.split('='); return { label, tracks: JSON.parse(readFileSync(file, 'utf8')) }; });

// each scenario's checks judged on each column's track, and the intersect check against the walls
const judged = columns.map(({ tracks }) => Object.fromEntries(gym.scenarios.filter((s) => tracks[s.id]).map((s) => [s.id, { ...judge(tracks[s.id], s.checks, world), ...judge(tracks[s.id], [{ id: 'intersect' }], walls) }])));
const of = (action) => gym.scenarios.filter((s) => s.action === action).map((s) => s.id);
const values = (k, ids, read) => ids.map((id) => judged[k][id]).filter(Boolean).map(read).filter((v) => v !== null && v !== undefined);
const sum = (v) => (v.length ? +v.reduce((a, x) => a + x, 0).toFixed(2) : null), mean = (v) => (v.length ? +(sum(v) / v.length).toFixed(2) : null), most = (v) => (v.length ? Math.max(...v) : null);
// (each row: its label, how it reads over the tapes, and which way is better)
const ROWS = [
  ['Run-back', 'moving against the stick, s (all tapes)', 'run-back', (j) => j.against.summary.seconds, sum, 'lower'],
  ['', 'stick to commit, s (mean)', 'run-back', (j) => j.commit.summary.seconds, mean, 'lower'],
  ['Walls', 'jolt at the wall, m/s² (worst)', 'walls', (j) => j.jolt.summary.worst, most, 'lower'],
  ['', 'pushes in and out of the wall (all tapes)', 'walls', (j) => j.jolt.summary.reversals, sum, 'lower'],
  ['', 'deepest into the wall, cm', 'walls', (j) => +(j.intersect.summary.depth * 100).toFixed(0), most, 'lower'],
  ['', 'frames through the wall (all tapes)', 'walls', (j) => j.intersect.summary.frames, sum, 'lower'],
  ['Ledge turn', 'turned on the 0.4 m top, of 6', 'ledge turn', (j) => (j.turned.summary.seconds !== null ? 1 : 0), sum, 'higher'],
  ['', 'seconds to turn (mean of those turned)', 'ledge turn', (j) => j.turned.summary.seconds, mean, 'lower'],
  ['Edges', 'unintended falls, 0.2 to 0.5 m from the edge (19 tapes)', 'edges', (j) => j.falls.summary.falls, sum, 'lower'],
  ['Teeter', 'unintended falls, run at an edge (3 tapes)', 'teeter', (j) => j.falls.summary.falls, sum, 'lower'],
];
const rows = ROWS.map(([group, label, action, read, total, better]) => {
  const cells = columns.map((_, k) => total(values(k, of(action), read))), known = cells.filter((v) => v !== null), best = better === 'lower' ? Math.min(...known) : Math.max(...known);
  return `<tr><td class="g">${group}</td><td>${label}</td>${cells.map((v) => `<td class="n${v === best ? ' best' : ''}">${v ?? '-'}</td>`).join('')}</tr>`;
});
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#1d1d1d;color:#ddd;font:13px/1.4 system-ui,sans-serif}#t{padding:12px;width:max-content}
h1{font-size:15px;margin:0 0 8px}table{border-collapse:collapse}th,td{padding:5px 12px;text-align:left;border-top:1px solid #333}th{color:#999;font-weight:400}
td.n{text-align:right;font-variant-numeric:tabular-nums}td.g{color:#fff;font-weight:600}.best{color:#7bd88f;font-weight:600}</style>
<div id="t"><h1>Control gym: ${gym.scenarios.length} tapes, the better of each row in green</h1><table><tr><th></th><th>Measure</th>${columns.map((c) => `<th>${c.label}</th>`).join('')}</tr>${rows.join('')}</table></div>`;
const { browser } = await realBrowser({ headless: true });
const page = await browser.newPage({ viewport: { width: 1100, height: 600 } });
await page.setContent(html); await page.locator('#t').screenshot({ path: out });
await browser.close();
console.log(out);
