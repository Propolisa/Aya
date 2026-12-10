// Speech to text while a button or key is held: start() listens, the words come in live (onPartial, the whole text so
// far) and stop() gives the final text (onFinal). It knows nothing of what the words are for. The model runs in a
// worker (stt.worker.js) on WebGPU, or WASM where WebGPU is missing; it loads on first use, is cached by the browser,
// and is shared by every dictation of the same model. The microphone opens on first use and stays open until
// dispose(), so the first words of each press are heard.
export const SAMPLE_RATE = 16000;
export const MODELS = {
  parakeet: { engine: 'parakeet', id: 'parakeet-tdt-0.6b-v3', label: 'Parakeet', describe: 'NVIDIA Parakeet TDT 0.6B v3: the most accurate, about 1.3 GB on WebGPU (650 MB without), downloaded once' },
  'moonshine-tiny': { engine: 'moonshine', id: 'onnx-community/moonshine-tiny-ONNX', label: 'Moonshine Tiny', describe: 'Moonshine Tiny: 27M parameters, about 50 MB, quick to load but often mishears' },
  'moonshine-base': { engine: 'moonshine', id: 'onnx-community/moonshine-base-ONNX', label: 'Moonshine Base', describe: 'Moonshine Base: 61M parameters, about 140 MB' },
};

