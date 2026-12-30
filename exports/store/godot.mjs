// The store's scenes played in Godot (harness/Store.cs) on its CPU and GPU. A RenderingDevice needs a window, so Godot
// opens one off the screen and is moved to Desktop 2, never seen on the desktop in view.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GODOT, GODOT_ENV, buildGodot, toDesktop2 } from '../equivalence/godot.mjs';
import { scenePath, everyOf, DRAW_EVERY } from './scenes.mjs';
import { kernels } from './build.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), PROJECT = at('../godot/'), OUT = at('../../data/exports/store/godot/');
const WAIT = 180000;

// the harness run with these arguments in a window on Desktop 2: what it printed, throwing where it threw
async function harness(args, shown) {
  kernels();
  buildGodot();
  mkdirSync(OUT, { recursive: true });
  args = ['--path', PROJECT, '--position', '-32000,-32000', '--resolution', shown ? '1280x720' : '64x64', 'res://harness/store.tscn', '--', `--out=${OUT}`, ...args];
  const godot = spawn(GODOT, args, { env: GODOT_ENV, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  toDesktop2(godot.pid);
  let text = '';
  godot.stdout.on('data', (d) => (text += d));
  godot.stderr.on('data', (d) => (text += d));
  const timer = setTimeout(() => godot.kill(), WAIT);
  await new Promise((done) => godot.on('exit', done));
  clearTimeout(timer);
  const thrown = text.search(/Exception/);
  if (thrown >= 0) throw new Error(`Godot threw:\n${text.slice(Math.max(0, thrown - 200), thrown + 2000)}`);
  return text;
}

// the lines printed with a tag, each with its frames read from <scene>.<file(line)>.bin
function linesOf(text, tag, file = (l) => l.device) {
  const lines = text.split('\n').filter((l) => l.startsWith(`${tag} `)).map((l) => JSON.parse(l.slice(tag.length + 1)));
  for (const l of lines) if (!l.error && l.device) { const b = readFileSync(`${OUT}${l.scene}.${file(l)}.bin`); l.frames = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); }
  return lines;
}

/** Each scene on each device: { scene, device, adapter, steps, kept, ms, frames (Float32Array) }; show: [scene, dir, frames]. */
export async function godotStore(names, devices = ['cpu', 'gpu'], show = null) {
  const text = await harness([...(names.length ? [`--scenes=${names.map(scenePath).join(',')}`, `--every=${names.map(everyOf).join(',')}`] : []), `--devices=${devices.join(',')}`,
    ...(show ? [`--show=${scenePath(show[0])},${show[1]}`, `--frames=${show[2] ?? 100000}`] : [])], show);
  const lines = linesOf(text, 'STORE');
  if (!lines.length && names.length) throw new Error(`Godot played no store scene:\n${text.slice(-3000)}`);
  return lines;
}

/** Each scene with its draw prep on each device: { scene, device, kept, drawMs, frames (drawn vertices) }. */
export async function godotDraw(names, devices = ['cpu', 'gpu']) {
  const text = await harness([`--draws=${names.map(scenePath).join(',')}`, `--every=${names.map(DRAW_EVERY).join(',')}`, `--devices=${devices.join(',')}`]);
  const lines = linesOf(text, 'DRAW', (l) => `draw.${l.device}`);
  if (!lines.length) throw new Error(`Godot drew no scene:\n${text.slice(-3000)}`);
  return lines;
}

/** An app scene played on the renderer's device, its cloth drawn from the draw prep with no copy, frames saved to dir. */
export async function godotShowDraw(name, dir, frames = 100000) {
  const text = await harness([`--show-draw=${scenePath(name)},${dir}`, `--frames=${frames}`], true);
  const [line] = text.split('\n').filter((l) => l.startsWith('SHOWDRAW ')).map((l) => JSON.parse(l.slice(9)));
  if (!line) throw new Error(`Godot showed nothing:\n${text.slice(-3000)}`);
  return line;
}
