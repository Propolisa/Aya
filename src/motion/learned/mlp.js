// A small multilayer perceptron, as Learned Motion Matching's networks are (Holden et al. 2020): each layer y = act(W x + b),
// ELU between layers, linear out. Plain JavaScript, allocation-free once made, a batch of inputs at once (one row a
// character). Weights are f32, or int8 with a scale per output row (symmetric, per-channel quantization).

const ACTIVATIONS = { linear: 0, elu: 1 };

// a layer as stored: weights row-major (outputs x inputs), Float32Array or Int8Array with `scales` per row, and its bias
/** @typedef {{ inputs: number, outputs: number, activation: 'linear'|'elu', weights: Float32Array|Int8Array, scales?: Float32Array, bias: Float32Array }} Layer */

/** @param {Layer[]} layers @param {number} most the largest batch it runs */
export function mlp(layers, most = 1) {
  const widest = Math.max(...layers.map((l) => l.outputs)), ping = new Float32Array(widest * most), pong = new Float32Array(widest * most);
  const inputs = layers[0].inputs, outputs = layers.at(-1).outputs;
  // input rows (batch x inputs) into output rows (batch x outputs)
  function run(input, output, batch = 1) {
    let x = input;
    layers.forEach((l, k) => {
      const y = k === layers.length - 1 ? output : k % 2 ? pong : ping;
      dense(l, x, y, batch);
      x = y;
    });
    return output;
  }
  return { inputs, outputs, run, parameters: layers.reduce((a, l) => a + l.weights.length + l.bias.length, 0) };
}

function dense({ inputs, outputs, activation, weights: w, scales, bias }, x, y, batch) {
  const elu = ACTIVATIONS[activation] === ACTIVATIONS.elu;
  for (let o = 0; o < outputs; o++) {
    const row = o * inputs, scale = scales ? scales[o] : 1;
    for (let n = 0; n < batch; n++) {
      const at = n * inputs; let a0 = 0, a1 = 0, a2 = 0, a3 = 0, i = 0;
      for (; i + 3 < inputs; i += 4) { a0 += w[row + i] * x[at + i]; a1 += w[row + i + 1] * x[at + i + 1]; a2 += w[row + i + 2] * x[at + i + 2]; a3 += w[row + i + 3] * x[at + i + 3]; }
      for (; i < inputs; i++) a0 += w[row + i] * x[at + i];
      const v = bias[o] + scale * (a0 + a1 + a2 + a3);
      y[n * outputs + o] = elu && v < 0 ? Math.exp(v) - 1 : v;
    }
  }
}

// a layer's weights as int8, each row on its own scale (its largest magnitude over 127)
export function quantized(layer) {
  if (layer.scales) return layer;
  const { inputs, outputs, weights } = layer, scales = new Float32Array(outputs), q = new Int8Array(weights.length);
  for (let o = 0; o < outputs; o++) {
    let most = 0; for (let i = 0; i < inputs; i++) most = Math.max(most, Math.abs(weights[o * inputs + i]));
    scales[o] = most / 127 || 1;
    for (let i = 0; i < inputs; i++) q[o * inputs + i] = Math.round(weights[o * inputs + i] / scales[o]);
  }
  return { ...layer, weights: q, scales };
}

// a layer's weights as f32, int8 rows times their scales
export const dequantized = (layer) => (layer.scales ? { ...layer, weights: Float32Array.from(layer.weights, (v, i) => v * layer.scales[Math.floor(i / layer.inputs)]), scales: undefined } : layer);
