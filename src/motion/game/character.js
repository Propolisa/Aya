// A packaged Character as a game plays it, engine-neutral: made from a package (package.js), asked an Intent and stepped
// each frame, its place, pose and events kept for the engine to draw, and swapped for a newer package as it plays. A
// change to its layers, rules or styles applies in place; a new pipeline or Skeleton makes it again on the same model
// with its state carried over; a new model file stands it where it was and eases its pose over from the one before.
import { createCharacter } from '../runtime.js';
import { characterSetup } from '../characters.js';
import { laidProps } from '../shapes.js';
import { marksAhead } from '../methods/warp.js';
import { loadModel, controlModel } from '../model.js';
import { FILES, dataOf, modelKey, buildKey, hashBytes } from './package.js';
import { syncScripts, scriptStatus, onScripts } from '../../scripts/run.js';

// (EASE: s a pose eases over from the last model's; MOST: the longest step, s; SPARE: ms a frame gives to move data a
// load step left unmade)
const EASE = 0.25, MOST = 1 / 20, SPARE = 1;

// a package's files read from `base` (a URL folder): its manifest, its data and, unless `model` is the one it has, its model
export async function readPackage(base, model = null) {
  const get = async (name) => { const res = await fetch(new URL(`${name}?v=${Date.now()}`, base)); if (!res.ok) throw new Error(`${name}: ${res.status}`); return res; };
  const manifest = await (await get(FILES.manifest)).json(), data = await (await get(FILES.data)).json();
  // (a pipeline that learns nothing ships no model: its control model is made from the Character's own Skeleton)
  const file = manifest.files[FILES.model], hash = file?.hash ?? hashBytes(new TextEncoder().encode(JSON.stringify(data.skeleton)));
  if (model?.hash === hash) return { manifest, data, model };
  return { manifest, data, model: { hash, ...(file ? loadModel(new Uint8Array(await (await get(FILES.model)).arrayBuffer())) : controlModel(data.skeleton)) } };
}

// a script's error as the game reports it: the script, the function it was in and its line where known
export const scriptError = (id, { message, line, function: where }) => `${id}${where ? ` ${where}()` : ''}${line ? ` line ${line}` : ''}: ${message}`;
// a package's scripts registered as the app registers a project's; a script with no version that runs stops it
function runScripts(scripts = {}) {
  syncScripts(scripts);
  const broken = Object.keys(scripts).filter((id) => !scriptStatus(id)?.running).map((id) => scriptError(id, scriptStatus(id)?.error ?? { message: 'not loaded' }));
  if (broken.length) throw new Error(`scripts that do not run: ${broken.join('; ')}`);
}

// nlerp of xyzw quaternions, sign matched, into `out`
function blendPose(out, a, b, t) {
  for (let i = 0; i < out.length; i += 4) {
    const s = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -1 : 1;
    let l = 0; for (let k = 0; k < 4; k++) { out[i + k] = a[i + k] * (1 - t) + s * b[i + k] * t; l += out[i + k] ** 2; }
    l = Math.sqrt(l) || 1; for (let k = 0; k < 4; k++) out[i + k] /= l;
  }
  return out;
}

export class GameCharacter {
  /** @param {{ manifest: object, data: object, model: object }} pkg  @param {{ position?: number[], heading?: number }} place [x, z] and rad */
  constructor(pkg, { position = [0, 0], heading = 0 } = {}) {
    this.at = [position[0], null, position[1]]; this.heading = heading; this.pose = null; this.contacts = {}; this.speed = 0;
    this.listeners = new Map(); this.ease = null;
    this.use(pkg, null);
  }
  static async load(base, place) { return new GameCharacter(await readPackage(base), place); }

