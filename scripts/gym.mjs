// The Gym's runner: plays a gym's scenarios on each runtime asked, in a headless browser on Aya's dev server, judges every
// track with src/motion/metrics.js, and writes what the Gym editor shows to data/gym/<gym>: results.json (by
// runtime) and poses.json (the contact sheet's frames). Runtimes: pipeline:<id> (a Pipeline datablock), character:<id> (a Character datablock: its
// pipeline with its layers and rules).
// Usage: node scripts/gym.mjs <gym id> <runtime> [runtime] [--project name] [--only pattern] [--sheet file.png] [--rows pattern] [--board file.png]
//   the gym from data/project/gyms/<id>.json; with - for the id, { gym, runtimes, only, project } as JSON on stdin
//   --project: a named project's gym (projects/<name>); its pipelines and characters then play in Node, no browser
//   --sheet: the contact sheet of both runs as a picture, its rows the scenarios matching --rows (six spread by default)
//   --board: the parity scoreboard of the second runtime against the first, action by action, as a picture
//   --report: no runs, only the scoreboard and pictures from the results kept
// A progress line a scenario; the last line is { runs } as JSON. AYA: the dev server.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { realBrowser, playground, svgPicture, ayaUrl } from './browser.mjs';
import { Gym, tapeOf, runOf, scoreboard } from '../src/motion/gym.js';
import { recordPipeline, recordCharacterBlock } from '../src/motion/runtimes/pipeline.js';
import { sheetPoses, sheetSvg } from '../src/motion/sheet.js';
import { levelWorld } from '../src/engines/babylon/index.js';
import { boardHtml } from '../src/motion/gyms/board.js';
import { readProject, projectRoot } from '../server/blocks.js';
import { resolveData } from '../src/core/doc.js';
import '../src/motion/preset-library.js';
import { syncScripts } from '../src/scripts/run.js';

const here = path.dirname(fileURLToPath(import.meta.url)), READY = 180;
const args = process.argv.slice(2), report = args.includes('--report') && !!args.splice(args.indexOf('--report'), 1), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const sheet = flag('--sheet'), rows = flag('--rows'), onlyFlag = flag('--only'), projectFlag = flag('--project'), board = flag('--board');
const stdin = () => new Promise((done) => { let s = ''; process.stdin.on('data', (d) => { s += d; }); process.stdin.on('end', () => done(JSON.parse(s))); });
const input = args[0] === '-' ? await stdin() : { gym: JSON.parse(readFileSync(path.join(projectRoot(projectFlag), 'gyms', `${args[0]}.json`), 'utf8')), runtimes: args.slice(1), only: onlyFlag, project: projectFlag };
const gym = Gym.schema.parse({ id: args[0], name: args[0], ...input.gym }), scenarios = gym.scenarios.filter((s) => !input.only || new RegExp(input.only).test(s.id));
const out = path.join(here, 'gym-out', gym.id), world = await levelWorld(gym.level), headingOf = (id) => gym.scenarios.find((s) => s.id === id)?.heading ?? 0;
const say = (line) => console.log(line);


// a Pipeline or a Character: its characters against the level as Babylon meshes, through the
// engine adapter, played by the page's own modules (aya.gymTracks, gym.ui.js) once the project has loaded
async function frameworkTracks(browser, kind, id) {
  const page = await browser.newPage();
  await page.goto(`${ayaUrl()}/?workspace=gym`);
  await page.waitForFunction(() => globalThis.aya?.gymTracks && document.getElementById('app')?.childElementCount > 0, null, { timeout: READY * 1000 });
  const list = await page.evaluate(([kind, id, level, tapes]) => globalThis.aya.gymTracks(kind, id, level, tapes), [kind, id, gym.level, scenarios.map((s) => tapeOf(s))]);
  await page.close();
  return Object.fromEntries(scenarios.map((s, k) => [s.id, list[k]]));
}

