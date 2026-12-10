// The frame path: the runtime's functions that run while a character plays, found by playing the standard scenarios in
// Node under V8's precise coverage. Loading a package is set-up; only what runs between frames counts.
// Answers null when Hello's package (data/exports/packages/try-godot) is not there to play.
import { Session } from 'node:inspector/promises';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT } from './host.node.mjs';
import { rel } from './graph.mjs';

const PACKAGE = resolve(ROOT, 'data/exports/packages/try-godot/mannequin/');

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
  if (!existsSync(PACKAGE)) return null;
  const { installHost } = await import('../runtime/host.js');
  installHost((path) => { try { return new Uint8Array(readFileSync(path.startsWith('file:') ? fileURLToPath(path) : path)); } catch { return null; } });
  const { GameCharacter } = await import('../../src/motion/game/character.js');
  const { levelWorld } = await import('../equivalence/level.js');
  const { play } = await import('../equivalence/scenario.js');
  const { LEVELS, SCENARIOS } = await import('../equivalence/scenarios.js');
  const base = pathToFileURL(PACKAGE).href + '/';
  const loaded = await Promise.all(Object.values(SCENARIOS).map(async (s) => ({ s, character: await GameCharacter.load(base) })));
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  // (taking coverage resets its counts, so the second take holds the frames alone)
  await session.post('Profiler.takePreciseCoverage');
  for (const { s, character } of loaded) play(character, levelWorld(LEVELS[s.level]), s);
  const coverage = await session.post('Profiler.takePreciseCoverage');
  await session.post('Profiler.stopPreciseCoverage');
  session.disconnect();
  return executedRanges(coverage);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t0 = performance.now(), ranges = await framePath();
  if (!ranges) console.log('no package to play');
  else console.log(`${[...ranges.values()].reduce((n, r) => n + r.length, 0)} functions in ${ranges.size} files run per frame (${(performance.now() - t0).toFixed(0)} ms)`);
}
