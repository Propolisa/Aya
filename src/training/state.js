// Training's shared state and the channels measured against the corpus mean: no page, so training runs it in Node too.
import { K } from '../corpus/analysis.js';
import { channelsOf, channelTermWeight } from '../corpus/channels.js';

export const state = { clips: [], results: [], cycles: [], skeleton: null, weight: null, speedlike: null, actions: [], tauTrain: 0.95 };

// (cyrb53, a fast 53-bit string hash: crypto.subtle exists only on secure origins, not on the LAN address)
export const hash = async (text) => { let h1 = 0xdeadbeef, h2 = 0x41c6ce57; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16); };
// the bone rotations' corpus mean and the channels measured against it: their weights, names, which are speeds
export function setChannels(skeleton, meanQ) {
  const { lever, weight, speedlike, names, always } = channelsOf(skeleton);
  Object.assign(state, { skeleton: { ...skeleton, meanQ, lever }, weight, speedlike, channels: names, always });
}

export const termWeight = (k, c, period) => channelTermWeight(state, k, c, period);

export function boneRelevance(c) { // each bone's share of the motion energy (the root's speeds, turn and height count to the hips)
  const C = state.weight.length, bone = new Float64Array(state.skeleton.names.length);
  for (let k = 0; k < K; k++) for (let ch = 0; ch < C; ch++) bone[ch < 4 ? 0 : Math.floor((ch - 4) / 3)] += (Math.hypot(c.re[k][ch], c.im[k][ch]) * termWeight(k, ch, c.period)) ** 2;
  const top = Math.max(...bone) || 1; return bone.map((b) => b / top);
}
