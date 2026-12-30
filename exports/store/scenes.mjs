// The store's named scenes on disk, played in Node, and two runs' positions compared.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { replayStore } from './replay.js';

export const SCENES_DIR = fileURLToPath(new URL('./scenes/', import.meta.url));
/** The scenes the gate plays, each a second long; horde and long-* are recorded and played on demand. */
export const GATE = ['hanging', 'tethered', 'draped', 'gripped', 'layered', 'joined', 'soaked'];
export const scenePath = (name) => `${SCENES_DIR}${name}`;
/** The scenes the gate draws with the draw prep (each sheet a part), and an app scene's kept frames. */
export const DRAWN = ['hanging', 'gripped'];
export const DRAW_EVERY = (name) => (DRAWN.includes(name) ? 10 : 30);
// (a large scene keeps fewer frames: every `every`th; joined only its last, so a GPU's host arrays stay as its steps
// left them across the join, and only what its store keeps carries the first sheet on)
export const everyOf = (name) => (name === 'horde' ? 10 : name === 'joined' ? 60 : 1);
// m: the most a position may differ from Node's in a kept frame (f32 on a GPU, another exp() on a CPU); the horde's
// cloth meets its bodies in its fifth step, which each backend crosses a little apart, and long-* show drift
export const toleranceOf = (name) => (name === 'horde' ? 0.01 : name.startsWith('long-') ? 0.002 : 0.001);

/** A scene's numbers from its binary (f64 runs). */
export const numbersOf = (bytes) => new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
export function loadScene(name) {
  const bytes = readFileSync(`${scenePath(name)}.bin`), scene = JSON.parse(readFileSync(`${scenePath(name)}.json`, 'utf8'));
  return { scene, data: numbersOf(bytes) };
}

/** Node's run of a scene: its kept frames flat, as an engine writes them, and its steps' time. */
export function nodeRun(name, every = everyOf(name)) {
  const { scene, data } = loadScene(name);
  const r = replayStore(scene, data, null, (f) => f % every === every - 1);
  const flat = new Float32Array(r.frames.reduce((n, sets) => n + sets.reduce((m, s) => m + s.length, 0), 0));
  let at = 0;
  for (const sets of r.frames) for (const s of sets) { flat.set(s, at); at += s.length; }
  return { frames: flat, ms: r.ms, steps: r.steps };
}

/** The largest gap between two runs' positions (m), and whether every one is finite. */
export function gapOf(a, b) {
  if (a.length !== b.length) return { gap: Infinity, finite: false, why: `${a.length} against ${b.length} numbers` };
  let gap = 0, finite = true;
  for (let k = 0; k < a.length; k++) { finite &&= Number.isFinite(b[k]); gap = Math.max(gap, Math.abs(a[k] - b[k])); }
  return { gap, finite };
}
