// The ranking of what to play next: which moments of which tracks (tracks.js) to try, learned from what really comes of them.
// Two networks put a situation and a moment of a track into one space, where how close they lie is how well that moment, played
// from that situation, does what is asked. The situation is the body's pose and where it is heading, how it moves and turns, and
// what is asked of it (asks.js), now and at moments ahead, a pose to be in then among it; the moment is the pose a track is
// entered at, the poses it goes on to and what it does in its medium. Both are told in the body's own frame, so a bank to the
// right from flat is one situation whichever way it faces.
//
// The moments are placed once, as the model is built, whatever tracks it holds; a choice places the situation and compares, so
// every moment of every track is ranked at once. The likeliest are then tried for a second, and what that shows and what the
// ranking expects past it, having learned from longer, decide together. Trained by tools/learn/rank.py on
// src/training/rank/label.mjs.
import { askTold, TIPS } from './asks.js';
import { qconj, qrot } from '../corpus/analysis.js';

// (s ahead a situation and a moment are told; places round a loop a track may be entered)
const HEADING = [0, 0.15, 0.35], GOING = [0, 0.2, 0.45, 0.8, 1.2], TAU = 2 * Math.PI, UP = [0, 1, 0];
export const MOMENTS = 16;

// a situation: track k.at playing, the body as it is (ask.state: how it lies, moves and turns) and what is asked of it
export function situationOf(tracks, k, ask) {
  const { state, phase } = ask, into = qconj(state.q), own = (v) => qrot(into, v), at = phase + k.lead, rate = tracks.rateOf(k.at, ask), T = tracks.period(k.at), places = tracks.tips(k.at, at);
  const body = { own, joint: (name) => places.slice(3 * TIPS.indexOf(name), 3 * TIPS.indexOf(name) + 3) };
  return Float32Array.from([...HEADING.flatMap((s) => tracks.tips(k.at, at + TAU * s * rate / T)), ...own(state.velocity), ...own(state.turning), ...own(UP), ...askTold(ask, body), ...(tracks.medium.asked?.(ask, own) ?? []), rate, T]);
}
// a moment: track j entered `phase` rad round its own loop
export function momentOf(tracks, j, phase) {
  const T = tracks.period(j); return Float32Array.from([...GOING.flatMap((s) => tracks.tips(j, phase + TAU * s / T)), ...tracks.medium.told(j, phase), T]);
}

// every moment of every track placed once, for the model file: by atom and then moment, `dims` numbers and the moment's own
// bias, int8 on a scale each. `net`: the moments' tower (learned/networks.js), whose inputs are momentOf's
export function placesOf(tracks, net, atoms, count) {
  const width = net.outputs, all = new Float32Array(count * MOMENTS * width);
  for (const j of tracks.cycles) for (let m = 0; m < MOMENTS; m++) all.set(net.run(momentOf(tracks, j, TAU * m / MOMENTS), new Float32Array(width)), (atoms[j] * MOMENTS + m) * width);
  const scales = Array.from({ length: width }, (_, e) => { let most = 0; for (let i = e; i < all.length; i += width) most = Math.max(most, Math.abs(all[i])); return most / 127 || 1; });
  return { places: Int8Array.from(all, (v, i) => Math.round(v / scales[i % width])), scales };
}
// the `most` best tracks for a situation, each at its best moment: [{ j, phase, score }], the best first; `play`: those
// that may, by cycle
export function rankerOf({ net, places, scales, atoms }, play) {
  const width = scales.length, q = new Float32Array(width);
  return (query, most, but) => {
    net.run(query, q); for (let e = 0; e < width; e++) q[e] = (e < width - 1 ? q[e] : 1) * scales[e];
    const best = [];
    for (const j of play) {
      if (j === but) continue;
      let top = -Infinity, moment = 0, at = atoms[j] * MOMENTS * width;
      for (let m = 0; m < MOMENTS; m++, at += width) { let s = 0; for (let e = 0; e < width; e++) s += q[e] * places[at + e]; if (s > top) { top = s; moment = m; } }
      if (best.length === most && top <= best[most - 1].score) continue;
      let i = best.length; while (i && best[i - 1].score < top) i--;
      best.splice(i, 0, { j, phase: TAU * moment / MOMENTS, score: top }); if (best.length > most) best.pop();
    }
    return best;
  };
}
