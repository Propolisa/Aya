// The Gym in Node, no browser: each pipeline's model built from today's export (cached by its build hash), its characters
// played through the ledge gym on Babylon's NullEngine and through the named tapes, every track judged by metrics.js.
// Usage: node tools/learn/gym.mjs <pipeline .json | {} > [more] [--gym ledges|course] [--only regex] [--tapes-only] [--out results.json]
// A pipeline file is a Pipeline datablock ({ id, stages }). One progress line a pipeline; the summary as JSON at the end.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildModel, builtHash, readSource } from '../../src/motion/build.mjs';
import { writeModel, loadModel } from '../../src/motion/model.js';
import { createCharacter } from '../../src/motion/runtime.js';
import { Gym, generate, tapeOf, summarize } from '../../src/motion/gym.js';
import { TAPES } from '../../src/motion/tapes.js';
import { measure, problems } from '../../src/motion/metrics.js';
import { recordCharacter } from '../../src/motion/runtimes/pipeline.js';
import { levelWorld } from '../../src/engines/babylon/index.js';
import '../../src/motion/gyms/course.js';

const here = dirname(fileURLToPath(import.meta.url));
export const CACHE = join(here, '.cache');
const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const only = flag('--only'), generator = flag('--gym') ?? 'ledges', out = flag('--out'), tapesOnly = args.includes('--tapes-only') && args.splice(args.indexOf('--tapes-only'), 1);

// a pipeline's model, built once per build hash
export async function modelFor(pipeline, source = readSource()) {
  const hash = builtHash(pipeline, source), file = join(CACHE, `model-${hash}.bin`);
  if (!existsSync(file)) { mkdirSync(CACHE, { recursive: true }); const m = await buildModel(pipeline, source, { built: hash }); writeFileSync(file, writeModel(m.header, m.arrays)); }
  return loadModel(new Uint8Array(readFileSync(file)));
}

// a named tape (60 frames a second, intent by time) as a recorder's tape
const recorderTape = (tape, rate = 60) => ({ start: { position: [0, 0, 0], heading: 0 }, frames: Array.from({ length: Math.round(tape.duration * rate) }, (_, i) => [1 / rate, tape.intent(i / rate)]) });
const mean = (list) => list.reduce((a, v) => a + v, 0) / (list.length || 1);

export async function runGym(pipeline, model, generator = 'ledges') {
  const gym = Gym.schema.parse({ id: generator, name: generator, generator }), { level, scenarios } = generate(gym), world = await levelWorld(level);
  const picked = scenarios.filter((s) => !only || new RegExp(only).test(s.id)), rows = {}; let frames = 0, ms = 0;
  for (const s of picked) {
    const character = createCharacter(model, { pipeline, position: [s.start[0], s.start[2]], heading: s.heading }), tape = tapeOf(s), t0 = performance.now();
    const track = recordCharacter(character, model.skeleton, tape, world);
    ms += performance.now() - t0; frames += tape.frames.length;
    rows[s.id] = summarize(track, s, gym.limits, world);
  }
  return { rows, frames, ms };
}

export function runTapes(pipeline, model) {
  return Object.fromEntries(Object.entries(TAPES).map(([name, tape]) => {
    const track = recordCharacter(createCharacter(model, { pipeline }), model.skeleton, recorderTape(tape), tape.world), m = measure(track);
    return [name, { problems: problems(m).length, ...Object.fromEntries(Object.entries(m.checks).map(([id, c]) => [id, c.score])) }];
  }));
}

// the gym's totals: problems a tape, cleared, and each kind of problem a tape
export function totals({ rows }) {
  const list = Object.values(rows), kinds = {};
  for (const r of list) for (const p of r.problems) { const k = p.split(/[ :(]/)[0].replace(/^\d+$/, 'snaps'); kinds[k] = (kinds[k] ?? 0) + 1 / list.length; }
  return { tapes: list.length, cleared: list.filter((r) => !r.problems.some((p) => /^base /.test(p))).length, passed: list.filter((r) => r.passed).length,
    problems: +mean(list.map((r) => r.metrics.problems)).toFixed(2), floating: +mean(list.map((r) => r.metrics.float ?? 0)).toFixed(2), snaps: +mean(list.map((r) => r.metrics.snap ?? 0)).toFixed(2),
    skate: +mean(list.map((r) => r.metrics.slide ?? 0)).toFixed(3), kinds: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, +v.toFixed(2)])) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const source = readSource(), results = {};
  for (const arg of args) {
    const pipeline = arg === '{}' ? { id: 'default', stages: {} } : JSON.parse(readFileSync(arg, 'utf8')), id = pipeline.id ?? arg;
    const model = await modelFor(pipeline, source), tapes = runTapes(pipeline, model);
    const gym = tapesOnly ? null : await runGym(pipeline, model, generator), sum = gym && totals(gym);
    results[id] = { gym: sum, perFrameMs: gym && +(gym.ms / gym.frames).toFixed(3), tapes, rows: gym?.rows };
    console.log(`[${id}] ${sum ? `${generator} ${sum.cleared}/${sum.tapes} cleared, ${sum.problems} problems a tape, floating ${sum.floating}, snaps ${sum.snaps}, skate ${sum.skate}, ${results[id].perFrameMs} ms a frame ${JSON.stringify(sum.kinds)}; ` : ''}tapes ${JSON.stringify(Object.fromEntries(Object.entries(tapes).map(([k, v]) => [k, v.problems])))}`);
  }
  if (out) writeFileSync(out, JSON.stringify(results, null, 1));
}
