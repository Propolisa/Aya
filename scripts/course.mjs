// The town's course: scenarios a player plays (the stick held a way, freerun or not, or a goal picked), each replayed
// from a tape in a real browser and checked against what must happen: the moves played (counted per move, so one
// recording played twice counts twice) and where the body ends (its height, and optionally how far it got). It plays
// on the project's default Character, or the one --runtime names.
// Usage: npm run dev (running), then node scripts/course.mjs [pattern] [--runtime new|character:<id>]
// [--project name] [--model key | --models] [--headless] (the browser opens on its own desktop, browser.mjs; headless only as a fallback)
import { hiddenCode } from './lint.mjs';
import { runtimeArgs, townPage } from './runtimes.mjs';
import { modelTable } from '../src/models/index.js';
import { courseSummary, courseProblems } from '../src/motion/metrics.js';
{ const hidden = hiddenCode(); if (hidden.length) { console.log('code hidden by a comment (it never runs):'); hidden.forEach((h) => console.log(h)); process.exit(1); } }
const args = process.argv.slice(2), headless = args.includes('--headless'), asked = runtimeArgs(args), [, pattern] = args.filter((a) => !a.startsWith('--'));
// s a scenario may take before it counts as stuck
const LIMIT = 60;

import { COURSE } from '../src/motion/gyms/scenarios.js';

const { browser, runtimes, about, play } = await townPage({ ...asked, headless });
// the checks themselves are src/motion/metrics.js (courseSummary, courseProblems), as the Gym runs them on any runtime
async function judge(runtime, name, scenario, model) {
  const played = await Promise.race([new Promise((done) => setTimeout(() => done(null), LIMIT * 1000)), play(runtime, name, scenario, model)]);
  const got = played && courseSummary(played.track, played.track.touches), problems = got ? courseProblems(got, played.want) : [`stuck over ${LIMIT} s`];
  return { passed: !problems.length, line: `${problems.length ? 'FAIL' : 'pass'}${got ? ` ${got.moves.map(([k, c, rule]) => `${rule ?? k} ${c.slice(0, 32)}`).join(' | ') || 'no move'}; ends at (${got.x.toFixed(1)}, ${got.z.toFixed(1)}) height ${got.base.toFixed(2)}, head over hips at least ${got.upright.toFixed(2)}` : ''}${problems.length ? ` (${problems.join('; ')})` : ''}` };
}
const scenarios = Object.entries(COURSE).filter(([n]) => !pattern || new RegExp(pattern).test(n)), table = [];
for (const model of asked.models) {
  if (model) console.log(`model ${model}`);
  const passed = runtimes.map(() => 0), failed = runtimes.map(() => []), behind = [];
  for (const [name, scenario] of scenarios) {
    const results = [];
    for (const runtime of runtimes) results.push(await judge(runtime, name, scenario, model));
    results.forEach((r, k) => { passed[k] += r.passed; if (!r.passed) failed[k].push(name); });
    if (results.length > 1 && !results[0].passed && results[1].passed) behind.push(name);
    console.log(results.length > 1 ? `${name}\n${results.map((r, k) => `  ${runtimes[k].padEnd(20)} ${r.line}`).join('\n')}` : `${results[0].line.slice(0, 4)} ${name}:${results[0].line.slice(4)}`);
  }
  console.log(runtimes.map((r, k) => `${r}${about[r] ? ` (${about[r]}${model ? `, drawn as ${model}` : ''})` : ''}: ${passed[k]} of ${scenarios.length} passed`).join('; '));
  if (behind.length) console.log(`${runtimes[0]} fails where ${runtimes[1]} passes: ${behind.join(', ')}`);
  table.push({ model: model ?? 'own', passed: passed[0], failed: failed[0] });
}
await browser.close();
if (table.length > 1) console.log(`\n${modelTable(table, scenarios.length)}`);
process.exitCode = table.some((t) => t.passed < scenarios.length) ? 1 : 0;
