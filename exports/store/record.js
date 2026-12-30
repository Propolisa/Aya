// A store scene recorded: every call a PointWorld is given, its typed arrays and long number lists kept as runs of one
// Float64Array, as exactly as the host gave them, so a scene is small JSON and a binary of its numbers (replay.js plays
// it). Runs in Node and in a page.
// (prepare is recorded as one slice of the store made beside the one in use)
export const CALLS = ['setOrigin', 'add', 'remove', 'setTargets', 'setFrame', 'setTurn', 'setColliders', 'holdColliders', 'reset', 'setAsleep', 'setWind', 'setWater', 'setIterations', 'setStride', 'keepDrawn', 'prepare', 'step'];

/** A log of calls: push(name, args); scene() answers { options, calls } and data() the Float64Array of their runs. */
export function callLog(options) {
  const calls = [], runs = [];
  let n = 0;
  const kept = (a) => {
    // (a program's ops, a Set, kept as the list it spreads to)
    if (a instanceof Set) return [...a];
    if (!(ArrayBuffer.isView(a) || (Array.isArray(a) && a.length > 16 && a.every((v) => typeof v === 'number')))) return a;
    const run = Float64Array.from(a);
    runs.push(run);
    n += run.length;
    return { at: n - run.length, n: run.length };
  };
  const plain = (a) => (a && typeof a === 'object' && !ArrayBuffer.isView(a) && !Array.isArray(a) ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, kept(v)])) : kept(a));
  return {
    push: (name, args) => calls.push([name, ...args.map(plain)]),
    steps: () => calls.filter((c) => c[0] === 'step').length,
    scene: () => ({ options, calls: calls.slice() }),
    data: () => {
      const out = new Float64Array(n);
      let at = 0;
      for (const run of runs) { out.set(run, at); at += run.length; }
      return out;
    },
  };
}

/** Records a world's calls from now on. */
export function recorder(world, options) {
  const log = callLog(options);
  for (const name of CALLS) {
    const call = world[name].bind(world);
    world[name] = (...args) => { log.push(name, name === 'prepare' ? [] : args); return call(...args); };
  }
  return log;
}

/** Records every world of a class from its first call: a Map of world to its log, options read from the world. */
export function recordClass(PointWorld) {
  const logs = new Map();
  for (const name of CALLS) {
    const call = PointWorld.prototype[name];
    PointWorld.prototype[name] = function (...args) {
      if (!logs.has(this)) {
        const s = this.scalars;
        logs.set(this, callLog({ gravity: [s.gravityX, s.gravityY, s.gravityZ], iterations: this.iterations, alpha: s.alpha, gamma: s.gamma, betaLin: s.betaLin }));
      }
      logs.get(this).push(name, args);
      return call.apply(this, args);
    };
  }
  return logs;
}