// a Pipeline or a Character of a named project played in Node: its model file (built when missing), the level laid in a
// scene on a NullEngine through the engine adapter, a scenario at a time
async function nodeTracks(kind, id) {
  const { useNodeRuntime } = await import('../src/motion/runtimes/node.mjs');
  useNodeRuntime({ say });
  const data = resolveData(readProject(projectRoot(input.project))), block = data[`${kind}s`]?.[id], tracks = {};
  syncScripts(data.scripts);
  if (!block) throw new Error(`no ${kind}s["${id}"] in the ${input.project} project`);
  for (const [k, s] of scenarios.entries()) {
    const started = performance.now(), [track] = kind === 'pipeline' ? await recordPipeline({ ...block, id }, [tapeOf(s)], world) : await recordCharacterBlock(block, data, [tapeOf(s)], world);
    tracks[s.id] = track;
    const kinds = [...new Set(track.frames.map((f) => f.move?.kind).filter(Boolean))];
    say(`[${kind}:${id}] ${k + 1}/${scenarios.length} ${s.id}: ends at height ${track.frames.at(-1).base?.toFixed(2)}, moves ${kinds.join(' ') || 'none'} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
  }
  return tracks;
}

const tracksOf = (runtime) => { const [kind, id] = runtime.split(':'); return input.project ? nodeTracks(kind, id) : browserOf().then((b) => frameworkTracks(b, kind, id)); };

// the contact sheet's picture: the scenarios matching --rows, else six spread over the gym
function picture(browser, poses, file) {
  const spread = scenarios.filter((_, k, all) => k % Math.max(1, Math.floor(all.length / 6)) === 0).slice(0, 6), shown = rows ? scenarios.filter((s) => new RegExp(rows).test(s.id)) : spread;
  return svgPicture(browser, sheetSvg({ scenarios: shown, runs: Object.entries(poses).map(([runtime, p]) => ({ runtime, poses: p })) }), file);
}
// the scoreboard's picture: its page on its own, no dev server needed
async function boardPicture(browser, results, file) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 600 } });
  await page.setContent(boardHtml(gym.name, input.runtimes, scoreboard({ ...gym, results }, input.runtimes)));
  await page.locator('#board').screenshot({ path: file }); await page.close();
}

// (a browser only when a run or a picture needs one)
let browser = null; const browserOf = async () => (browser ??= (await realBrowser({ headless: true })).browser);
const runs = {}, poses = existsSync(path.join(out, 'poses.json')) ? JSON.parse(readFileSync(path.join(out, 'poses.json'), 'utf8')) : {};
try {
  for (const runtime of report ? [] : input.runtimes) {
    let tracks = {}, error;
    try { ({ error, ...tracks } = await tracksOf(runtime)); } catch (e) { error = e.message; }
    if (error) say(`[${runtime}] ${error}`);
    runs[runtime] = runOf(gym, runtime, tracks, error, world);
    poses[runtime] = { ...(input.only ? poses[runtime] : {}), ...Object.fromEntries(Object.entries(tracks).map(([id, t]) => [id, sheetPoses(t, world, { heading: headingOf(id) })])) };
    // (TRACKS: a file the whole tracks are written to, for pictures)
    if (process.env.TRACKS) writeFileSync(process.env.TRACKS, JSON.stringify(tracks));
    const passed = Object.values(runs[runtime].scenarios).filter((s) => s.passed).length;
    say(`[${runtime}] ${passed} of ${Object.keys(runs[runtime].scenarios).length} passed`);
  }
  mkdirSync(out, { recursive: true });
  const kept = existsSync(path.join(out, 'results.json')) ? JSON.parse(readFileSync(path.join(out, 'results.json'), 'utf8')) : {};
  // (a run of some scenarios keeps the others' results)
  const merged = Object.fromEntries(Object.entries(runs).map(([r, run]) => [r, { ...run, scenarios: { ...(input.only ? kept[r]?.scenarios : {}), ...run.scenarios } }]));
  writeFileSync(path.join(out, 'results.json'), JSON.stringify({ ...kept, ...merged }));
  writeFileSync(path.join(out, 'poses.json'), JSON.stringify(poses));
  if (sheet) { await picture(await browserOf(), Object.fromEntries(input.runtimes.map((r) => [r, poses[r] ?? {}])), sheet); say(`sheet: ${sheet}`); }
  if (input.runtimes.length === 2) for (const a of scoreboard({ ...gym, results: { ...kept, ...merged } }, input.runtimes)) say(`${a.parity ? 'PARITY' : 'not yet'} ${a.action}: does ${a.done.join(' / ')} of ${a.scenarios}, problems a tape ${a.problems.join(' / ')}, clipping ${a.clipping.join(' / ')} cm${a.missed.length ? `; missed ${a.missed.map((m) => `${m.name} (${m.problems.join('; ')})`).join(', ')}` : ''}`);
  if (board) { await boardPicture(await browserOf(), { ...kept, ...merged }, board); say(`board: ${board}`); }
} finally { await browser?.close(); }
console.log(JSON.stringify({ runs }));
