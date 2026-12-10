// A run acted out off the page's thread (replay.js), its events posted as they are made, a few at a time.
import { reenact } from './replay.js';
import { modelCorpus, syntheticCorpus } from './corpora.js';

const EVERY = 50;
onmessage = async ({ data: { model, synthetic } }) => {
  let batch = [], last = performance.now();
  const flush = () => { if (batch.length) postMessage({ events: batch }); batch = []; last = performance.now(); };
  try {
    const corpus = model ? modelCorpus(new Uint8Array(await (await fetch(`/api/model/${model}`)).arrayBuffer()), model) : syntheticCorpus(synthetic);
    if (model) corpus.taxonomy = await fetch('/api/taxonomy').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    reenact(corpus, (e) => { batch.push(e); if (performance.now() - last > EVERY) flush(); });
    flush(); postMessage({ end: true });
  } catch (e) { postMessage({ error: e.message }); }
};
