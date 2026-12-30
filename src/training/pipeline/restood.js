// What a pinned export kept from before compile version 7, put as that version has it: each set's people standing as Aya
// stands (corpus/retarget.js uprightOf). The turns are fixed ones, so no clip is read again.
import { qmul, qconj, qexp, qlog, unwrapped } from '../../corpus/analysis.js';
import { RETARGETED, uprightOf } from '../../corpus/retarget.js';

const AT = 48; // (phases a cycle is read at, above twice its harmonics)
const about = (angle = 0) => qexp([angle, 0, 0]);

// a set's turner: poses in time order, their channels turned but for the bones the clip did not measure, each rotation
// unwrapped from the pose before
function turnerOf(set, { names, parents, meanQ }) {
  const by = uprightOf(set), turned = names.map((name, b) => ({ r: 4 + 3 * b, before: qmul(qconj(meanQ[b]), qmul(about(-(by[names[parents[b]]] ?? 0)), meanQ[b])), after: about(by[name]), moves: by[name] !== undefined || by[names[parents[b]]] !== undefined })).filter((t) => t.moves);
  return (poses, unmeasured = []) => {
    const out = poses.map((x) => Float32Array.from(x));
    for (const { r, before, after } of turned) if (!unmeasured.includes(r)) out.forEach((x, i) => x.set(unwrapped(qlog(qmul(before, qmul(qexp([x[r], x[r + 1], x[r + 2]]), after))), i && out[i - 1].subarray(r, r + 3)), r));
    return out;
  };
}

function cycleTurned(cycle, turn) {
  const { mean, re, im } = cycle, wave = (k, i) => 2 * Math.PI * (k + 1) * i / AT;
  const poses = turn(Array.from({ length: AT }, (_, i) => mean.map((m, c) => re.reduce((a, r, k) => a + r[c] * Math.cos(wave(k, i)) - im[k][c] * Math.sin(wave(k, i)), m))));
  const fit = (weight) => Float32Array.from(mean, (_, c) => poses.reduce((a, p, i) => a + p[c] * weight(i), 0) / AT);
  return { ...cycle, mean: fit(() => 1), re: re.map((_, k) => fit((i) => 2 * Math.cos(wave(k, i)))), im: im.map((_, k) => fit((i) => -2 * Math.sin(wave(k, i)))) };
}

export function restood(value, skeleton) {
  const setOf = new Map(value.clips.map((c) => [c.name, c.set])), turners = new Map([...RETARGETED].map((set) => [set, turnerOf(set, skeleton)]));
  const each = (list, turned) => list.map((x) => { const turn = turners.get(setOf.get(x.clip)); return turn ? turned(x, turn) : x; });
  const turned = { parts: cycleTurned, sequences: cycleTurned, events: (e, turn) => ({ ...e, curves: turn(e.curves, e.unmeasured) }) };
  return { ...value, ...Object.fromEntries(Object.keys(turned).filter((k) => value[k]).map((k) => [k, each(value[k], turned[k])])) };
}
