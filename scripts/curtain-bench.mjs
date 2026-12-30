// The Curtain Chase as a rate benchmark: the Cloth Lab steps it from the start one step a frame for a fixed span of its
// time, on the chosen backend and GPU, in the owner's Chrome off screen, and prints the frame's median and p90, the
// cloth step, its substeps and where the frame's time goes, part by part, from a CPU profile of the same frames.
//   node scripts/curtain-bench.mjs [--curtains 20] [--characters 4] [--mesh 0.04] [--seconds 6] [--backend webgpu|webgl2] [--gpu intel|any] [--shot file.png] [--readouts off]
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { realBrowser, ayaUrl } from './browser.mjs';

const { values: o } = parseArgs({ options: { curtains: { type: 'string', default: '20' }, characters: { type: 'string', default: '4' }, seconds: { type: 'string', default: '6' }, backend: { type: 'string', default: 'webgpu' }, gpu: { type: 'string', default: 'intel' }, project: { type: 'string', default: 'try-curtain-chase' }, mesh: { type: 'string', default: '0.04' }, readouts: { type: 'string', default: 'on' }, shot: { type: 'string' } } });
const PARAMS = { curtains: +o.curtains, characters: +o.characters, character: 'sophie', fit: 'aya', seed: 1, duration: 18, mesh: +o.mesh };
// where a frame's time goes: the first part whose frame is on a sample's stack, outermost first, else by its own frame
const PARTS = [
  ['lab readouts', (f) => f.functionName === 'measure' && /cloth\/scenes\.js/.test(f.url)],
  ['read-back and sync', (f) => /lab-view\.js/.test(f.url) && /^(took|gpuRead|glRead|read)$/.test(f.functionName)],
  ['skinning the Characters', (f) => f.functionName === 'skinAt' || /cloth\/chase\.js|checks\/rotations\.js/.test(f.url)],
  ['substep sweep (CPU)', (f) => f.functionName === 'sweepNear'],
  ['SDF program placed (CPU)', (f) => /^(bodiesTowards|placedProgram)$/.test(f.functionName) || /sdf\/(program|bounds)\.js/.test(f.url)],
  ['GPU submit', (f) => /avbd\/gpu\.js/.test(f.url)],
  ['figures and bones', (f) => /lab-view\.js/.test(f.url) && /^(draw|figureFor)$/.test(f.functionName)],
  ['cloth on the CPU', (f) => /cloth\/(solver|scenes)\.js|avbd\/world\.js|geometry\/collider\.js/.test(f.url)],
  ['render', (f) => /babylon/i.test(f.url)],
  ['garbage collection', (f) => f.functionName === '(garbage collector)'],
  ['idle', (f) => f.functionName === '(idle)'],
];

const { browser, page } = await realBrowser({ size: [1280, 800], viewport: { width: 1280, height: 760 }, intel: o.gpu === 'intel' });
const done = async (code = 0) => { await browser.close(); process.exit(code); };
setTimeout(() => { console.log('timed out'); done(1); }, 10 * 60e3);
await page.addInitScript((backend) => localStorage.setItem('aya:backend', backend), o.backend);
page.on('pageerror', (e) => console.log('page error:', e.message.slice(0, 200)));
page.on('console', (m) => m.type() === 'error' && !/Vue warn/.test(m.text()) && console.log('console error:', m.text().slice(0, 300)));
const fresh = !existsSync(`data/projects/${o.project}`);
await page.goto(`${ayaUrl()}/?${fresh ? '' : `project=${o.project}&`}workspace=cloth_lab`);
await page.waitForFunction(() => globalThis.aya?.run, null, { timeout: 120e3 });
const run = (name, input) => page.evaluate(([n, i]) => globalThis.aya.run(n, i), [name, input]);
if (fresh) { await run('wm.read_homefile', {}); await run('wm.save_as_mainfile', { name: o.project }); }
const choose = async () => { await run('lab.scene_set', { scene: 'curtain-chase' }); for (const [k, v] of Object.entries(PARAMS)) await run('data.set', { path: `labs["curtain-chase"].params.${k}`, value: v }); };
await choose();
const ready = () => page.evaluate(async (p) => {
  const { lab, labViews } = await import('/src/geometry/lab-view.js'), r = [...labViews].find((v) => v.run())?.run();
  return { ok: lab.label === 'Curtain Chase' && !lab.status && lab.device === p.device && r?.setup.track?.[0].length === p.characters && r.cloths.length === p.curtains && r.p.mesh === p.mesh, status: lab.status, device: lab.device, label: lab.label, run: r && { characters: r.setup.track?.[0].length, curtains: r.cloths.length, mesh: r.p.mesh } };
}, { ...PARAMS, device: o.backend === 'webgl2' ? 'WebGL 2' : o.backend === 'cpu' ? 'CPU' : 'WebGPU' });
for (let k = 0; ; k++) {
  const s = await ready();
  if (s.ok) break;
  if (k % 15 === 0) console.log('waiting:', JSON.stringify(s));
  if (k > 180) { console.log('not ready:', JSON.stringify(s)); await done(1); }
  // (set again while the project, loading, puts back what it saved)
  if (/No Lab Scene/.test(s.status) || (s.run && k % 5 === 4)) await choose();
  await page.waitForTimeout(1000);
}

