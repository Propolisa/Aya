// What an Ayascript runs against in the app: the commands on the document of `ctx`, the 3D Viewport's frames (held
// while the script runs in Every Frame sync, one let through for each it waits), what an ephemeral run ends, and the
// live state as getters (getScene and the like), read when the script asks.
import { call } from '../core/commands.js';

// a value a script may read but not change: changing it says what to use instead
export const readOnly = (value, name) => (value === null || typeof value !== 'object' ? value : new Proxy(value, {
  get: (t, k) => readOnly(Reflect.get(t, k), name),
  set: () => { throw new Error(`${name} is read-only here: change it with set path value, or a command`); },
  deleteProperty: () => { throw new Error(`${name} is read-only here: change it with set path value, or a command`); },
}));

export async function appHost(ctx) {
  const [{ viewport }, { timeline, take }, { playClock }, { stopVideo }, { timeOf }, { state }] = await Promise.all([import('../viewport/stage.js'), import('../timeline/live.js'),
    import('../playground/time.js'), import('../timeline/video.js'), import('../motion/time.js'), import('../aya.js')]);
  // (in Every Frame sync play moves only while the script waits: the same frames between its lines on every run)
  let holding = false;
  const holds = () => holding && timeOf(state.value).sync === 'every_frame';
  return {
    doc: ctx.doc,
    call: (name, input) => call(ctx, name, input),
    hold: (on) => { holding = on; if (on) viewport.holds.add(holds); else viewport.holds.delete(holds); },
    // the next frame drawn, let through a hold: the seconds of play it covers (1/rate each with Every Frame sync)
    frame: () => new Promise((done) => {
      if (!viewport.scene) return setTimeout(() => done(1 / 60), 16);
      const was = holding; holding = false;
      viewport.scene.onAfterRenderObservable.addOnce(() => { holding = was; done(playClock().elapsed()); });
    }),
    // (a take an ephemeral run leaves recording is let go with it)
    ephemeral: () => { const was = !!timeline.taking; return async () => { if (!was && timeline.taking) { take(); await stopVideo(false); } }; },
    state: {
      getScene: () => viewport.scene,
      getCamera: () => viewport.scene?.activeCamera ?? null,
      getCharacter: () => globalThis.aya?.cast?.()[0] ?? null,
      getTimeline: () => readOnly({ ...timeline }, 'the Timeline'),
      getData: () => readOnly(ctx.doc.data, 'the data'),
      getSelection: () => [...(ctx.selection ?? [])],
    },
  };
}
