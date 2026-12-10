// Content-addressed blobs in a store area ({ list, read, write, remove }, store.js): each datablock kept once, gzipped, as
// blobs/<hash>.gz, so what another snapshot or revision holds already costs nothing again. Recovery snapshots and
// revisions both keep their content so.
import { hashOf } from './store.js';

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const gzip = (text) => pipe(new TextEncoder().encode(text), new CompressionStream('gzip'));
const gunzip = async (bytes) => new TextDecoder().decode(await pipe(bytes, new DecompressionStream('gzip')));
export const blobOf = (hash) => `blobs/${hash}.gz`;
export const json = (value) => new TextEncoder().encode(JSON.stringify(value));
export const parsed = (bytes) => (bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null);

export function createBlobs(area) {
  let listed = null;
  const names = async () => (listed ??= new Set((await area.list()).map((f) => f.name)));
  return {
    // a block kept by its hash: { hash, added } (the bytes it added, 0 when it was there). have: the area's file names, as
    // a caller that removes blobs lists them; else those listed once
    async put(block, have) {
      const hash = hashOf(block), name = blobOf(hash), held = have ?? await names();
      if (held.has(name)) return { hash, added: 0 };
      const bytes = await gzip(JSON.stringify(block));
      await area.write(name, bytes); held.add(name);
      return { hash, added: bytes.length };
    },
    // the block kept as hash, null when the area has none
    async get(hash) { const bytes = hash && await area.read(blobOf(hash)); return bytes ? JSON.parse(await gunzip(bytes)) : null; },
  };
}
