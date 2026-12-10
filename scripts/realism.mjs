// Realism measures over a played tape, the numbers motion quality is judged by (as animation QA measures them): run on
// the course's scenarios or on any tape, each frame of the body and pose read as the page plays it.
//   pose jump:   a joint's acceleration relative to the hips (m/s^2, from its place over three frames) far beyond its
//                own over the run (its 90th percentile): a snap, a pose replaced within a frame, where a runner's knee
//                driving through each stride is its own usual motion
//   momentum:    the root's horizontal speed curve: its largest acceleration (m/s^2) and the speed lost entering a move
//                (the lowest speed in the move's first half second against the speed just before it: hesitation; not
//                for stops and turn-backs, which slow by nature)
//   foot lock:   while a foot is down (the motion's own contact for its toe, at CONTACT or more: what the body locks),
//                how fast it slides (skate, m/s)
//   floating:    stretches with no foot down (every contact under CONTACT_OFF) of FLOAT s or more whose hips do not
//                fall as gravity has them (a vertical acceleration under FALL m/s^2 down: a hover, not a flight)
//   stride:      at speed, the steps' length and rate (a sped-up run takes short, quick steps; a sprint long, hard ones)
//   through:     how far the body passes into the town's geometry (its boxes, items and terrain, as the engine adapter
//                lays the town in a scene): the deepest part, its depth and the frames it is through
// It plays on the project's default Character, or the one --runtime names (runtimes.mjs).
// Usage: node realism.mjs [port] [tape.json ... | pattern] [--runtime new|character:<id>] [--project name] [--sheet prefix.png]
// (no tapes: the course's scenarios, those matching a pattern; --sheet: contact sheets of the runs through geometry
// about their deepest moments, worst first)
// The measures themselves are the quality checks (src/checks) through src/motion/metrics.js, the same numbers
// the Gym judges every runtime by.
import { readFileSync } from 'fs';
import { svgPicture } from './browser.mjs';
import { COURSE } from '../src/motion/gyms/scenarios.js';
import { runtimeArgs, townPage } from './runtimes.mjs';
import { measure, problems, LIMITS } from '../src/motion/metrics.js';
import { levelWorld } from '../src/engines/babylon/index.js';
import { throughRow, sheetSvg } from '../src/motion/sheet.js';
export { problems, LIMITS };
const ROWS = 15;

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const argv = process.argv.slice(2), sheetAt = argv.indexOf('--sheet'), sheet = sheetAt < 0 ? null : argv.splice(sheetAt, 2)[1], asked = runtimeArgs(argv);
  const [, ...args] = argv, files = args.filter((a) => a.endsWith('.json'));
  const tapes = files.length ? files.map((f) => [f, [JSON.parse(readFileSync(f, 'utf8')), {}]]) : Object.entries(COURSE).filter(([n]) => !args[0] || new RegExp(args[0]).test(n));
  const { browser, runtimes, play } = await townPage(asked);
  const world = await levelWorld({ world: 'town' }), through = [], failed = runtimes.map(() => 0);
  for (const [file, scenario] of tapes) {
    const lines = [];
    for (const [k, runtime] of runtimes.entries()) {
      const { track } = await play(runtime, file, scenario), m = measure(track, LIMITS, world), found = problems(m), sprint = m.checks.stride.summary;
      if (found.length) failed[k]++;
      if (sheet) through.push(throughRow(track, world, runtimes.length > 1 ? `${file} (${runtime})` : file));
      lines.push(`${m.frames} frames; ${found.join('; ') || 'no problems'}${sprint.steps ? `; at speed: steps ${sprint.step.toFixed(2)} m at ${sprint.rate.toFixed(1)} a second (${sprint.speed.toFixed(1)} m/s)` : ''}`);
      if (process.env.DETAIL) lines.push(JSON.stringify({ ...m, track: undefined }, null, 1).slice(0, 4000));
    }
    console.log(runtimes.length > 1 ? `${file}\n${lines.map((l, k) => `  ${runtimes[k].padEnd(20)} ${l}`).join('\n')}` : `${file}: ${lines.join('\n')}`);
  }
  console.log(runtimes.map((r, k) => `${r}: ${failed[k] ? `${failed[k]} of ${tapes.length} with problems` : 'all clean'}`).join('; '));
  const rows = through.filter(Boolean).sort((a, b) => b.depth - a.depth);
  for (let k = 0; k * ROWS < rows.length; k++) {
    const part = rows.slice(k * ROWS, (k + 1) * ROWS), file = rows.length > ROWS ? sheet.replace(/\.png$/, `-${k + 1}.png`) : sheet;
    await svgPicture(browser, `<div style="display:flex;flex-direction:column;gap:4px">${part.map((r) => sheetSvg({ zoom: 1.4, scenarios: [r.scenario], runs: [r.run] })).join('')}</div>`, file);
    console.log(`sheet: ${file}`);
  }
  await browser.close();
}
