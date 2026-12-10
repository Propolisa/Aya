// The obstacle labels as move selection reads them: data/exports/obstacles.json (run.mjs) cut down to what a model
// build keeps with its moves, by clip name: each clip's quality and confidence, its load-bearing contacts (s), the
// moves its labels name, the boxes its contacts meet (height over the ground and depth, m) and its flights (fall and
// reach, m), so each move's affordance (the obstacle it fits) is read by its span. Writes data/exports/move-labels.json; the model build (src/motion/build.mjs) reads it.
// Usage: node src/corpus/obstacles/moves.mjs
import '../../training/pipeline/page.mjs';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../training/pipeline/page.mjs';

const { corpus } = await import('../corpus.js');
const FPS = 30, IN = join(ROOT, 'data/exports/obstacles.json'), OUT = join(ROOT, 'data/exports/move-labels.json');
if (!existsSync(IN)) throw new Error(`no ${IN}: node src/corpus/obstacles/run.mjs first`);
const { clips: labels } = JSON.parse(readFileSync(IN, 'utf8'));
const s = (f) => +(f / FPS).toFixed(3), cm = (v) => +v.toFixed(2);

const clips = await corpus(['parkour', 'parc', 'cmu', 'accad', 'generated'], { pick: false }), out = {};
for (const c of clips) {
  const l = labels[`${c.set ?? '100style'}/${c.file ?? `${c.name}.bvh`}`]; if (!l) continue;
  out[c.name] = {
    quality: l.quality.score, confidence: l.confidence,
    contacts: l.contacts.filter((k) => k.bears).map((k) => [k.limb, s(k.from), s(k.to), k.surface]),
    moves: l.moves.map((m) => [m.kind, m.from, m.to, m.height ?? null, m.confidence, m.eligible]),
    boxes: l.targets.filter((t) => l.obstacles[t.obstacle]?.type === 'box').map((t) => { const b = l.obstacles[t.obstacle]; return [t.from, t.to, cm(b.top - l.ground), cm(b.depth)]; }),
    flights: l.flights.map((f) => [s(f.from), s(f.to), cm(f.fall), cm(f.speed * f.seconds)]),
  };
}
writeFileSync(OUT, JSON.stringify(out));
console.log(`${Object.keys(out).length} clips labelled for move selection: ${OUT}`);
