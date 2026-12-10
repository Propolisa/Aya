// The compile stage's results read in Node, for the tools that label or study the corpus outside a training run
// (run.mjs, scripts/clip-checks.mjs, scripts/pose-prior.mjs): a compiled set's clips and each clip's compile key.
import { createHash } from 'node:crypto';
import { readFileSync, openSync, readSync, closeSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { compileKey } from '../../training/pipeline/keys.js';

const MAGIC = 0x31465941;
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; } };

// a compiled set's index and a reader of each clip's frames ({ root, q }) by its compile key
export function compiledSet(file) {
  if (!existsSync(file)) return null;
  const fd = openSync(file, 'r'), head = Buffer.alloc(8); readSync(fd, head, 0, 8, 0);
  if (head.readUInt32LE(0) !== MAGIC) { closeSync(fd); return null; }
  const n = head.readUInt32LE(4), index = Buffer.alloc(n); readSync(fd, index, 0, n, 8);
  const clips = JSON.parse(index.toString()).clips, base = Math.ceil((8 + n) / 8) * 8;
  const framesOf = (key) => {
    const e = clips[key]; if (!e) return null;
    const bytes = Buffer.alloc(e.bytes); readSync(fd, bytes, 0, e.bytes, base + e.offset);
    const f = new Float32Array(bytes.buffer, bytes.byteOffset, e.bytes / 4), B = e.bones;
    return Array.from({ length: e.frames }, (_, i) => ({ root: Array.from(f.subarray(3 * i, 3 * i + 3)), q: Array.from({ length: B }, (_, b) => Array.from(f.subarray(e.frames * 3 + (i * B + b) * 4, e.frames * 3 + (i * B + b) * 4 + 4))) }));
  };
  return { clips, framesOf, close: () => closeSync(fd) };
}

// the compile stage's key of each clip (src/training/pipeline/pipeline.js): its source's hash (from the pipeline's memo,
// by its path in the datasets, when size and time agree, else hashed), its cut, and for parkour and PARC their props file's hash
export function compileKeys(clips, { data, cache }) {
  const memo = readJson(join(cache, 'sources.json'), {});
  const hashOf = (file) => {
    const s = statSync(join(data, file), { throwIfNoEntry: false }); if (!s) return null;
    const seen = memo[file]; if (seen && seen[0] === s.size && seen[1] === s.mtimeMs) return seen[2];
    return createHash('sha1').update(readFileSync(join(data, file))).digest('hex');
  };
  const props = { parkour: hashOf('parkour/props.json'), parc: hashOf('parc/props.json') };
  return Object.fromEntries(clips.map((c) => { const set = c.set ?? '100style', h = hashOf(`${set}/${c.file ?? `${c.name}.bvh`}`); return [c.name, h && compileKey(set, h, c.cut, props[set])]; }));
}
