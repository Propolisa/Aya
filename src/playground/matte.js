// Background removal for a background image, movie or GIF: MODNet's matte of each frame, kept in this
// tab at the model's low resolution by file, size and frame, so a frame is matted once. A bake encodes every frame's
// matte with WebCodecs as one grey channel at that resolution (AV1, else VP9: a matte is smooth, so a video codec keeps
// it in a few KB a second) and keeps it on this device, read back into the cache when the view opens again.
import { reactive } from 'vue';
import { keepMedia, mediaUrl } from '@/store/media.js';

// (matte frames a second of a movie; the codecs tried, the most efficient first; a keyframe every so many frames)
export const MATTE_RATE = 30;
const CODECS = ['av01.0.04M.08', 'vp09.00.10.08'], KEY_EVERY = 60, MAGIC = 'AYAMATTE1';

// ---- the model, one frame at a time: MODNet (Xenova/modnet) as Xenova's WebGPU video background removal runs it, on
// the page, fp32 on WebGPU (WASM where it has no WebGPU device: ONNX Runtime 1.17 cannot fall back once WebGPU failed), each frame resized to a shortest edge, its matte at the model's
// own low resolution. The space's own versions are pinned: Transformers.js 3.0.0-alpha.0 (transformers-modnet) on
// onnxruntime-web 1.17.1, its WASM from that release on one thread.
const MODEL = 'Xenova/modnet', ORT = '1.17.1';
let loaded = null;
const webgpu = async () => { try { (await (await navigator.gpu?.requestAdapter())?.requestDevice())?.destroy(); return true; } catch { return false; } };
async function load() {
  const { AutoModel, AutoProcessor, RawImage, env } = await import('transformers-modnet');
  Object.assign(env.backends.onnx.wasm, { wasmPaths: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT}/dist/`, numThreads: 1 });
  const device = (await webgpu()) ? 'webgpu' : 'wasm';
  const [model, processor] = await Promise.all([AutoModel.from_pretrained(MODEL, { device, dtype: 'fp32' }), AutoProcessor.from_pretrained(MODEL)]);
  return { model, processor, RawImage };
}
async function matteOnce(bitmap, size) {
  const { model, processor, RawImage } = await (loaded ??= load());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  (processor.image_processor ?? processor.feature_extractor).size = { shortest_edge: size };
  const { pixel_values } = await processor(new RawImage(data, width, height, 4));
  const { output } = await model({ input: pixel_values });
  const mask = output[0].mul(255).to('uint8');
  return { data: mask.data, width: mask.dims.at(-1), height: mask.dims.at(-2) };
}
async function matteOfFrame(bitmap, size) {
  try { return await matteOnce(bitmap, size); } finally { bitmap.close(); }
}

// ---- the tab's mattes: { masks: Map(frame → { data, width, height }), busy } by file and size
const cache = new Map();
export const mattesOf = (media, size) => cache.get(`${media}|${size}`) ?? cache.set(`${media}|${size}`, { masks: new Map(), busy: false }).get(`${media}|${size}`);
// A frame's matte, asked of the model when none is kept and it is free; null until it is (and after the model failed,
// which it says once)
export function matteAt(media, size, frame, source) {
  const m = mattesOf(media, size);
  if (m.masks.has(frame)) return m.masks.get(frame);
  if (!m.busy && !m.failed) {
    m.busy = true;
    Promise.resolve(source()).then((bitmap) => bitmap && matteOfFrame(bitmap, size).then((mask) => m.masks.set(frame, mask)))
      .catch((e) => { m.failed = e?.message ?? String(e); console.warn(`no matte: ${m.failed}`); }).finally(() => { m.busy = false; });
  }
  return null;
}

// ---- bakes: progress by file, 0 to 1 while one runs
export const baking = reactive({});

// (a matte as an I420 frame: its grey in Y, U and V even; both sides made even)
function frameOf({ data, width, height }, k) {
  const w = width + (width % 2), h = height + (height % 2), y = new Uint8Array(w * h + 2 * (w / 2) * (h / 2)).fill(128);
  for (let r = 0; r < h; r++) y.set(data.subarray(Math.min(r, height - 1) * width, Math.min(r, height - 1) * width + width), r * w);
  return new VideoFrame(y, { format: 'I420', codedWidth: w, codedHeight: h, timestamp: Math.round((k * 1e6) / MATTE_RATE), duration: Math.round(1e6 / MATTE_RATE) });
}
async function codecFor(width, height) {
  for (const codec of CODECS) {
    const config = { codec, width, height, framerate: MATTE_RATE, bitrate: width * height * 2, latencyMode: 'quality' };
    if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
  }
  throw new Error('this browser encodes neither AV1 nor VP9');
}

// Every frame matted and encoded: frames yields [frame, bitmap]; count is how many. The kept file's name
export async function bakeMatte(media, size, frames, count) {
  const m = mattesOf(media, size), chunks = [];
  let encoder = null, config = null, failed = null;
  baking[media] = 0;
  try {
    for await (const [k, bitmap] of frames) {
      const mask = m.masks.get(k) ?? (await matteOfFrame(bitmap, size));
      m.masks.set(k, mask);
      if (!encoder) {
        config = await codecFor(mask.width + (mask.width % 2), mask.height + (mask.height % 2));
        encoder = new VideoEncoder({ output: (chunk) => { const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); chunks.push({ k: Math.round((chunk.timestamp * MATTE_RATE) / 1e6), key: chunk.type === 'key', bytes }); }, error: (e) => { failed = e; } });
        encoder.configure(config);
      }
      const frame = frameOf(mask, k); encoder.encode(frame, { keyFrame: chunks.length === 0 || k % KEY_EVERY === 0 }); frame.close();
      baking[media] = (k + 1) / count;
    }
    await encoder.flush(); encoder.close();
    if (failed) throw failed;
    const first = [...m.masks.values()][0];
    const header = new TextEncoder().encode(JSON.stringify({ codec: config.codec, size, width: first.width, height: first.height, chunks: chunks.map(({ k, key, bytes }) => [k, key, bytes.length]) }));
    const file = new File([new TextEncoder().encode(MAGIC), new Uint32Array([header.length]), header, ...chunks.map((c) => c.bytes)], `${media}.matte`);
    return await keepMedia(file);
  } finally { delete baking[media]; }
}

// A baked matte read back into the tab's cache, once
const read = new Set();
export async function readMatte(name, media) {
  if (read.has(name)) return; read.add(name);
  const url = await mediaUrl(name); if (!url) return;
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer()), at = MAGIC.length, length = new DataView(bytes.buffer).getUint32(at, true);
  const { codec, size, width, height, chunks } = JSON.parse(new TextDecoder().decode(bytes.subarray(at + 4, at + 4 + length)));
  const m = mattesOf(media, size);
  const decoder = new VideoDecoder({
    output: (frame) => {
      // (the grey is the first plane, whichever YUV layout the decoder gives)
      const k = Math.round((frame.timestamp * MATTE_RATE) / 1e6), plane = new Uint8Array(frame.allocationSize());
      frame.copyTo(plane).then(([{ offset, stride }]) => {
        const data = new Uint8Array(width * height);
        for (let r = 0; r < height; r++) data.set(plane.subarray(offset + r * stride, offset + r * stride + width), r * width);
        m.masks.set(k, { data, width, height }); frame.close();
      });
    },
    error: (e) => console.warn(`matte not read: ${e.message}`),
  });
  decoder.configure({ codec, codedWidth: width + (width % 2), codedHeight: height + (height % 2) });
  let offset = at + 4 + length;
  for (const [k, key, n] of chunks) { decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: Math.round((k * 1e6) / MATTE_RATE), data: bytes.subarray(offset, offset + n) })); offset += n; }
  await decoder.flush(); decoder.close();
}
