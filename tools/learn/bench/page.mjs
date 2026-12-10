// The cost bench in the browser (tools/learn/bench.mjs drives it): window.bench({ models, batches }) loads each model by URL
// and answers the runtime's cost a character a frame for each, and the decompressor's on every backend
import { networkCosts, runtimeCost } from './cost.mjs';
import { loadModel } from '../../../src/motion/model.js';

window.bench = async ({ models, batches, networks = true }) => {
  const out = { runtime: {}, networks: null, simd: typeof WebAssembly === 'object', gpu: !!navigator.gpu };
  for (const m of models) {
    const model = loadModel(new Uint8Array(await (await fetch(m.url)).arrayBuffer()));
    out.runtime[m.id] = runtimeCost(model, m.pipeline);
    if (networks && !out.networks && model.networks?.decompressor) out.networks = await networkCosts(model.networks.decompressor, batches);
  }
  return out;
};
window.benchReady = true;
