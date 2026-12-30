// A packaged Character as a game plays it, engine-neutral: made from a package (package.js), asked an Intent and stepped
// each frame, its place, pose and events kept for the engine to draw, and swapped for a newer package as it plays. A
// change to its layers, rules or styles applies in place; a new pipeline or Skeleton makes it again on the same model
// with its state carried over; a new model file stands it where it was and eases its pose over from the one before.
import { createCharacter } from '../runtime.js';
import { routing } from '../traversal/routing.js';
import { characterSetup, withModes } from '../characters.js';
import { ClipPlayer } from './clip-player.js';
import { laidProps } from '../shapes.js';
import { marksAhead, useMarks } from '../methods/warp.js';
import { loadModel, controlModel } from '../model.js';
import { bodied, FILES, dataOf, modeFile, modelKey, buildKey, hashBytes } from './package.js';
import { readWorn } from '../../wearables/shipped.js';
import { syncScripts, scriptStatus, onScripts } from '../../scripts/run.js';

// (EASE: s a pose eases over from the last model's; MOST: the longest step, s; SPARE: ms a frame gives to move data a
// load step left unmade)
const EASE = 0.25, MOST = 1 / 20, SPARE = 1;

// (each model read once, by its hash, for every Character on it: its parse and its move data made once a game)
const models = new Map();

