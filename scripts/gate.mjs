// The gate (npm test): package.json's `gate` steps run at once, the slowest first by their last times, each failure's
// output printed, exit 1 when any fails.
import { exec } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const TIMES = 'data/cache/gate-times.json';
const steps = JSON.parse(readFileSync('package.json', 'utf8')).scripts.gate.split('&&').map((s) => s.trim());
const last = existsSync(TIMES) ? JSON.parse(readFileSync(TIMES, 'utf8')) : {};
const queue = steps.toSorted((a, b) => (last[b] ?? 1) - (last[a] ?? 1)), times = {}, failed = [];
const started = performance.now();

const run = (step) => new Promise((done) => {
  const t = performance.now();
  exec(step, { maxBuffer: 64 << 20 }, (error, stdout, stderr) => {
    times[step] = (performance.now() - t) / 1000;
    if (error) { failed.push(step); console.log(`\nFAIL ${step}\n${stdout}${stderr}`); }
    done();
  });
});
const worker = async () => { while (queue.length) await run(queue.shift()); };
await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 4) }, worker));

mkdirSync('data/cache', { recursive: true }); writeFileSync(TIMES, JSON.stringify({ ...last, ...times }, null, 1));
const slowest = Object.entries(times).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, t]) => `${s.split(' ').at(-1)} ${t.toFixed(0)} s`).join(', ');
console.log(`\ngate: ${steps.length - failed.length}/${steps.length} passed in ${((performance.now() - started) / 1000).toFixed(0)} s (slowest: ${slowest})`);
process.exit(failed.length ? 1 : 0);
