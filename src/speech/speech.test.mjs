// node src/speech/speech.test.mjs
import assert from 'node:assert/strict';
import { createDictation, SAMPLE_RATE } from './stt.js';

const flush = () => new Promise((done) => setTimeout(done, 5));
const chunk = (loud, s = 0.1) => new Float32Array(s * SAMPLE_RATE).fill(loud ? 0.2 : 0);
// a fake model: one word per tenth of a second of sound in what it is given, w1 w2 ...
const fakeEngine = (log = []) => async (size, onProgress) => {
  onProgress(0.5); log.push(`load ${size}`);
  return { transcribe: async (audio) => { let n = 0; for (let i = 0; i < audio.length; i += SAMPLE_RATE / 10) n += audio[i] !== 0; return Array.from({ length: n }, (_, k) => `w${k + 1}`).join(' '); } };
};
const fakeMic = () => async () => () => {};

function dictation(extra = {}) {
  const seen = { states: [], partials: [], finals: [] }, log = [];
  const d = createDictation({ engine: fakeEngine(log), microphone: fakeMic(), every: 0, size: 'base',
    onState: (s) => seen.states.push(s), onPartial: (t) => seen.partials.push(t), onFinal: (t) => seen.finals.push(t), ...extra });
  return { d, seen, log };
}

{
  const { d, seen, log } = dictation();
  assert.equal(d.state, 'idle');
  await d.start(); await flush();
  assert.deepEqual(log, ['load base'], 'the model loads on first use');
  assert.equal(d.state, 'listening');
  for (let i = 0; i < 5; i++) { d.hear(chunk(true), i * 100); await flush(); }
  assert.ok(seen.partials.length > 0 && seen.partials.at(-1).startsWith('w1'), 'live text while held');
  for (let i = 0; i < 7; i++) d.hear(chunk(false), 600 + i * 100);
  await flush();
  assert.equal(seen.partials.at(-1), 'w1 w2 w3 w4 w5', 'a pause keeps the words so far');
  for (let i = 0; i < 3; i++) d.hear(chunk(true), 2000 + i * 100);
  const text = await d.stop();
  assert.equal(text, 'w1 w2 w3 w4 w5 w1 w2 w3', 'stop gives every segment, in order');
  assert.deepEqual(seen.finals, [text]);
  assert.equal(d.state, 'ready');
  const partials = seen.partials.length;
  d.hear(chunk(true)); await flush();
  assert.equal(seen.partials.length, partials, 'nothing is heard once stopped');

  await d.start();
  assert.equal(await d.stop(), '', 'a press with no sound gives no words');
  assert.deepEqual(log, ['load base'], 'the model loads once');
}

{
  const { d } = dictation({ engine: async () => { throw new Error('no model'); } });
  await d.start(); await flush();
  assert.equal(d.state, 'error');
  assert.equal(d.error, 'no model');
}

{
  const { d } = dictation({ microphone: async () => { throw new Error('denied'); } });
  await d.start();
  assert.equal(d.state, 'error');
  assert.equal(d.error, 'denied');
  assert.equal(await d.stop(), '', 'stop after a refused microphone is harmless');
}

{
  // partials replace the words of the utterance under way; only a pause (or the release) keeps them and the next appends
  const loud = (v) => new Float32Array(SAMPLE_RATE / 10).fill(v);
  const word = (audio) => { const n = new Set(); let count = 0; for (let i = 0; i < audio.length; i += SAMPLE_RATE / 10) if (audio[i]) { n.add(audio[i] > 0.25 ? 'B' : 'A'); count++; } return n.size ? `${[...n].join('')}${count}` : ''; };
  const seen = [];
  const d = createDictation({ every: 0, microphone: fakeMic(), onPartial: (t) => seen.push(t), engine: async () => ({ transcribe: async (audio) => word(audio) }) });
  await d.start(); await flush();
  d.hear(loud(0.2), 0); await flush();
  d.hear(loud(0.2), 100); await flush();
  assert.deepEqual(seen, ['A1', 'A2'], 'each partial replaces the last');
  for (let i = 0; i < 7; i++) { d.hear(chunk(false), 200 + i * 100); await flush(); }
  assert.equal(seen.at(-1), 'A2', 'the pause keeps the utterance once');
  d.hear(loud(0.3), 1000); await flush();
  assert.equal(seen.at(-1), 'A2 B1', 'a second utterance appends after a space');
  assert.ok(seen.every((t) => !/A1 A2|A2 A2/.test(t)), 'no partial is appended to another');
  assert.equal(await d.stop(), 'A2 B1');
}

console.log('speech: ok');
