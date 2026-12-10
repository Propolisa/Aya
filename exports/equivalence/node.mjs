// node node.mjs <package dir/> <scenario> <out.json> [bundle] [--world=recording.json]: a scenario's digests in Node, from
// the sources or a bundle, on its level's World or a recording's (record.mjs)
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { installHost } from '../runtime/host.js';
import { runScenario } from './run.js';
import { recordedWorld } from './recorded.js';
installHost((path) => { try { return new Uint8Array(readFileSync(path.startsWith('file:') ? fileURLToPath(path) : path)); } catch { return null; } });
const [base, name, out, bundle] = process.argv.slice(2).filter((a) => !a.startsWith('--')), recorded = process.argv.find((a) => a.startsWith('--world='))?.slice(8);
const aya = await import(bundle ? 'file:///' + bundle : '../../src/motion/game/character.js');
const result = await runScenario(aya, base, name, ...(recorded ? [recordedWorld(JSON.parse(readFileSync(recorded, 'utf8')))] : []));
writeFileSync(out, JSON.stringify(result));
console.log(`${name}: ${result.frames.length} frames, ${result.ms.toFixed(3)} ms/frame`);
