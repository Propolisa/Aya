// Labels clips with the obstacles they imply (stage.js) and writes data/exports/obstacles.json, the labels by clip
// key with the count of each move kind per set (sure enough to pick; those for review apart) and how many of them the
// model plays; prints the counts table.
// Usage: node src/corpus/obstacles/run.mjs [--sets parkour,parc,...] (default: the sets with parkour, kimodo's takes too)
import '../../training/pipeline/page.mjs';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, DATA } from '../../training/pipeline/page.mjs';
import { labelClips, VERSION } from './stage.js';

const { corpus } = await import('../corpus.js');
const { readClip } = await import('../clip.js');
const { targetSkeleton } = await import('../retarget.js');
const { readModel, sourcesOf } = await import('../../motion/model.js');

const args = process.argv.slice(2), arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
export const PARKOUR_SETS = ['parkour', 'parc', 'cmu', 'accad', 'generated', 'kimodo'];
const sets = arg('sets', PARKOUR_SETS.join(',')).split(','), started = Date.now(), say = (s) => console.log(`[${((Date.now() - started) / 1000).toFixed(0)} s] ${s}`);
const OUT = join(ROOT, 'data/exports/obstacles.json');

const kimodo = sets.includes('kimodo') ? JSON.parse(readFileSync(join(DATA, 'kimodo/index.json'), 'utf8')).motions.map((m) => ({ name: `Kimodo ${m.file.replace('.bvh', '')}`, set: 'kimodo', file: m.file, verdict: m.verdict })) : [];
const clips = [...(await corpus(sets.filter((s) => s !== 'kimodo'), { pick: false })), ...kimodo].map((c) => ({ ...c, key: `${c.set ?? '100style'}/${c.file ?? `${c.name}.bvh`}` }));
say(`${clips.length} clips in ${sets.join(', ')}`);
const props = Object.fromEntries(['parkour', 'parc'].map((s) => [s, existsSync(join(DATA, s, 'props.json')) ? readFileSync(join(DATA, s, 'props.json')) : '']));
const { labels, made, reused, failed } = await labelClips({
  clips, skeleton: await targetSkeleton(), readFrames: (c) => readClip(c), sourceOf: (c) => c.key, propsOf: (c) => props[c.set] ?? '',
  emit: (e) => say(e.error ?? `labelled ${e.index} of ${e.of} (${e.made} anew, ${e.reused} kept)`),
});
say(`${made} clips inferred, ${reused} from the cache, ${failed} failed`);

// (the clips the model's moves come from: those it plays)
const model = join(ROOT, 'data/exports/model-default.bin'), played = new Set();
if (existsSync(model)) { const m = readModel(new Uint8Array(readFileSync(model))), source = sourcesOf(m.header, m.arrays); m.header.actions.forEach((a) => a.atoms.forEach((i) => played.add(source(i).clip))); }
const named = new Map(clips.map((c) => [c.key, c.name])), counts = {};
for (const [key, l] of Object.entries(labels)) {
  const set = key.split('/')[0];
  const kindOf = (m) => ((m.kind === 'climb' || m.kind === 'mantle') && m.height > 1.2 ? 'climb' : m.kind), sure = new Set(l.moves.filter((m) => m.eligible).map(kindOf));
  for (const kind of new Set(l.moves.map(kindOf))) {
    const row = (counts[kind] ??= { total: 0, review: 0, played: 0, sets: {} });
    if (!sure.has(kind)) { row.review++; continue; }
    row.total++; row.sets[set] = (row.sets[set] ?? 0) + 1; if (played.has(named.get(key))) row.played++;
  }
}
writeFileSync(OUT, JSON.stringify({ version: VERSION, built: new Date().toISOString(), sets, counts, clips: labels }));
const pad = (s, n) => String(s).padEnd(n), num = (s, n = 8) => String(s).padStart(n);
console.log(`\n${pad('move', 11)}${num('clips')}${num('review')}${num('in model', 10)}${sets.map((s) => num(s, 10)).join('')}`);
for (const [kind, row] of Object.entries(counts).sort((a, b) => b[1].total - a[1].total)) console.log(`${pad(kind, 11)}${num(row.total)}${num(row.review)}${num(row.played, 10)}${sets.map((s) => num(row.sets[s] ?? 0, 10)).join('')}`);
say(`written ${OUT}`);