// a package's files read from `base` (a URL folder): its manifest, its data and, unless `model` or one read before is the
// one it has, its model, its Wearables and `base`, where its other files are (a model prop's: propFile)
export async function readPackage(base, model = null) {
  // (the manifest anew each time; all else by its own hash there, so what has not changed is kept)
  const got = async (name, version) => { const res = await fetch(new URL(`${name}?v=${version}`, base)); if (!res.ok) throw new Error(`${name}: ${res.status}`); return res; }, manifest = await (await got(FILES.manifest, Date.now())).json(), get = (name) => got(name, manifest.files[name]?.hash ?? Date.now());
  const data = bodied(await (await get(FILES.data)).json());
  // (a pipeline that learns nothing ships no model: its control model is made from the Character's own Skeleton)
  const read = async (name) => { const file = manifest.files[name], hash = file?.hash ?? hashBytes(new TextEncoder().encode(JSON.stringify(data.skeleton))); if (!models.has(hash)) models.set(hash, { hash, ...(file ? loadModel(new Uint8Array(await (await get(name)).arrayBuffer())) : controlModel(data.skeleton)) }); return models.get(hash); };
  // (and those of the Characters it goes on as, the lot kept as one by all their hashes)
  const own = await read(FILES.model), theirs = Object.fromEntries(await Promise.all(Object.keys(data.modes ?? {}).map(async (id) => [id, await read(modeFile(id))]))), hash = [own, ...Object.values(theirs)].map((m) => m.hash).join(' ');
  if (!models.has(hash)) models.set(hash, { ...withModes(own, theirs), hash });
  model = model?.hash === hash ? model : models.get(hash);
  // (each Wearable its Body wears, fitted, by its place in the stack, its look's PNG files with it: export/worn.js)
  const worn = {}, bytes = async (name) => (manifest.files[name] ? new Uint8Array(await (await get(name)).arrayBuffer()) : null);
  // (its model's marks as the package carries them, where they are its own: else made as it loads)
  if (model.marked === undefined && manifest.files[FILES.marks]) {
    const refused = useMarks(model, await bytes(FILES.marks));
    model.marked = !refused;
    if (refused) console.error(`aya: ${FILES.marks} not used, its marks are made as the Character loads: ${refused}`);
  }
  for (const k of (data.body?.geometry ?? []).keys()) {
    const fitted = await bytes(`worn/${k}.bin`);
    if (fitted) worn[k] = { ...readWorn(fitted), albedo: await bytes(`worn/${k}-albedo.png`), normal: await bytes(`worn/${k}-normal.png`) };
  }
  return { manifest, data, model, worn, base: String(base) };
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
    this.listeners = new Map(); this.ease = null; this.going = null; this.recording = null; this.world = null;
    this.player = new ClipPlayer((clip) => this.emit('clipend', clip));
    this.use(pkg, null);
  }
  static async load(base, place) { return new GameCharacter(await readPackage(base), place); }

  // what a package makes of it: the character set up from its data on its model
  use(pkg, state) {
    runScripts(pkg.data.scripts);
    const setup = this.player.over(characterSetup(pkg.data.character, dataOf(pkg.data), pkg.model), pkg);
    // (routed as the Playground routes it, so an Intent's goal is walked to)
    this.runtime = routing(createCharacter(pkg.model, { ...setup, position: [this.at[0], this.at[2]], heading: this.heading }), pkg.model, null);
    if (state) this.runtime.load(state);
    if (this.pieces) this.runtime.dress(this.pieces);
    this.pkg = pkg; this.ahead = marksAhead(pkg.model);
  }
  // the model's mesh pieces as its engine found them (contracts.js NodeContext pieces), for its nodes to read and hide
  dress(pieces) { this.pieces = pieces; this.runtime.dress(pieces); }
  // the model's move data made before a frame needs it, until `until()` says time is up, as engines stream data in: all
  // of it on a load step, else update() makes it SPARE ms a frame; whether any is left
  prepare(until = () => false) { return this.ahead(until); }
  // a newer package in place of this one, the character playing on: how it was taken ('configured', 'rebuilt', 'reloaded')
  swap(pkg) {
    const was = this.pkg; let how;
    if (pkg.model.hash !== was.model.hash) { this.ease = this.pose && { from: Float32Array.from(this.pose), t: 0 }; this.at[1] = null; this.use(pkg, null); how = 'reloaded'; }
    else if (buildKey(pkg.data) !== buildKey(was.data)) { this.use(pkg, this.runtime.save()); how = 'rebuilt'; }
    else { runScripts(pkg.data.scripts); this.runtime.configure(this.player.over(characterSetup(pkg.data.character, dataOf(pkg.data), pkg.model), pkg)); this.pkg = pkg; how = 'configured'; }
    this.emit('swap', { how, version: pkg.manifest?.version, sent: pkg.sent, via: pkg.via });
    return how;
  }
  // a data-only change (a live edit before its files are written) taken when it needs no other model: whether it was
  accepts(data) { return modelKey(data) === modelKey(this.pkg.data); }

  /** one step of `dt` s asked `intent` (contracts.js Intent) in `world` (contracts.js World): the Frame */
  update(dt, intent = {}, world = null) {
    this.world = world;
    dt = Math.min(dt, MOST);
    if (this.player.step(dt)) this.runtime.configure(this.player.setup());
    const asked = this.going ? this.toward(intent) : intent, frame = this.runtime.update(dt, { intent: asked, world });
    if (this.recording) this.keep(dt, asked);
    world?.props?.(laidProps(frame.props));
    if (this.at[1] === null) this.at[1] = world?.ground(this.at[0], this.at[2]) ?? 0;
    frame.root.delta.forEach((d, k) => (this.at[k] += d)); this.ride = frame.root.ride ?? null;
    this.mode = frame.root.mode; this.heading = frame.root.heading; this.contacts = frame.contacts ?? {}; this.speed = Math.hypot(frame.root.delta[0], frame.root.delta[2]) / dt;
    this.pose = this.eased(frame.pose, dt);
    for (const e of frame.events) { this.emit(e.kind, e); this.emit('event', e); }
    if (this.going) this.arrive();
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

  // sent to [x, z] as an AI sends it, until it stands within `near` m ('arrived'); null stops it there. Routed where its
  // model learned moves (walked, or freerun by the Intent's freerun style), else steered straight at `pace` m/s,
  // slowing over its last metre
  goTo(position, pace = 1.4, near = 0.35) { this.going = position && { to: position, pace, near }; }
  arrive() {
    const { to, near } = this.going;
    if (Math.hypot(to[0] - this.at[0], to[1] - this.at[2]) >= near) return;
    this.going = null;
    this.emit('arrived', { at: [...this.at] });
  }
  toward(intent) {
    const { to, pace } = this.going, d = [to[0] - this.at[0], to[1] - this.at[2]], far = Math.hypot(...d) || 1;
    if (this.pkg.model.learned) return { ...intent, goal: to };
    const speed = Math.min(pace, far);
    return { ...intent, velocity: [d[0] / far * speed, d[1] / far * speed] };
  }

  // the Clips it can play by name (contracts.js GameClip)
  get clips() { return this.player.clips; }
  // a Clip played over what it does, on the parts the Clip moves, by its name or key; whether it has it
  playClip(name, loop = false, fade = 0.2, speed = 1, weight = 1) { return this.player.play(name, { loop: loop ?? false, fade: fade ?? 0.2, speed: speed ?? 1, weight: weight ?? 1 }); }
  // that Clip eased out, or every one playing when none is named
  stopClip(name = null, fade = null) { this.player.stop(name, fade); }

  // the play from now on kept for Aya, as QA keeps a session: where it starts and each step's Intent. `level` names the
  // exported level it plays on (park, town), where Aya replays it exactly (scripts/game-recording.mjs)
  startRecording(level = '') {
    const { project = '', id = '', version = 0 } = this.pkg.manifest ?? {};
    this.recording = { format: 'aya-game-recording', package: { project, id, version }, level, start: { position: [...this.at], heading: this.heading, state: this.runtime.save() }, inputs: [] };
  }
  keep(dt, intent) { this.recording.inputs.push([dt, JSON.parse(JSON.stringify(intent))]); }
  // the play kept since startRecording, as JSON; empty when none was
  stopRecording() { const kept = this.recording; this.recording = null; return kept ? JSON.stringify(kept) : ''; }

  // stood afresh at [x, z] facing `heading`, as a level's spawn places it
  teleport(position, heading = this.heading) { this.runtime.place(position, heading); this.at = [position[0], null, position[1]]; this.heading = heading; this.going = null; }
  // let go with its hips at [x, y, z], going at `velocity` ([x, y, z] m/s), as what carried it does (a dive, a vehicle, a cutscene):
  // it goes on from there through the air, into water or at a run
  launch(position, velocity, heading = this.heading) { this.runtime.enter({ at: position, heading, velocity }); this.at = [...position]; this.heading = heading; this.going = this.ease = null; }
  // what it does now: place, heading, speed, the move it plays, whether it flies, the package version
  get state() {
    const now = this.runtime.doing();
    return { position: [...this.at], heading: this.heading, speed: this.speed, move: now.move?.kind ?? null, rule: now.move?.rule ?? null, airborne: now.airborne, mode: this.mode ?? '', version: this.pkg.manifest?.version ?? 0 };
  }
  // the buttons' offers where it is (a prompt's text and target)
  offers() { return this.runtime.offers(); }

  // events: each Event by its kind (contracts.js), every one as event, swap, arrived (goTo), clipend (playClip) and script (a script's
  // error); on() answers its own removal
  on(kind, fn) {
    if (kind === 'script') return onScripts((id, status) => status?.error && fn({ id, ...status.error, text: scriptError(id, status.error) }));
    if (!this.listeners.has(kind)) this.listeners.set(kind, new Set()); this.listeners.get(kind).add(fn); return () => this.listeners.get(kind).delete(fn);
  }
  emit(kind, e) { this.listeners.get(kind)?.forEach((fn) => fn(e)); }
}
