// AYA=http://localhost:5604 node scripts/skeleton-pictures.mjs <folder> [first]: the Skeleton pictures, numbered
// from `first` (1): skeleton-<n>.png the ten characters playing the same walk, mantle and reach, skeleton-<n+1>.png a
// table of each one's numbers on the named tapes against the canonical skeleton's, worse ones marked
import { realBrowser } from './browser.mjs';
import { setup, TAPE_IDS } from './skeletons.mjs';
import { measureCharacters } from '../src/motion/skeleton-checks.js';

const [folder, first = '1'] = process.argv.slice(2), shot = (k) => `${folder}/skeleton-${+first + k}.png`, AYA = process.env.AYA ?? 'http://localhost:5604';
const { model, characters } = setup(), rows = measureCharacters(model, characters, TAPE_IDS);
const SHOWN = [{ id: 'start-run-stop', label: 'Walk', until: 2.6 }, { id: 'mantle', label: 'Mantle', until: 3.4 }, { id: 'reach', label: 'Reach', until: 2 }];

// a column: its heading, the tape, the number and how it shows; `worse` when a character's is worse than the canonical's
const COLUMNS = [
  ...['start-run-stop', 'mantle', 'turn', 'strafe-backward', 'slope'].flatMap((t) => [[t, 'slide', 'slide m/s', (v) => v.toFixed(3)], [t, 'snap', 'snaps', String]]),
  ['start-run-stop', 'float', 'float s', (v) => v.toFixed(2)], ['reach', 'hand', 'hand cm', (v) => (v * 100).toFixed(1)], ['reach', 'reach', 'to aim cm', (v) => (v * 100).toFixed(1)], ['reach', 'snap', 'snaps', String],
];
const TOLERANCE = { slide: 0.005, hand: 0.005, reach: 0.005, float: 0.02 };
const worst = (name, key) => Math.max(...TAPE_IDS.map((t) => rows[t][name][key].deg));
function table() {
  const head = `<tr><th>Character</th><th>legs</th>${COLUMNS.map(([t, , h]) => `<th>${t.replace('start-run-stop', 'walk').replace('strafe-backward', 'strafe')}<br>${h}</th>`).join('')}<th>twist °</th><th>bend °</th><th>drift cm</th><th>unmapped</th></tr>`;
  const cells = (name) => COLUMNS.map(([t, key, , show]) => {
    const v = rows[t][name][key], c = rows[t].canonical[key], worse = name !== 'canonical' && v > c + (TOLERANCE[key] ?? 0);
    return `<td class="${worse ? 'worse' : ''}">${v === null ? '' : show(v)}</td>`;
  }).join('');
  const body = [`<tr><td>Canonical</td><td>1.00</td>${cells('canonical')}<td></td><td></td><td></td><td></td></tr>`, ...characters.map((c) => `<tr><td>${c.name}</td><td>${c.binding.ratio.toFixed(2)}</td>${cells(c.name)}<td>${worst(c.name, 'twist').toFixed(1)}</td><td>${worst(c.name, 'bend').toFixed(1)}</td><td>${(Math.max(...TAPE_IDS.map((t) => rows[t][c.name].drift)) * 100).toFixed(1)}</td><td>${c.report.tips.length + c.report.extra.length} tips</td></tr>`)];
  return `<h1>Mixamo characters on Aya's Skeleton retargeter, against the canonical skeleton (first-cut model, Gym checks)</h1><table>${head}${body.join('')}</table>
    <p class="note">legs: leg length over the canonical's. slide: foot slide at the 90th percentile; snaps: pose snaps; float: seconds floating; hand: how far the hand lands from the canonical's while it touches; to aim: nearest wrist to the reach target. twist: worst roll of a bone against its canonical bone; bend: worst knee or elbow plane against the canonical's (180 would be inverted); drift: a planted foot's travel beyond the canonical's. Red: worse than the canonical. All ten detected as Mixamo with every body chain whole and mapped and fingers in chains of their own; unmapped: only tip bones.</p>`;
}

const { browser, page } = await realBrowser({ headless: true, viewport: { width: 1700, height: 1200 } });
try {
  await page.goto(`${AYA}/scripts/skeleton-sheet.html`); await page.waitForFunction(() => window.skeletonSheetReady, null, { timeout: 120000 });
  const shots = await page.evaluate((args) => window.skeletonSheet(args), { characters: characters.map((c) => ({ key: c.name, file: c.file })), tapes: SHOWN });
  await page.evaluate(({ shots, names }) => {
    const out = document.getElementById('out');
    out.innerHTML = `<h1>The ten Mixamo characters bound by their detected Skeletons, same frames; lines: the canonical skeleton</h1><div class="grid" style="grid-template-columns: 24px repeat(${names.length}, 150px)">
      <span></span>${names.map((n) => `<span class="label">${n}</span>`).join('')}${shots.map((s) => `<span class="label row">${s.label}</span>${s.row.map((src) => `<img src="${src}">`).join('')}`).join('')}</div>`;
  }, { shots, names: characters.map((c) => c.name) });
  await page.locator('#out').screenshot({ path: shot(0) });
  await page.evaluate((html) => { document.getElementById('out').innerHTML = html; }, table());
  await page.locator('#out').screenshot({ path: shot(1) });
  console.log(`pictures: ${shot(0)} ${shot(1)}`);
} finally { await browser.close(); }
