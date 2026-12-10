// The speech model off the main thread: { type: 'load', engine, model, device (webgpu or wasm) }, then { type:
// 'transcribe', id, audio } as often as asked, each answered with { type: 'text', id, text }. Loading reports
// { type: 'progress', progress } (0 to 1), then { type: 'ready', device } (where it runs).
let read = null;
const files = new Map();
function progressOf(file, loaded, total) {
  if (total) files.set(file, [loaded, total]);
  const all = [...files.values()], sum = all.reduce((n, [, t]) => n + t, 0);
  return sum ? all.reduce((n, [l]) => n + l, 0) / sum : 0;
}
const report = (file, loaded, total) => postMessage({ type: 'progress', progress: progressOf(file, loaded, total) });

// Parakeet (NVIDIA, CC-BY-4.0) through parakeet.js: its encoder on WebGPU in fp16 where the GPU has fp16 shaders,
// else int8 on WASM; its decoder int8 on WASM either way
async function parakeet(model, device) {
  const { fromHub } = await import('parakeet.js');
  const f16 = device === 'webgpu' && !!(await navigator.gpu?.requestAdapter())?.features.has('shader-f16');
  const backend = f16 ? 'webgpu' : 'wasm';
  const asr = await fromHub(model, { backend, encoderQuant: f16 ? 'fp16' : 'int8', decoderQuant: 'int8', progress: ({ file, loaded, total }) => report(file, loaded, total) });
  return { device: backend, read: async (audio) => (await asr.transcribe(audio, 16000)).utterance_text ?? '' };
}
// Moonshine (Useful Sensors, MIT) through Transformers.js: its encoder at full precision on WebGPU, as its own demos
// run it, the decoder quantized
const MOONSHINE_DTYPES = { webgpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, wasm: 'q8' };
async function moonshine(model, device) {
  const { pipeline } = await import('@huggingface/transformers');
  const asr = await pipeline('automatic-speech-recognition', model, { device, dtype: MOONSHINE_DTYPES[device], progress_callback: (p) => p.status === 'progress' && report(p.file, p.loaded, p.total) });
  return { device, read: async (audio) => (await asr(audio)).text ?? '' };
}
const ENGINES = { parakeet, moonshine };

async function load(engine, model, device) {
  const loaded = await ENGINES[engine](model, device);
  read = loaded.read;
  // (the first run compiles the model, so the first words are not slow)
  await read(new Float32Array(16000));
  postMessage({ type: 'ready', device: loaded.device });
}

onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') await load(data.engine, data.model, data.device);
    else if (data.type === 'transcribe') postMessage({ type: 'text', id: data.id, text: (await read(data.audio)).trim() });
  } catch (e) {
    postMessage({ type: 'error', id: data.id, error: e?.message ?? String(e) });
  }
};