  // what a package makes of it: the character set up from its data on its model
  use(pkg, state) {
    runScripts(pkg.data.scripts);
    const data = dataOf(pkg.data), setup = characterSetup(pkg.data.character, data, pkg.model);
    this.runtime = createCharacter(pkg.model, { ...setup, position: [this.at[0], this.at[2]], heading: this.heading });
    if (state) this.runtime.load(state);
    this.pkg = pkg; this.ahead = marksAhead(pkg.model);
  }
  // the model's move data made before a frame needs it, until `until()` says time is up, as engines stream data in: all
  // of it on a load step, else update() makes it SPARE ms a frame; whether any is left
  prepare(until = () => false) { return this.ahead(until); }
  // a newer package in place of this one, the character playing on: how it was taken ('configured', 'rebuilt', 'reloaded')
  swap(pkg) {
    const was = this.pkg; let how;
    if (pkg.model.hash !== was.model.hash) { this.ease = this.pose && { from: Float32Array.from(this.pose), t: 0 }; this.at[1] = null; this.use(pkg, null); how = 'reloaded'; }
    else if (buildKey(pkg.data) !== buildKey(was.data)) { this.use(pkg, this.runtime.save()); how = 'rebuilt'; }
    else { runScripts(pkg.data.scripts); this.runtime.configure(characterSetup(pkg.data.character, dataOf(pkg.data), pkg.model)); this.pkg = pkg; how = 'configured'; }
    this.emit('swap', { how, version: pkg.manifest?.version, sent: pkg.sent, via: pkg.via });
    return how;
  }
  // a data-only change (a live edit before its files are written) taken when it needs no other model: whether it was
  accepts(data) { return modelKey(data) === modelKey(this.pkg.data); }

  /** one step of `dt` s asked `intent` (contracts.js Intent) in `world` (contracts.js World): the Frame */
  update(dt, intent = {}, world = null) {
    dt = Math.min(dt, MOST);
    const frame = this.runtime.update(dt, { intent, world });
    world?.props?.(laidProps(frame.props));
    if (this.at[1] === null) this.at[1] = world?.ground(this.at[0], this.at[2]) ?? 0;
    frame.root.delta.forEach((d, k) => (this.at[k] += d));
    this.heading = frame.root.heading; this.contacts = frame.contacts ?? {}; this.speed = Math.hypot(frame.root.delta[0], frame.root.delta[2]) / dt;
    this.pose = this.eased(frame.pose, dt);
    for (const e of frame.events) this.emit(e.kind, e);
    const t = performance.now();
    this.prepare(() => performance.now() - t > SPARE);
    return frame;
  }
  eased(pose, dt) {
    if (!this.ease || this.ease.from.length !== pose.length) { this.ease = null; return pose; }
    const t = Math.min(1, (this.ease.t += dt) / EASE), smooth = t * t * (3 - 2 * t);
    if (t >= 1) this.ease = null;
    return blendPose(new Float32Array(pose.length), this.ease?.from ?? pose, pose, smooth);
  }

  // stood afresh at [x, z] facing `heading`, as a level's spawn places it
  teleport(position, heading = this.heading) { this.runtime.place(position, heading); this.at = [position[0], null, position[1]]; this.heading = heading; }
  // what it does now: place, heading, speed, the move it plays, whether it flies, the package version
  get state() {
    const now = this.runtime.doing();
    return { position: [...this.at], heading: this.heading, speed: this.speed, move: now.move?.kind ?? null, rule: now.move?.rule ?? null, airborne: now.airborne, version: this.pkg.manifest?.version ?? 0 };
  }
  // the buttons' offers where it is (a prompt's text and target)
  offers() { return this.runtime.offers(); }

  // events: footfall, liftoff, contact, commit, land (contracts.js Event), swap, and script (a script's error); on() answers its own removal
  on(kind, fn) {
    if (kind === 'script') return onScripts((id, status) => status?.error && fn({ id, ...status.error, text: scriptError(id, status.error) }));
    if (!this.listeners.has(kind)) this.listeners.set(kind, new Set()); this.listeners.get(kind).add(fn); return () => this.listeners.get(kind).delete(fn);
  }
  emit(kind, e) { this.listeners.get(kind)?.forEach((fn) => fn(e)); }
}
