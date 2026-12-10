// Dev-server tool only: semantic search over the library's clips and moves by a description. The motion embeddings are
// made offline (server/semantic/motionpatches.py embed); a query is embedded in the page on WebGPU where it can,
// else by the dev server. The model (Motion Patches, CC BY-NC 4.0) is for labelling and search here, never exported.
import { tokenizer } from './tokenizer.js';

const API = '/api/semantic', ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.webgpu.bundle.min.mjs';
export const available = import.meta.env.DEV;

const once = (make) => { let p = null; return () => (p ??= make().catch((e) => { p = null; throw e; })); };
const fetched = async (file, as) => { const res = await fetch(`${API}/${file}`); if (!res.ok) throw new Error(await res.text()); return res[as](); };

// the embedded spans: { rows: [{ key, from, to, move?, action? }], dims, step, vectors (int8, times step) }
export const index = once(async () => {
  const [meta, bytes] = await Promise.all([fetched('index.json', 'json'), fetched('index.i8', 'arrayBuffer')]);
  return { ...meta, vectors: new Int8Array(bytes) };
});

const inPage = once(async () => {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('no WebGPU');
  // (a device it cannot make fails here, before the model is fetched)
  (await adapter.requestDevice()).destroy();
  const ort = await import(/* @vite-ignore */ ORT), [vocab, model] = await Promise.all([fetched('vocab.txt', 'text'), fetched('text16.onnx', 'arrayBuffer')]);
  const session = await ort.InferenceSession.create(model, { executionProviders: ['webgpu'] }), tokens = tokenizer(vocab);
  return async (q) => {
    const { ids, mask } = tokens(q), tensor = (a) => new ort.Tensor('int64', BigInt64Array.from(a, BigInt), [1, a.length]);
    return Array.from((await session.run({ input_ids: tensor(ids), attention_mask: tensor(mask) })).vector.data);
  };
});
const onServer = async (q) => { const res = await fetch(`${API}/text`, { method: 'POST', body: JSON.stringify(q) }); if (!res.ok) throw new Error(await res.text()); return res.json(); };
export const where = { encoder: '', type: null };
let noGpu = false;
// a query's text embedding (unit length); once the page cannot, always the dev server's
export async function embed(q) {
  if (!noGpu) try { const v = await (await inPage())(q); where.encoder = 'WebGPU'; return v; } catch { noGpu = true; }
  where.encoder = 'dev server'; return onServer(q);
}

const SUBJECT = /^(a |the )?(person|man|woman|someone|somebody|character|he|she)\s+/i;
const thirdPerson = (w) => (/(s|ed|ing)$/.test(w) ? w : /(sh|ch|x|o)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`);
// a query in a few wordings as the model's training captions put it (TMR++'s paraphrases, at query time)
export function paraphrases(q) {
  const action = q.trim().replace(SUBJECT, '').replace(/^\w+/, thirdPerson);
  return [...new Set([q.trim(), `a person ${action}`, `someone ${action}`, `a man ${action}`])];
}
const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
// a query's embedding: its paraphrases' averaged, one at a time (the page's encoder runs one query at once)
async function meaning(q) {
  const vs = []; for (const p of paraphrases(q)) vs.push(await embed(p));
  return unit(vs[0].map((_, d) => vs.reduce((s, v) => s + v[d], 0)));
}

// the vocabulary types (vocabulary.yaml) and each clip's tags and action taxonomy labels, from motionpatches.py tags
export const tagged = once(() => fetched('tags.json', 'json'));
export const tagsOf = (key) => tagged().then((t) => t.clips[key] ?? [], () => []);
// the taxonomy type a query names: its nearest vocabulary type's, when near enough
const NAMED = 0.6, BOOST = 0.1;
async function namedType(v) {
  const { types } = await tagged().catch(() => ({ types: [] }));
  const near = types.map((t) => ({ t, s: t.vector.reduce((s, x, d) => s + x * v[d], 0) })).sort((a, b) => b.s - a.s)[0];
  return near?.s >= NAMED ? near.t.taxonomy : null;
}
const labelled = (labels, type, { from, to }) => (labels ?? []).some(([t, a, b]) => t === type && (a === null || (a < to && b > from)));

// every span's score for a query: its cosine similarity, raised by BOOST where the clip's taxonomy labels (its
// metadata, or detectors over the span) are the type the query names
export async function scores(q) {
  const [{ rows, dims, step, vectors }, v] = await Promise.all([index(), meaning(q)]), out = new Float32Array(rows.length);
  for (let r = 0; r < rows.length; r++) { let s = 0; for (let d = 0; d < dims; d++) s += vectors[r * dims + d] * v[d]; out[r] = s * step; }
  const type = where.type = await namedType(v);
  if (type) { const { labels } = await tagged(); rows.forEach((r, i) => { if (labelled(labels[r.key], type, r)) out[i] += BOOST; }); }
  return { rows, out };
}
// the clips best matching a query, each at its best span: [{ key, from, to, score }]
export async function rankClips(q, limit = 60) {
  const { rows, out } = await scores(q), best = new Map();
  rows.forEach((r, i) => { if (!r.move && !(best.get(r.key)?.score >= out[i])) best.set(r.key, { key: r.key, from: r.from, to: r.to, score: out[i] }); });
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
// moves (action-picker's { id, key, clip, span }) by a query: each its own span's score, else its clip's best window over it
export async function rankMoves(q, moves, clipKey) {
  const { rows, out } = await scores(q), byMove = new Map(), byKey = new Map();
  rows.forEach((r, i) => { if (r.move) byMove.set(r.move, out[i]); else (byKey.get(r.key) ?? byKey.set(r.key, []).get(r.key)).push(i); });
  const over = (m) => Math.max(-1, ...(byKey.get(clipKey(m)) ?? []).filter((i) => rows[i].from < m.span[1] && rows[i].to > m.span[0]).map((i) => out[i]));
  return moves.map((m) => ({ move: m, score: byMove.get(m.id) ?? over(m) })).sort((a, b) => b.score - a.score);
}
