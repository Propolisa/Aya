// What the learned stage costs, measured the same way in Node and in the browser: the decompressor alone on each backend
// at several batch sizes (one row a character), and the whole runtime a character a frame on a tape, flat ground.
import { mlp, dequantized } from '../../../src/motion/learned/mlp.js';
import { simdMlp, simdSupported } from '../../../src/motion/learned/simd.js';
import { gpuMlp, gpuSupported } from '../../../src/motion/learned/webgpu.js';
import { createCharacter } from '../../../src/motion/runtime.js';
import { TAPES } from '../../../src/motion/tapes.js';

const now = () => performance.now();
// (each measure runs for at least BUDGET ms, after WARM runs)
const BUDGET = 250, WARM = 20;

// microseconds a character for `run(batch)`, synchronous or not
async function timed(run, batch) {
  for (let k = 0; k < WARM; k++) await run(batch);
  let runs = 0; const start = now();
  while (now() - start < BUDGET) { await run(batch); runs++; }
  return 1000 * (now() - start) / runs / batch;
}

// WebGPU where the browser has it and gives a device
const gpuOf = async (layers, most) => { try { return gpuSupported() ? { webgpu: await gpuMlp(layers, most) } : {}; } catch { return {}; } };

// each backend's microseconds a character at each batch size: { backend: { batch: us } }
export async function networkCosts(layers, batches = [1, 16, 64, 256, 1024]) {
  const most = Math.max(...batches), input = Float32Array.from({ length: layers[0].inputs * most }, (_, i) => Math.sin(i)), output = new Float32Array(layers.at(-1).outputs * most);
  const f32 = layers.map(dequantized);
  const backends = { 'js f32': mlp(f32, most), 'js int8': mlp(layers, most), ...(simdSupported() && { 'wasm simd': simdMlp(layers, most) }), ...(await gpuOf(layers, most)) };
  const out = {};
  for (const [name, net] of Object.entries(backends)) {
    out[name] = {};
    for (const batch of batches) out[name][batch] = +(await timed((n) => net.run(input, output, n), batch)).toFixed(2);
    net.destroy?.();
  }
  return out;
}

// microseconds a character a frame of the whole runtime, `characters` playing a named tape at 60 frames a second
export function runtimeCost(model, pipeline, { tape = 'start-run-stop', characters = 4 } = {}) {
  const t = TAPES[tape], dt = 1 / 60, frames = Math.round(t.duration / dt), crowd = Array.from({ length: characters }, () => createCharacter(model, { pipeline }));
  const start = now();
  for (let i = 0; i < frames; i++) for (const c of crowd) c.update(dt, { intent: t.intent(i * dt), world: t.world });
  return +(1000 * (now() - start) / frames / characters).toFixed(1);
}
