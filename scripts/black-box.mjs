// A game's black box read (src/motion/game/black-box.js): played again, and how evenly the game stepped and drew.
//   node scripts/black-box.mjs <tape.json> <package folder> [--rows]
import '../src/training/host.node.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { GameCharacter, readPackage } from '../src/motion/game/character.js';
import { replayed } from '../src/motion/game/black-box.js';

const [file, folder] = process.argv.slice(2), rows = process.argv.includes('--rows');
const web = globalThis.fetch;
globalThis.fetch = async (url, init) => (String(url).startsWith('file:') ? new Response(readFileSync(new URL(url))) : web(url, init));
const tape = JSON.parse(readFileSync(file, 'utf8')), pkg = await readPackage(pathToFileURL(`${folder}/`));
if (tape.package.version !== pkg.manifest.version) console.log(`the tape is of version ${tape.package.version}, this package ${pkg.manifest.version}`);

const steps = tape.parts.flatMap((p) => p.steps), again = replayed(tape, new GameCharacter(pkg)), odd = again.find((r) => r.odd)?.odd;
console.log(`${steps.length} steps, ${steps.reduce((t, s) => t + s.dt, 0).toFixed(1)} s; played again ${again.length}, at most ${(1000 * Math.max(...again.map((r) => r.off))).toFixed(2)} mm off${odd ? `, parting at ${odd.asked} ${JSON.stringify(odd.args)}` : ''}`);

// how unevenly a point goes: the change of its speed from one step to the next, as a share of its speed (middle, 9 in 10)
const share = (list, k) => list.sort((a, b) => a - b)[Math.floor(list.length * k)];
function uneven(name, points) {
  const speeds = points.slice(1).map((p, i) => (p && points[i] ? Math.hypot(...p.map((v, k) => v - points[i][k])) / steps[i + 1].dt : null));
  const changes = speeds.slice(1).map((v, i) => (v === null || speeds[i] === null || v + speeds[i] < 0.1 ? null : (2 * Math.abs(v - speeds[i])) / (v + speeds[i]))).filter((v) => v !== null);
  if (changes.length) console.log(`${name}: speed changes ${(100 * share(changes, 0.5)).toFixed(0)}% a step, ${(100 * share(changes, 0.9)).toFixed(0)}% in the worst tenth`);
}
uneven('Character', steps.map((s) => s.at));
for (const s of steps) for (const [note, points] of Object.entries(s.notes ?? {})) for (const [k, v] of Object.entries(points)) if (!Array.isArray(v) || v.length !== 3) delete points[k];
for (const name of new Set(steps.flatMap((s) => Object.entries(s.notes ?? {}).flatMap(([note, points]) => Object.keys(points).map((k) => `${note}.${k}`))))) { const [note, k] = name.split('.'); uneven(name, steps.map((s) => s.notes?.[note]?.[k] ?? null)); }
const passed = steps.slice(1).filter((s) => s.passed !== null), took = steps.map((s) => s.took);
console.log(`between steps ${share(passed.map((s) => s.passed), 0.5).toFixed(1)} ms, ${share(passed.map((s) => s.passed), 0.99).toFixed(1)} at most in 99%; a step takes ${share([...took], 0.5).toFixed(2)} ms, ${share([...took], 0.99).toFixed(2)}`);
if (rows) steps.forEach((s, i) => console.log(i, s.frame, s.dt.toFixed(4), s.at.map((v) => v.toFixed(3)).join(' '), (again[i]?.off ?? NaN).toExponential(1)));
