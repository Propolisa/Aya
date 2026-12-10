// A World's answers to a scenario, recorded as asked and played back where that World cannot run (the generated C# on a
// scene's scenario): each query must come as it was asked, in turn, its numbers within SAME of the recorded (runtimes
// agree to compare.js's tolerances, not to the last bit), the log played again from its start once done.
const QUERIES = ['ground', 'surface', 'ray', 'frame', 'sweep', 'markup', 'overlap'], SAME = 1e-6;
const alike = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= SAME
  : a && b && typeof a === 'object' ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => alike(a[k], b[k])) : a === b);

// a World asked through, each query's name, arguments and answer kept in `log`
export function recording(world) {
  const log = [], asked = { ...world };
  for (const q of QUERIES) asked[q] = (...args) => { const answer = world[q](...args) ?? null; log.push([q, args, answer]); return answer; };
  return { world: asked, log };
}

// a World answering from a recording's log
export function recordedWorld(log) {
  let next = 0;
  const answer = (q) => (...args) => {
    const [name, was, answer] = log[next];
    if (name !== q || !alike(args, was)) throw new Error(`query ${next} asked out of turn: ${q} ${JSON.stringify(args)}, recorded ${name} ${JSON.stringify(was)}`);
    next = (next + 1) % log.length;
    return structuredClone(answer);
  };
  return { ...Object.fromEntries(QUERIES.map((q) => [q, answer(q)])), props: () => {} };
}
