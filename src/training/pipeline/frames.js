// A compiled clip set: every clip's frames at 30 fps on 100STYLE's skeleton, as the compile stage made them, read back by
// direct reads (no parsing) in Node and the browser. Little-endian. Layout: MAGIC (uint32), index length (uint32), the
// index (JSON), padding to 8 bytes, then each clip's block at its offset (from the end of the padding):
//   root: Float32 frames x 3, q: Float32 frames x bones x 4, props (moving props only): Float32 frames x props x 7
//   (centre, size, yaw), joint weights (only when they vary over frames): Uint8 frames x bones (0 to 255 for 0 to 1).
//   Props that stand still (a clip's terrain) sit in the index as JSON, as do joint weights constant over the clip
//   (`weight`, one per bone); a clip with neither has every joint measured (corpus/weights.js).
// Index: { format, set, version (the compile stage's), clips: { <key>: { frames, bones, unmeasured, weight, weights, strokes, props, offset, bytes } } }
// (strokes: its cycles found stroke by stroke, under this bandwidth, Hz)
import { allOnes } from '../../corpus/weights.js';

export const MAGIC = 0x31465941, FORMAT = 1; // 'AYF1'
const PROP = 7;

// a clip's weights as the index keeps them: none, one per bone, or every frame's in the block
function weightLayout(frames, B) {
  const w = frames.weights; if (!w || allOnes(w)) return {};
  const first = w.subarray(0, B);
  return w.every((x, i) => x === first[i % B]) ? { weight: Array.from(first, (x) => +x.toFixed(4)) } : { weights: 'frames', bytes: Uint8Array.from(w, (x) => Math.round(x * 255)) };
}

// a clip's frames as one block, and its index entry (without offset)
export function encodeClip(frames) {
  const n = frames.length, B = frames[0]?.q.length ?? 0, moving = n > 1 && frames[0].props && frames[1].props !== frames[0].props;
  const P = moving ? frames[0].props.length : 0, { bytes, ...weight } = weightLayout(frames, B), floats = n * (3 + 4 * B + PROP * P);
  const block = new Float32Array(floats + Math.ceil((bytes?.length ?? 0) / 4));
  if (bytes) new Uint8Array(block.buffer, floats * 4, bytes.length).set(bytes);
  frames.forEach((f, i) => {
    block.set(f.root, i * 3);
    f.q.forEach((q, b) => block.set(q, n * 3 + (i * B + b) * 4));
    if (moving) f.props.forEach((p, k) => block.set([...p.centre, ...p.size, p.yaw], n * (3 + 4 * B) + (i * P + k) * PROP));
  });
  const props = moving ? { moving: frames[0].props.map((p) => p.name) } : frames[0]?.props ? { still: frames[0].props } : null;
  return { block, entry: { frames: n, bones: B, unmeasured: frames.unmeasured ?? [], ...weight, ...(frames.strokes && { strokes: frames.strokes }), props } };
}

// a clip's frames from its block (a Float32Array over its bytes), as the retarget made them
export function decodeClip(block, { frames: n, bones: B, unmeasured, weight, weights, strokes, props }) {
  const at = (o, len) => Array.from(block.subarray(o, o + len)), frames = new Array(n), P = props?.moving?.length ?? 0;
  for (let i = 0; i < n; i++) {
    const q = new Array(B); for (let b = 0; b < B; b++) q[b] = at(n * 3 + (i * B + b) * 4, 4);
    frames[i] = { root: at(i * 3, 3), q };
    if (props?.still) frames[i].props = props.still;
    if (P) frames[i].props = props.moving.map((name, k) => { const o = n * (3 + 4 * B) + (i * P + k) * PROP; return { name, centre: at(o, 3), size: at(o + 3, 3), yaw: block[o + 6] }; });
  }
  frames.unmeasured = unmeasured; if (strokes) frames.strokes = strokes;
  if (weight) frames.weights = Float32Array.from({ length: n * B }, (_, i) => weight[i % B]);
  if (weights) { const at = block.byteOffset + n * (3 + 4 * B + PROP * P) * 4; frames.weights = Float32Array.from(new Uint8Array(block.buffer, at, n * B), (x) => x / 255); }
  return frames;
}

// a set file from its blocks: { key: { block, entry } }
export function encodeSet(set, version, clips) {
  let bytes = 0; const index = { format: FORMAT, set, version, clips: {} };
  for (const [key, { block, entry }] of Object.entries(clips)) { index.clips[key] = { ...entry, offset: bytes, bytes: block.byteLength }; bytes += block.byteLength; }
  const head = new TextEncoder().encode(JSON.stringify(index)), at = Math.ceil((8 + head.length) / 8) * 8, out = new Uint8Array(at + bytes), view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true); view.setUint32(4, head.length, true); out.set(head, 8);
  for (const [key, { block }] of Object.entries(clips)) out.set(new Uint8Array(block.buffer, block.byteOffset, block.byteLength), at + index.clips[key].offset);
  return out;
}
// a set file's index and where its blocks start, from its first bytes (at least the index's)
export function readIndex(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) throw new Error('not a compiled clip set');
  const n = view.getUint32(4, true);
  return { index: JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))), base: Math.ceil((8 + n) / 8) * 8, length: n };
}
export const headLength = (first8) => Math.ceil((8 + new DataView(first8.buffer, first8.byteOffset).getUint32(4, true)) / 8) * 8;