// (the display's refresh, as frames come paused)
const refresh = await page.evaluate(() => new Promise((done) => { const t = []; let last = 0; const tick = (now) => { if (last) t.push(now - last); last = now; if (t.length < 90) requestAnimationFrame(tick); else done(1000 / t.sort((a, b) => a - b)[45]); }; requestAnimationFrame(tick); }));
console.log('ready; stepping');
// (one step a frame from the start, the Lab drawing each, the profiler sampling all of it)
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await page.evaluate(async () => {
  const { labViews, lab } = await import('/src/geometry/lab-view.js'), player = [...labViews].find((v) => v.run()) ?? [...labViews][0];
  lab.playing = false; player.scrubTo(0);
  for (let k = 0; k < 100 && !player.run(); k++) await new Promise((r) => setTimeout(r, 200));
});
await page.waitForTimeout(500);
await cdp.send('Profiler.start');
const timing = await page.evaluate(async ([seconds, readouts]) => {
  const { labViews, lab } = await import('/src/geometry/lab-view.js'), run = [...labViews].find((v) => v.run()).run(), frames = [], steps = [], substeps = [], measured = [];
  run.measuring = readouts;
  // (a frame's busy time: the step, then the scene's frame from its start to its render's submit)
  const scene = [...labViews].find((v) => v.run()).camera().getScene(), busy = [];
  let stepped = 0, began = 0;
  const before = scene.onBeforeAnimationsObservable.add(() => { began = performance.now(); });
  const after = scene.onAfterRenderObservable.add(() => { if (began) busy.push(stepped + performance.now() - began); });
  await new Promise((finish) => {
    let last = performance.now();
    const tick = (now) => {
      frames.push(now - last); last = now;
      const t = performance.now(), was = run.measuredAt; run.step(); steps.push((stepped = performance.now() - t)); substeps.push(run.pool.substeps ?? 0); measured.push(run.measuredAt !== was);
      lab.time = run.t;
      if (run.t < seconds - 1e-9) requestAnimationFrame(tick); else finish();
    };
    requestAnimationFrame(tick);
  });
  const q = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(f * (s.length - 1))]; };
  run.measuring = true; scene.onAfterRenderObservable.remove(after); scene.onBeforeAnimationsObservable.remove(before);
  const kept = frames.slice(2), read = frames.slice(1).filter((_, i) => measured[i]).slice(1), rest = frames.slice(1).filter((_, i) => !measured[i]).slice(2);
  return { busy: [q(busy, 0.5), q(busy, 0.9)], read: [read.length, q(read, 0.5)], rest: [q(rest, 0.5), q(rest, 0.9)], device: lab.device, frames: kept.length, wall: kept.reduce((a, b) => a + b, 0), frame: [q(kept, 0.5), q(kept, 0.9)], step: [q(steps, 0.5), q(steps, 0.9)], substeps: [q(substeps, 0.5), Math.max(...substeps)], clothStep: run.pool.ms };
}, [+o.seconds, o.readouts !== 'off']);
const { profile } = await cdp.send('Profiler.stop');

console.log('stepped; playing');
// (played as the Lab plays it, for its steps a frame)
const played = await page.evaluate(async () => {
  const { labViews, lab } = await import('/src/geometry/lab-view.js'), player = [...labViews].find((v) => v.run()), run = player.run(), counts = [];
  player.scrubTo(0); await new Promise((r) => setTimeout(r, 300)); player.play(true);
  const step = run.step.bind(run); let n = 0; run.step = (dt) => { n++; step(dt); };
  await new Promise((finish) => { const start = performance.now(); const tick = (now) => { counts.push(n); n = 0; if (now - start < 4000) requestAnimationFrame(tick); else finish(); }; requestAnimationFrame(tick); });
  run.step = step; lab.playing = false;
  const kept = counts.slice(3), simulated = run.t;
  return { simulated, perFrame: kept.reduce((a, b) => a + b, 0) / kept.length, most: Math.max(...kept), particles: run.cloths.reduce((a, c) => a + c.asset.count, 0) };
});
const byId = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const partOf = new Map(), spent = new Map(PARTS.map(([name]) => [name, 0]).concat([['other', 0]]));
const classify = (id) => {
  if (partOf.has(id)) return partOf.get(id);
  const stack = [];
  for (let at = id; at != null; at = parent.get(at)) stack.unshift(byId.get(at).callFrame);
  const [name] = PARTS.find(([, is]) => stack.some(is)) ?? ['other'];
  partOf.set(id, name);
  return name;
};
profile.samples.forEach((id, i) => { const name = classify(id); spent.set(name, spent.get(name) + (profile.timeDeltas[i] ?? 0) / 1000); });

const ms = (v) => `${v.toFixed(1)} ms`;
console.log(`Curtain Chase ${PARAMS.characters} x ${PARAMS.curtains}, ${o.seconds} s from the start, one step a frame, ${timing.device}${o.gpu === 'intel' ? ' (Intel)' : ''}`);
console.log(`particles   ${played.particles}; played 4 s, the Lab steps ${played.perFrame.toFixed(2)} a frame (at most ${played.most}), ${(played.simulated / 4).toFixed(2)} of real time`);
console.log(`frame       median ${ms(timing.frame[0])}, p90 ${ms(timing.frame[1])} (${timing.frames} frames); busy median ${ms(timing.busy[0])}, p90 ${ms(timing.busy[1])}; display ${refresh.toFixed(0)} Hz paused`);
console.log(`step        median ${ms(timing.step[0])}, p90 ${ms(timing.step[1])}; cloth step ${ms(timing.clothStep)}; substeps median ${timing.substeps[0]}, most ${timing.substeps[1]}`);
console.log(`readouts    ${o.readouts}: ${timing.read[0]} frames measured, median ${ms(timing.read[1] ?? 0)}; the others median ${ms(timing.rest[0])}, p90 ${ms(timing.rest[1])}`);
console.log('a frame, by part:');
for (const [name, v] of [...spent].sort((a, b) => b[1] - a[1])) console.log(`  ${ms(v / timing.frames).padStart(9)}  ${name}`);
if (o.shot) await page.screenshot({ path: o.shot });
await done();
