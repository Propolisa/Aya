// Learned networks in files: a trained file (tools/learn/train.py writes it) and the model file's optional `networks`
// section, both the model file's container layout. A network is its layers (mlp.js Layer), stored f32 or int8 with a
// scale per row; it runs on WebAssembly SIMD where the platform has it, else in plain JavaScript.
import { readContainer, writeContainer } from '../model.js';
import { mlp, quantized, dequantized } from './mlp.js';
import { simdMlp, simdSupported } from './simd.js';

export const NETWORK_MAGIC = 0x4e415941;

// a network's layers from its header entry and the file's buffers
export const layersOf = (spec, arrays) => spec.layers.map((l) => ({ ...l, weights: arrays[l.weights], bias: arrays[l.bias], scales: l.scales ? arrays[l.scales] : undefined }));

// a trained file: its header (the training's settings, the record layout and the networks) and each network's layers
export function readTrained(bytes) {
  const { header, arrays } = readContainer(bytes, (json) => json, NETWORK_MAGIC);
  return { header, networks: Object.fromEntries(Object.entries(header.networks).map(([name, spec]) => [name, layersOf(spec, arrays)])) };
}

// a network for the model file's `networks` section: its header entry and buffers, int8 ('i8') or as trained ('f32')
export function section(name, layers, precision) {
  const arrays = {}, entries = layers.map((layer, k) => {
    const l = precision === 'i8' ? quantized(layer) : dequantized(layer), key = (part) => `${name}.${k}.${part}`;
    arrays[key('w')] = l.weights; arrays[key('b')] = l.bias; if (l.scales) arrays[key('s')] = l.scales;
    return { inputs: l.inputs, outputs: l.outputs, activation: l.activation, weights: key('w'), bias: key('b'), ...(l.scales && { scales: key('s') }) };
  });
  return { header: { layers: entries }, arrays };
}

// a network run on `backend` ('auto': SIMD where the platform validates it) for batches of up to `most`
export const runner = (layers, backend = 'auto', most = 1) => (backend !== 'js' && simdSupported() ? simdMlp(layers, most) : mlp(layers, most));

// one input at a time into its own output, decoded again only when the input changes
export function decoder(layers, backend) {
  const net = runner(layers, backend), input = new Float32Array(net.inputs), output = new Float32Array(net.outputs);
  let fresh = false;
  return (z) => {
    for (let i = 0; i < input.length; i++) if (input[i] !== Math.fround(z[i])) { input[i] = z[i]; fresh = false; }
    if (!fresh) { net.run(input, output, 1); fresh = true; }
    return output;
  };
}

// a trained file's bytes from its header and networks (train.py writes the same), each layer f32
export function writeTrained(header, networks) {
  const arrays = {}, specs = Object.fromEntries(Object.entries(networks).map(([name, layers]) => {
    const { header: spec, arrays: own } = section(name, layers, 'f32'); Object.assign(arrays, own); return [name, spec];
  }));
  return writeContainer({ ...header, networks: specs }, arrays, NETWORK_MAGIC);
}
