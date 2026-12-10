// node exports/equivalence/record.mjs <package url/> <scenario> <out.json>: a scenario played once in Node on its
// reference World (reference.mjs), the World's answers kept (recorded.js) for a runner to play it on (the generated C#)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installHost } from '../runtime/host.js';
import { GameCharacter, readPackage } from '../../src/motion/game/character.js';
import { play, ready } from './scenario.js';
import { SCENARIOS } from './scenarios.js';
import { referenceOf } from './reference.mjs';
import { recording } from './recorded.js';

installHost((path) => { try { return new Uint8Array(readFileSync(path.startsWith('file:') ? fileURLToPath(path) : path)); } catch { return null; } });
const [base, name, out] = process.argv.slice(2), scenario = SCENARIOS[name], { world, log } = recording(await referenceOf(scenario));
play(ready(new GameCharacter(await readPackage(base))), world, scenario);
writeFileSync(out, JSON.stringify(log));
console.log(`${name}: ${log.length} queries recorded`);
process.exit(0);
