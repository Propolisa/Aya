// The perceptron (mlp.js) as WebGPU compute: one dispatch a layer, an invocation an output of a character, a batch of
// characters at once. Its answer comes back a frame later (mapped asynchronously), so it pays only for large crowds.
import { dequantized } from './mlp.js';

const SHADER = /* wgsl */ `
struct Shape { inputs: u32, outputs: u32, batch: u32, elu: u32 };
@group(0) @binding(0) var<uniform> shape: Shape;
@group(0) @binding(1) var<storage, read> w: array<f32>;
@group(0) @binding(2) var<storage, read> b: array<f32>;
@group(0) @binding(3) var<storage, read> x: array<f32>;
@group(0) @binding(4) var<storage, read_write> y: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let o = id.x; let n = id.y;
  if (o >= shape.outputs || n >= shape.batch) { return; }
  var acc = b[o];
  let row = o * shape.inputs; let at = n * shape.inputs;
  for (var i = 0u; i < shape.inputs; i++) { acc += w[row + i] * x[at + i]; }
  if (shape.elu == 1u && acc < 0.0) { acc = exp(acc) - 1.0; }
  y[n * shape.outputs + o] = acc;
}`;

export const gpuSupported = () => typeof navigator === 'object' && !!navigator.gpu;

// the layers on a WebGPU device for batches of up to `most`: run(input, output, batch) resolves once the output is back
export async function gpuMlp(layers, most = 1) {
  const adapter = await navigator.gpu.requestAdapter(), device = await adapter.requestDevice();
  const { STORAGE, UNIFORM, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
  const buffer = (data, usage) => { const b = device.createBuffer({ size: Math.max(16, data.byteLength), usage: usage | COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
  const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'main' } });
  const widest = Math.max(layers[0].inputs, ...layers.map((l) => l.outputs)), xs = [0, 1].map(() => device.createBuffer({ size: 4 * widest * most, usage: STORAGE | COPY_DST | COPY_SRC }));
  const outputs = layers.at(-1).outputs, readback = device.createBuffer({ size: 4 * outputs * most, usage: MAP_READ | COPY_DST });
  const placed = layers.map((l, k) => {
    const shape = buffer(new Uint32Array([l.inputs, l.outputs, most, l.activation === 'elu' ? 1 : 0]), UNIFORM);
    const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [shape, buffer(dequantized(l).weights, STORAGE), buffer(l.bias, STORAGE), xs[k % 2], xs[(k + 1) % 2]].map((b, i) => ({ binding: i, resource: { buffer: b } })) });
    return { ...l, shape, group };
  });
  async function run(input, output, batch = 1) {
    device.queue.writeBuffer(xs[0], 0, input, 0, batch * layers[0].inputs);
    const encoder = device.createCommandEncoder();
    for (const l of placed) {
      device.queue.writeBuffer(l.shape, 8, new Uint32Array([batch]));
      const pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, l.group); pass.dispatchWorkgroups(Math.ceil(l.outputs / 64), batch); pass.end();
    }
    encoder.copyBufferToBuffer(xs[layers.length % 2], 0, readback, 0, 4 * outputs * batch);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ, 0, 4 * outputs * batch);
    output.set(new Float32Array(readback.getMappedRange(0, 4 * outputs * batch)));
    readback.unmap();
    return output;
  }
  return { inputs: layers[0].inputs, outputs, run, destroy: () => device.destroy() };
}
