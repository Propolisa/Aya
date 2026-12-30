// The store's named scenes in Node and in each engine on its CPU and GPU, every kept frame's positions compared with
// Node's within its tolerance (scenes.mjs), and each run's steady ms a step beside Node's. The draw prep's scenes
// (DRAWN) too: each engine's drawn vertices, CPU and GPU, against Node's.
// node exports/store/equivalence.mjs [node | godot,unity] [--scenes=hanging,...] [--devices=cpu,gpu,gpu-noread]
// (gpu reads positions back each step, as a game drawing them does; gpu-noread only at kept frames)
import { fileURLToPath } from 'node:url';
import { GATE, DRAWN, nodeRun, gapOf, toleranceOf } from './scenes.mjs';
import { nodeDrawn } from './draw.mjs';

const ENGINES = { godot: async () => (await import('./godot.mjs')).godotStore, unity: async () => (await import('./unity.mjs')).unityStore };
const DRAWS = { godot: async () => (await import('./godot.mjs')).godotDraw, unity: async () => (await import('./unity.mjs')).unityDraw };
// (m for positions; normals turn with the store's gap over the cloth's smallest triangles, 2 cm in gripped)
const DRAW_TOLERANCE = { position: 0.001, normal: 0.03 };

// the largest position and normal gaps between two runs' drawn vertices (two vec4 each)
function drawGapOf(a, b) {
  if (a.length !== b.length) return { position: Infinity, normal: Infinity, finite: false };
  let position = 0, normal = 0, finite = true;
  for (let k = 0; k < a.length; k++) {
    finite &&= Number.isFinite(b[k]);
    const d = Math.abs(a[k] - b[k]);
    if (k % 8 < 4) position = Math.max(position, d); else normal = Math.max(normal, d);
  }
  return { position, normal, finite };
}

const flat = (frames) => { const out = new Float32Array(frames.reduce((n, f) => n + f.length, 0)); let at = 0; for (const f of frames) { out.set(f, at); at += f.length; } return out; };

export async function drawEquivalence(engines, names = DRAWN, devices = ['cpu', 'gpu']) {
  const node = Object.fromEntries(names.map((n) => { const t = performance.now(), frames = flat(nodeDrawn(n)); return [n, { frames, ms: performance.now() - t }]; }));
  const rows = names.map((n) => ({ scene: n, engine: 'node', device: 'cpu', ...drawGapOf(node[n].frames, node[n].frames), ok: node[n].frames.every(Number.isFinite) && node[n].frames.length > 0 }));
  const runs = await Promise.all(engines.map(async (engine) => (await (await DRAWS[engine]())(names, devices)).map((r) => ({ ...r, engine }))));
  for (const r of runs.flat()) {
    const g = drawGapOf(node[r.scene].frames, r.frames);
    rows.push({ scene: r.scene, engine: r.engine, device: r.device, adapter: r.adapter, drawMs: r.drawMs, ...g, ok: g.finite && g.position < DRAW_TOLERANCE.position && g.normal < DRAW_TOLERANCE.normal });
  }
  return rows;
}

export async function storeEquivalence(engines, names = GATE, devices = ['cpu', 'gpu']) {
  const node = Object.fromEntries(names.map((n) => { nodeRun(n); return [n, nodeRun(n)]; }));
  const rows = names.map((n) => ({ scene: n, engine: 'node', device: 'cpu', msPerStep: node[n].ms / node[n].steps, gap: 0, ok: true }));
  // (the engines play at once, each in one process for every scene)
  const runs = await Promise.all(engines.map(async (engine) => (await (await ENGINES[engine]())(names, devices)).map((r) => ({ ...r, engine }))));
  for (const r of runs.flat()) {
    const { gap, finite } = gapOf(node[r.scene].frames, r.frames);
    rows.push({ scene: r.scene, engine: r.engine, device: r.device, adapter: r.adapter, msPerStep: r.ms / r.steps, gpuMsPerStep: r.gpuMs / r.steps, gap, ok: finite && gap < toleranceOf(r.scene) });
  }
  return rows;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1].split(',');
  const named = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2].split(',') : Object.keys(ENGINES), engines = named.filter((e) => e in ENGINES);
  const start = performance.now(), rows = await storeEquivalence(engines, arg('scenes'), arg('devices'));
  for (const r of rows) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.scene.padEnd(18)} ${r.engine.padEnd(6)} ${r.device.padEnd(10)} ${r.msPerStep.toFixed(3).padStart(8)} ms/step${r.gpuMsPerStep ? ` (GPU ${r.gpuMsPerStep.toFixed(3)})` : ''}  gap ${r.gap.toExponential(1)} m${r.adapter ? `  (${r.adapter})` : ''}`);
  const draws = await drawEquivalence(engines, arg('draws'), arg('devices'));
  for (const r of draws) console.log(`${r.ok ? 'ok  ' : 'FAIL'} draw ${r.scene.padEnd(13)} ${r.engine.padEnd(6)} ${r.device.padEnd(10)} ${r.drawMs ? `${r.drawMs.toFixed(3).padStart(8)} ms/draw` : ''.padStart(16)}  gap ${r.position.toExponential(1)} m, normal ${r.normal.toExponential(1)}${r.adapter ? `  (${r.adapter})` : ''}`);
  const all = [...rows, ...draws];
  console.log(`${all.filter((r) => !r.ok).length} failed, ${((performance.now() - start) / 1000).toFixed(1)} s`);
  process.exitCode = all.every((r) => r.ok) ? 0 : 1;
}
