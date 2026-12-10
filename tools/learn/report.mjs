// The Gym and cost tables for charts.py, from what the other scripts wrote: gym.mjs --out (each pipeline's ledge gym
// and named tapes), scripts/gym.mjs's results.json (the baseline), assess.mjs --out (style lean, held out) and bench.mjs --out.
// Usage: node tools/learn/report.mjs --gym gym.json --baseline results.json --course gym.json --baseline-course results.json
//   --assess id=assess.json [more] --cost cost.json --out dir
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { totals } from './gym.mjs';

const args = process.argv.slice(2), all = (name) => args.flatMap((a, i) => (args[i - 1] === `--${name}` ? [a] : [])), one = (name) => all(name)[0];
const read = (file) => JSON.parse(readFileSync(file, 'utf8')), out = one('out');
const gym = read(one('gym')), baseline = read(one('baseline')).baseline, assess = Object.fromEntries(all('assess').map((a) => { const [id, file] = a.split('='); return [id, read(file)]; }));
const ids = Object.keys(gym), sumTapes = (t) => Object.values(t).reduce((a, v) => a + v.problems, 0);

const rows = (label, of, baselineValue = '') => [label, baselineValue, ...ids.map((id) => of(id))];
const ledge = Object.fromEntries(ids.map((id) => [id, gym[id].gym])), baselineTotals = totals({ rows: baseline.scenarios });
const course = read(one('course')), baselineCourse = totals({ rows: read(one('baseline-course')).baseline.scenarios }), courseOf = (id) => course[id]?.gym ?? {};
const table = {
  title: 'The Gym: ledge gym (54 tapes), course gym (37) and the named tapes', columns: ["baseline", ...ids], width: 10,
  rows: [
    rows('ledges cleared', (id) => `${ledge[id].cleared}/54`, `${baselineTotals.cleared}/54`),
    rows('problems a tape', (id) => ledge[id].problems, baselineTotals.problems),
    rows('floating, s a tape', (id) => ledge[id].floating, baselineTotals.floating),
    rows('snaps a tape', (id) => ledge[id].snaps, baselineTotals.snaps),
    rows('slide, m/s (90th pct)', (id) => ledge[id].skate, baselineTotals.skate),
    rows('course (37): problems a tape', (id) => courseOf(id).problems ?? '', baselineCourse.problems),
    rows('course: floating, s a tape', (id) => courseOf(id).floating ?? '', baselineCourse.floating),
    rows('course: snaps a tape', (id) => courseOf(id).snaps ?? '', baselineCourse.snaps),
    rows('course: slide, m/s', (id) => courseOf(id).skate ?? '', baselineCourse.skate),
    rows('named tapes: problems', (id) => sumTapes(gym[id].tapes), 'n/a'),
    ...['start-run-stop', 'strafe-backward', 'turn', 'mantle', 'slope'].map((t) => rows(`  ${t}`, (id) => gym[id].tapes[t].problems, 'n/a')),
    rows('style lean off, deg a style', (id) => assess[id]?.missRuntime ?? '', 'n/a'),
    rows('held out: joints, cm', (id) => assess[id]?.held.place ?? '', 'n/a'),
    rows('held out: period, %', (id) => assess[id]?.held.period ?? '', 'n/a'),
    rows('held out: contact (0-1)', (id) => assess[id]?.held.contact ?? '', 'n/a'),
  ],
};
writeFileSync(join(out, 'gym-table.json'), JSON.stringify(table));

const cost = read(one('cost')), runtimes = Object.keys(cost.node.runtime), dec = (n, k, batch) => n?.networks?.[k]?.[batch] ?? '';
const place = [['Node', cost.node], ...Object.entries(cost.browser).map(([rate, b]) => [`Chromium ${rate}x`, b])];
writeFileSync(join(out, 'cost-table.json'), JSON.stringify({
  title: 'Cost a character a frame, microseconds (the whole runtime; the decompressor alone, batch 1 and 64)', width: 11,
  columns: [...runtimes.map((r) => `runtime: ${r}`), 'decoder simd (1 / 64)', 'decoder js (1 / 64)'],
  rows: place.map(([label, b]) => [label, ...runtimes.map((r) => b.runtime[r]), `${dec(b, 'wasm simd', 1)} / ${dec(b, 'wasm simd', 64)}`, `${dec(b, 'js f32', 1)} / ${dec(b, 'js f32', 64)}`]),
}));
