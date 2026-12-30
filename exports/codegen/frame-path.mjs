// The frame path: the runtime's functions that run while a character plays, found by playing the standard scenarios in
// Node under V8's precise coverage, each through the shipped player so its pose is retargeted to its model as an
// engine's is. Loading a package is set-up; only what runs between frames counts.
// It plays Hello's mannequin, its package made from the tracked project (projects/hello) as the dev server writes one,
// and kept under a hash of everything that makes it, so it is made once while they are unchanged.
import { Session } from 'node:inspector/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT } from './host.node.mjs';
import { rel } from './graph.mjs';
import { TYPES, inputsHash, trackedData } from './tracked.mjs';

const CHARACTER = 'mannequin';
// (what writes a package: the dev server's writer with the modules it loads as it writes, and the files it reads)
const WRITERS = ['server/package.js', 'src/motion/game/package.js', 'src/export/package.js', 'src/export/worn.js', 'src/motion/model.js'];
const READ = ['src/input/prompts', 'src/corpus/licences'];

// Hello's package folder, made if what makes it changed
async function helloPackage() {
  const root = resolve(ROOT, 'data/exports/frame-path', inputsHash(['hello'], [...TYPES, ...WRITERS], READ)), dir = join(root, 'hello', CHARACTER);
  if (existsSync(join(dir, 'manifest.json'))) return dir;
  const { characterData } = await import('../../src/motion/game/package.js'), { packageWriter } = await import('../../server/package.js');
  await packageWriter(() => {}, root).write('hello', CHARACTER, characterData(await trackedData('hello'), CHARACTER));
  return dir;
}

// each executed function's [start, end] source range, by file relative to the repo
function executedRanges(coverage) {
  const ranges = new Map();
  for (const script of coverage.result) {
    if (!script.url.startsWith('file:')) continue;
    const file = rel(fileURLToPath(script.url));
    for (const fn of script.functions) {
      const whole = fn.ranges[0];
      if (whole.count === 0) continue;
      if (!ranges.has(file)) ranges.set(file, []);
      ranges.get(file).push([whole.startOffset, whole.endOffset]);
    }
  }
  return ranges;
}

export async function framePath() {
  const PACKAGE = await helloPackage();
  const { installHost } = await import('../runtime/host.js');
  installHost((path) => { try { return new Uint8Array(readFileSync(path.startsWith('file:') ? fileURLToPath(path) : path)); } catch { return null; } });
  const { GameCharacter } = await import('../../src/motion/game/character.js');
  const { levelWorld } = await import('../equivalence/level.js');
  const { begin, intentsOf } = await import('../equivalence/scenario.js');
  const { LEVELS, SCENARIOS } = await import('../equivalence/scenarios.js');
  const { createPlayer } = await import('../runtime/play.js');
  const base = pathToFileURL(PACKAGE).href + '/';
  const loaded = await Promise.all(Object.values(SCENARIOS).map(async (s) => { const character = await GameCharacter.load(base); return { s, character, player: createPlayer(character) }; }));
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  // (taking coverage resets its counts, so the second take holds the frames alone)
  await session.post('Profiler.takePreciseCoverage');
  for (const { s, character, player } of loaded) {
    const world = levelWorld(LEVELS[s.level]);
    begin(character, world, s);
    for (const intent of intentsOf(s)) player.drive(s.dt ?? 1 / 30, intent, world);
  }
  const coverage = await session.post('Profiler.takePreciseCoverage');
  await session.post('Profiler.stopPreciseCoverage');
  session.disconnect();
  return executedRanges(coverage);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t0 = performance.now(), ranges = await framePath();
  console.log(`${[...ranges.values()].reduce((n, r) => n + r.length, 0)} functions in ${ranges.size} files run per frame (${(performance.now() - t0).toFixed(0)} ms)`);
}