// (a chunk this quiet is silence; a pause this long ends a segment, a segment this long is cut, both s)
const SILENCE = 0.012, PAUSE = 0.6, LONGEST = 12;
const loudness = (samples) => Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / (samples.length || 1));
const joined = (...parts) => parts.map((p) => p.trim()).filter(Boolean).join(' ');
function concat(chunks) {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

// state: idle (no model yet), loading, ready, listening, finishing (the last words being read), error.
// engine(size, onProgress) gives { transcribe(Float32Array at 16 kHz) => Promise<text> }; microphone(onChunk) gives a
// close(); every: ms between live partials.
export function createDictation({ onPartial = () => {}, onFinal = () => {}, onState = () => {}, size = 'parakeet', engine = speechModel, microphone = openMicrophone, every = 300 } = {}) {
  let state = 'idle', progress = 0, error = '', model = null, loading = null, mic = null, listening = false;
  let done = '', segment = [], quiet = 0, heard = false, busy = false, lastPartial = 0, finals = Promise.resolve();
  const set = (next) => { state = next; onState(state, { progress, error }); };

  function load() {
    loading ??= (set('loading'), engine(size, (p) => { progress = p; onState(state, { progress, error }); }))
      .then((m) => { model = m; progress = 1; if (state === 'loading') set(listening ? 'listening' : 'ready'); return m; })
      .catch((e) => { error = e?.message ?? String(e); loading = null; set('error'); throw e; });
    return loading;
  }
  // (after a failed load, only start() tries again)
  const read = async (audio) => (await (loading ?? Promise.reject(new Error(error)))).transcribe(audio);

  // the segment heard so far read again for the live text, when the model is free
  function partial(now) {
    if (busy || !model || !heard || now - lastPartial < every) return;
    busy = true; lastPartial = now;
    const audio = concat(segment);
    read(audio).then((text) => { if (listening) onPartial(joined(done, text)); }, () => {}).finally(() => { busy = false; });
  }
  // the segment heard so far kept as final words, a new one begun
  function endSegment() {
    const audio = concat(segment), speech = heard;
    segment = []; quiet = 0; heard = false;
    if (!speech) return finals;
    finals = finals.then(() => read(audio)).then((text) => { done = joined(done, text); if (listening) onPartial(done); }, () => {});
    return finals;
  }
  function hear(chunk, now = performance.now()) {
    if (!listening) return;
    segment.push(chunk);
    const loud = loudness(chunk) > SILENCE;
    heard ||= loud; quiet = loud ? 0 : quiet + chunk.length;
    const length = segment.reduce((n, c) => n + c.length, 0);
    if ((heard && quiet >= PAUSE * SAMPLE_RATE) || length >= LONGEST * SAMPLE_RATE) endSegment();
    else partial(now);
  }

  return {
    get state() { return state; },
    get progress() { return progress; },
    get error() { return error; },
    // where the model runs once loaded: webgpu or wasm
    get device() { return model?.device ?? ''; },
    load,
    // the model loading and the microphone open ahead of the first press
    async warm() { load().catch(() => {}); mic ??= await microphone(hear); },
    async start() {
      if (listening) return;
      done = ''; segment = []; quiet = 0; heard = false; listening = true;
      if (state !== 'loading') set('listening');
      load().catch(() => {});
      try { mic ??= await microphone(hear); } catch (e) { listening = false; error = e?.message ?? String(e); set('error'); }
    },
    async stop() {
      if (!listening) return '';
      set('finishing');
      await endSegment();
      listening = false;
      const text = done;
      set(model ? 'ready' : state === 'error' ? 'error' : 'idle');
      onFinal(text);
      return text;
    },
    // (for tests and recorded audio: chunks as the microphone gives them)
    hear,
    dispose() { listening = false; mic?.(); mic = null; },
  };
}

// The model in a worker, one per size, made on first use: on WebGPU, else (missing, or its session fails, as ONNX
// Runtime 1.31's does on some GPUs) on WASM, in a new worker since a worker's runtime keeps the backend it began with
const models = new Map();
let webgpu = !!globalThis.navigator?.gpu;
export function speechModel(size, onProgress) {
  let m = models.get(size);
  if (!m) {
    m = { progress: new Set() };
    m.ready = startModel(size, m.progress).catch((e) => { models.delete(size); throw e; });
    models.set(size, m);
  }
  m.progress.add(onProgress);
  return m.ready;
}
async function startModel(size, progress) {
  if (webgpu) {
    try { return await startWorker(size, 'webgpu', progress); } catch (e) { console.warn('speech: WebGPU failed, running on WASM:', e.message); webgpu = false; }
  }
  return startWorker(size, 'wasm', progress);
}
function startWorker(size, device, progress) {
  const worker = new Worker(new URL('./stt.worker.js', import.meta.url), { type: 'module' }), waiting = new Map();
  let made = 0;
  const model = { device, transcribe: (audio) => new Promise((ok, fail) => { const id = ++made; waiting.set(id, { ok, fail }); worker.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]); }) };
  return new Promise((ready, failed) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') progress.forEach((f) => f(data.progress));
      else if (data.type === 'ready') { model.device = data.device; ready(model); }
      else if (data.id == null) { worker.terminate(); failed(new Error(data.error)); }
      else { const w = waiting.get(data.id); waiting.delete(data.id); if (data.type === 'error') w?.fail(new Error(data.error)); else w?.ok(data.text); }
    };
    worker.postMessage({ type: 'load', engine: MODELS[size].engine, model: MODELS[size].id, device });
  });
}

// The microphone's audio at 16 kHz, in chunks of about 0.1 s; returns its close()
const COLLECT = `registerProcessor('collect', class extends AudioWorkletProcessor {
  constructor() { super(); this.kept = []; this.n = 0; }
  process([input]) { const c = input[0]; if (c) { this.kept.push(c.slice()); this.n += c.length; } if (this.n >= 1600) { const out = new Float32Array(this.n); let at = 0; for (const k of this.kept) { out.set(k, at); at += k.length; } this.port.postMessage(out, [out.buffer]); this.kept = []; this.n = 0; } return true; }
});`;
export async function openMicrophone(onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const context = new AudioContext({ sampleRate: SAMPLE_RATE }), url = URL.createObjectURL(new Blob([COLLECT], { type: 'text/javascript' }));
  await context.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const node = new AudioWorkletNode(context, 'collect');
  node.port.onmessage = ({ data }) => onChunk(data);
  const mute = context.createGain(); mute.gain.value = 0;
  // (connected through silence to the output, so the browser runs it)
  context.createMediaStreamSource(stream).connect(node).connect(mute).connect(context.destination);
  return () => { stream.getTracks().forEach((t) => t.stop()); context.close(); };
}
