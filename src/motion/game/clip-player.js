// The Clips a game plays on a Character by name: each a Clip layer laid over the Character's own stack while it plays,
// moving only the parts the Clip holds. One played once eases out into its end; a pose, or a Clip timed by an input,
// holds until stopped.
import { resolver, programOf } from '../../clips/library.js';
import { layerOf } from '../stack.js';
import { layerKinds } from '../stages.js';
import { runtimeLayer } from '../characters.js';
import { dataOf } from './package.js';

// (s: a Clip this short is a pose)
const POSE = 0.05;
const PLAYS = { body: 'body', hands: 'hands', face: 'face', expression: 'face', shapes: 'face' };
const nameOf = (id) => id.split('/').pop();
const isLast = (layer) => !!layerKinds.get(layer.kind)?.last;

export class ClipPlayer {
  /** @param {(clip: object) => void} ended  told each Clip that played to its end */
  constructor(ended) { Object.assign(this, { ended, playing: [], plays: 0, changed: false, base: null, listed: null }); }

  // the Character's setup (characterSetup) from a package, with what plays laid over it; what the package lacks stops
  over(setup, pkg) {
    const data = dataOf(pkg.data), resolve = resolver(data);
    Object.assign(this, { base: setup, skeleton: pkg.model.skeleton, ids: Object.keys(pkg.data.clips ?? {}), listed: null, program: (id) => programOf(id, resolve, data) });
    this.playing = this.playing.filter((p) => this.ids.includes(p.id));
    return { ...this.setup(), ...(setup.pipeline && { pipeline: setup.pipeline }) };
  }
  // the setup now, its pipeline left as it is
  setup() {
    this.changed = false;
    const { pipeline, layers, clips, ...rest } = this.base, own = layers.findLastIndex((l) => !isLast(l)) + 1;
    return { ...rest, layers: [...layers.slice(0, own), ...this.playing.map((p) => p.layer), ...layers.slice(own)], clips: this.withPrograms(clips) };
  }
  withPrograms(clips) {
    const all = new Map(clips), add = (id) => {
      const program = !all.has(id) && this.program(id); if (!program) return;
      all.set(id, program);
      for (const l of program.graph.layers) for (const c of layerKinds.get(l.kind)?.clips?.(l.settings ?? {}) ?? []) if (c) add(c);
    };
    for (const p of this.playing) add(p.id);
    return all;
  }

  get clips() {
    return (this.listed ??= this.ids.map((id) => {
      const { length, layout } = this.program(id);
      return { id, name: nameOf(id), length, plays: [...new Set([...layout.kinds.keys()].map((k) => PLAYS[k]).filter(Boolean))] };
    }));
  }
  find(name) { return this.clips.find((c) => c.id === name) ?? this.clips.find((c) => c.name === name); }

  play(name, { loop, fade, speed, weight }) {
    const clip = this.find(name);
    if (!clip) { console.warn(`aya: no Clip ${name}; there are ${this.clips.map((c) => c.name).join(', ') || 'none: add them to its Game Clips in Aya'}`); return false; }
    this.stop(clip.id);
    // (each play a layer of its own, so one played again starts afresh as the last eases out)
    const layer = { ...layerOf('clip', { clip: clip.id, loop, speed, root: 'place' }, `${clip.id} play ${++this.plays}`), weight, blend: { time: fade, curve: 'smooth' } };
    const holds = loop || clip.length <= POSE || !!this.program(clip.id).graph.time;
    this.playing.push({ id: clip.id, clip, layer: runtimeLayer(this.skeleton)(layer), left: holds ? Infinity : clip.length / speed });
    return (this.changed = true);
  }
  stop(name = null, fade = null) {
    const id = name == null ? null : this.find(name)?.id, stopped = this.playing.filter((p) => name == null || p.id === id);
    for (const p of stopped) this.ease(p, fade ?? p.layer.blend.time);
  }
  // a Clip off: its layer blended out over `fade` s, then let go
  ease(p, fade) {
    if (p.off != null) return;
    Object.assign(p, { off: fade, layer: { ...p.layer, enabled: false, blend: { ...p.layer.blend, time: fade } } });
    this.changed = true;
  }
  // time passed: whether the setup changed
  step(dt) {
    for (const p of this.playing) {
      if (p.off != null) { p.off -= dt; continue; }
      p.left -= dt;
      if (p.left <= p.layer.blend.time) { this.ease(p, Math.max(0, p.left)); p.ends = true; }
    }
    const done = this.playing.filter((p) => p.off < 0);
    if (done.length) { this.playing = this.playing.filter((p) => !done.includes(p)); this.changed = true; }
    for (const p of done) if (p.ends) this.ended(p.clip);
    return this.changed;
  }
}
