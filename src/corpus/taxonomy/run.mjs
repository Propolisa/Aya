// Labels the training corpus by the taxonomy (stage.js) from the cached compiled frames, adds the analysis's moves as
// labels from a built model, and writes data/exports/taxonomy.json with its coverage; prints the coverage table.
// Usage: node src/corpus/taxonomy/run.mjs [model id, default] (TAXONOMY_SAMPLE=n: every so many clips, n in all) (no training runs; clips without compiled frames get metadata only)
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, CACHE, EXPORTS } from '../../training/host.node.mjs';
import { labelCorpus, writeReport } from './stage.js';
import { compiledSet, compileKeys } from './compiled.node.mjs';
import { metadataLabels } from './metadata.js';
import { TAXONOMY, typeOf } from './taxonomy.js';

const model = process.argv[2] ?? 'default', started = Date.now(), say = (s) => console.log(`[${((Date.now() - started) / 1000).toFixed(0)} s] ${s}`);

const { corpus, SETS } = await import('../corpus.js');
const { readBvh, skeletonOf } = await import('../analysis.js');

const SAMPLE = +(process.env.TAXONOMY_SAMPLE ?? 0), clips = (await corpus(SETS)).filter((_, i, all) => !SAMPLE || i % Math.ceil(all.length / SAMPLE) === 0);
say(`${clips.length} clips in the corpus`);
const head = readFileSync(join(DATA, '100style/Neutral_FW.bvh'), 'utf8').split('MOTION')[0];
const skeleton = skeletonOf(readBvh(`${head}MOTION\nFrames: 0\nFrame Time: 0.0333333\n`).joints);
const keys = compileKeys(clips, { data: DATA, cache: join(CACHE, 'trainfast') }), sets = new Map();
const setOf = (name) => sets.get(name) ?? sets.set(name, compiledSet(join(CACHE, 'trainfast/frames', `${name}.bin`))).get(name);
const { clips: labelled, made, reused, missing } = await labelCorpus({
  clips, skeleton, keyOf: (c) => keys[c.name], framesOf: (c) => setOf(c.set ?? '100style')?.framesOf(keys[c.name]),
  emit: ({ index, of, made: m }) => say(`labelled ${index} of ${of} (${m} detected anew)`),
});
sets.forEach((s) => s?.close());
say(`detectors: ${made} clips run, ${reused} from the cache, ${missing} without compiled frames (metadata only)`);

// (the analysis's moves, as the model keeps them: a span of a clip with its kind)
const MOVE_TYPE = { start: 'start-stop', stop: 'start-stop', turn: 'turn', mantle: 'mantle', step: 'step-up', jump: 'jump', down: 'step-down', reach: 'reach', pick: 'pick', put: 'put', sit: 'sit', stand: 'stand-up' };
const modelFile = join(EXPORTS, `model-${model}.bin`);
if (existsSync(modelFile)) {
  const { readModel, loadModel, SOURCE_FIELDS } = await import('../../motion/model.js');
  const bytes = new Uint8Array(readFileSync(modelFile)), { header, arrays } = readModel(bytes), from = arrays[header.sources.buffer], byName = new Map(labelled.map((c) => [c.name, c]));
  let added = 0;
  for (const m of loadModel(bytes).moves) {
    const clip = byName.get(header.sources.clips[from[SOURCE_FIELDS * m.atom]]); if (!clip) continue;
    const type = m.kind === 'down' && m.rise < -0.6 ? 'drop' : MOVE_TYPE[m.kind];
    clip.labels.push({ type, from: +from[SOURCE_FIELDS * m.atom + 1].toFixed(2), to: +from[SOURCE_FIELDS * m.atom + 2].toFixed(2), confidence: 0.8, source: 'analysis:move', why: `the analysis found a ${m.kind} (rise ${m.rise.toFixed(2)} m, ${m.flight.toFixed(2)} s)` });
    added++;
  }
  say(`${added} moves of the ${model} model labelled by kind`);
}
// (kimodo's generated clips are kept out of the corpus by licence: their metadata alone, for coverage)
const kimodo = JSON.parse(readFileSync(join(DATA, 'kimodo/index.json'), 'utf8')).motions.map((m) => ({ name: `Kimodo ${m.file.replace('.bvh', '')}`, set: 'kimodo', seconds: m.seconds ?? null, labels: metadataLabels({ ...m, set: 'kimodo', name: m.file }) }));

const report = await writeReport('taxonomy.json', labelled, { taxonomy: TAXONOMY.id, model, outside: { kimodo: coverageOf(kimodo) } });
function coverageOf(list) { const out = {}; for (const c of list) for (const t of new Set(c.labels.map((l) => l.type))) out[t] = (out[t] ?? 0) + 1; return out; }

// ---- the coverage table
const { types, gaps, agreement, gait } = report.coverage, pad = (s, n) => String(s).padEnd(n), num = (s, n = 7) => String(s).padStart(n);
console.log(`\n${pad('type', 16)}${num('clips')}${num('meta')}${num('motion')}${num('1s win', 8)}${num('kimodo', 8)}  agree (both/meta only/motion only)`);
for (const group of report.coverage.groups.filter((g) => g !== 'style')) {
  console.log(`-- ${group}`);
  for (const t of TAXONOMY.types.filter((x) => x.group === group)) {
    const c = types[t.id], a = agreement[t.id];
    console.log(`${pad(t.id, 16)}${num(c.clips)}${num(c.metadata)}${num(c.detector)}${num(c.windows, 8)}${num(report.outside.kimodo[t.id] ?? 0, 8)}  ${a ? `${a.both}/${a.metadata}/${a.detector}` : ''}`);
  }
}
const styled = TAXONOMY.types.filter((t) => t.group === 'style');
console.log(`-- style: ${styled.filter((t) => types[t.id].clips).length} of ${styled.length} styles have clips`);
console.log(`\ngaps (no clip): ${gaps.map((g) => typeOf(g).name).join(', ') || 'none'}`);
console.log('\ngait: metadata (rows) against the motion (columns), clips');
console.log(pad('', 8) + Object.keys(gait).map((g) => num(g)).join(''));
for (const [g, row] of Object.entries(gait)) console.log(pad(g, 8) + Object.values(row).map((v) => num(v)).join(''));
say('written data/exports/taxonomy.json');
