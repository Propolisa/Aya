// A store scene played: the calls a PointWorld was given (scene.calls, recorded by record.js) made again on a world of
// its options, stepping on the world's own CPU or on a native store an engine plugs in where world.js keeps its GPU
// store. A call's typed arrays are runs of the scene's data ({ at, n } into one Float32Array). Answers every set's
// positions at each frame `keep` asks for, and the steps' time.
import { PointWorld } from '../../src/geometry/cloth/avbd/world.js';
import { SDF_HOST } from '../../src/geometry/cloth/sdf-host.js';

/** A scene played a step at a time: next() makes the calls up to and through the next step, false once all are made. */
export function storeScene(scene, data, store = null) {
  const world = new PointWorld({ ...scene.options, colliders: SDF_HOST }), ids = [];
  if (store) {
    world.gpu = store;
    store.load(world);
  }
  const isRun = (a) => a !== null && typeof a === 'object' && 'at' in a && 'n' in a;
  const value = (a) => {
    if (!isRun(a)) return a;
    if (a.at + a.n > data.length) throw new Error(`a call's numbers (${a.at} + ${a.n}) run past the scene's ${data.length}: its .json and .bin were taken apart`);
    return data.subarray(a.at, a.at + a.n);
  };
  // (a set's fields may be runs too)
  const arg = (a) => (a !== null && typeof a === 'object' && !Array.isArray(a) && !isRun(a) ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, value(v)])) : value(a));
  let at = 0;
  const played = {
    world,
    ms: 0,
    steps: 0,
    positions: () => ids.filter((id) => world.sets.has(id)).map((id) => Float32Array.from(world.positions(id))),
    next() {
      for (; at < scene.calls.length; at++) {
        const [name, ...args] = scene.calls[at];
        if (name === 'prepare') {
          world.prepare(() => true);
          continue;
        }
        if (name !== 'step') {
          const id = world[name](...args.map(arg));
          if (name === 'add') ids.push(id);
          continue;
        }
        const start = performance.now();
        world.step(args[0]);
        played.ms += performance.now() - start;
        played.steps++;
        at++;
        return true;
      }
      return false;
    },
  };
  return played;
}

/** A whole scene played: every set's positions at each frame `keep` asks for, and the steps' time. */
export function replayStore(scene, data, store = null, keep = () => true) {
  const played = storeScene(scene, data, store), frames = [];
  while (played.next()) {
    if (!keep(played.steps - 1)) continue;
    store?.sync(played.world);
    frames.push(played.positions());
  }
  store?.sync(played.world);
  return { frames, ms: played.ms, steps: played.steps, last: played.positions() };
}
