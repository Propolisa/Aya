// A kept export given a training's gait in some clip styles, its moves and the rest of its gait untouched, so runners
// can be added without a retrained move. Usage: node src/training/pipeline/gait.mjs <kept.bin> <trained.bin> <out.bin> "CMU run,ACCAD run"
import '../host.node.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { unpack, packExport } from '../pack.js';
import { withGait } from './pipeline.js';

const read = (file) => { const z = gunzipSync(readFileSync(file)); return unpack(z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength)); };
const [kept, trained, out, styles] = process.argv.slice(2), a = read(kept), b = withGait(a, read(trained), styles.split(','));
writeFileSync(out, gzipSync(new Uint8Array(packExport(b, 2.5e-4))));
console.log(`${out}: ${a.parts.length} gait parts, now ${b.parts.length}; ${b.events.length} moves`);
