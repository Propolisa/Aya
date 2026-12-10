// Chains of moves through contact states, as climbing planners search stances (Naderi et al. 2017): each move is an
// edge from the state it starts in to the one it ends in (labels.js states), rising as far as it rises, so a face too
// high for one move is reached by moves in turn: a step up then a climb, a jump to a hang then a climb up from it.
import { statesOf } from './labels.js';

// (most moves a chain takes; m a chain's rise may miss a height by, as the warp bends a move that far)
const LONGEST = 3, REACH = 0.1;

// each state's moves out of it: { from, to, rise, move }
export function edgesOf(moves) {
  const out = new Map();
  for (const move of moves) { const [from, to] = statesOf(move); if (from === to && to === 'ground') continue; (out.get(from) ?? out.set(from, []).get(from)).push({ from, to, rise: move.rise, move }); }
  return out;
}

// the least-move chain from `from` that ends on a top `height` m up, within REACH of the rises it sums: its moves, or
// null; breadth first, so the first found is the shortest, ties to the move listed first
export function chainTo(edges, height, from = 'ground') {
  let frontier = [{ state: from, rise: 0, moves: [] }];
  for (let depth = 0; depth < LONGEST && frontier.length; depth++) {
    const next = [];
    for (const at of frontier) for (const e of edges.get(at.state) ?? []) {
      const step = { state: e.to, rise: at.rise + e.rise, moves: [...at.moves, e.move] };
      if (e.to === 'top' && Math.abs(height - step.rise) <= REACH) return step.moves;
      if (e.to !== 'top' && step.rise < height) next.push(step);
    }
    frontier = next;
  }
  return null;
}

// the highest top a chain reaches from the ground: the most of its rises over every chain
export function highestChained(edges, from = 'ground') {
  let best = -Infinity, frontier = [{ state: from, rise: 0 }];
  for (let depth = 0; depth < LONGEST && frontier.length; depth++) {
    const next = [];
    for (const at of frontier) for (const e of edges.get(at.state) ?? []) (e.to === 'top' ? (best = Math.max(best, at.rise + e.rise)) : next.push({ state: e.to, rise: at.rise + e.rise }));
    frontier = next;
  }
  return best;
}
