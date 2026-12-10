// The actions a built model offers its rules (the Action picker's list): each move action with its moves, where each
// comes from, and a few spread over them, the most typical first (the medoid in the latent space); and what a rule
// asks of a model that it lacks.
import { KIND, INDEX, sourcesOf } from './model.js';

const FEW = 4;
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

// `count` moves spread over them: the medoid, then each the farthest from those taken
export function spread(moves, count = FEW) {
  if (!moves.length) return [];
  const medoid = moves.reduce((best, m) => { const sum = moves.reduce((s, o) => s + distance(m.point, o.point), 0); return sum < best.sum ? { m, sum } : best; }, { m: null, sum: Infinity }).m;
  const taken = [medoid];
  while (taken.length < Math.min(count, moves.length)) {
    const nearest = (m) => Math.min(...taken.map((t) => distance(m.point, t.point)));
    taken.push(moves.filter((m) => !taken.includes(m)).reduce((far, m) => (nearest(m) > nearest(far) ? m : far)));
  }
  return taken;
}

// a model file's ({ header, arrays }, model.js readModel) move actions: { id, axes, moves: [{ atom, id, clip, key, span, point }], typical }
export function actionsOf({ header, arrays }) {
  const index = arrays[header.atoms.index], latent = arrays[header.latent.buffer], dims = header.latent.dims, source = sourcesOf(header, arrays);
  return header.actions
    .map((a) => ({ id: a.id, axes: a.axes, moves: a.atoms.filter((i) => index[INDEX * i] === KIND.move).map((atom) => ({ atom, ...source(atom), point: Array.from(latent.subarray(atom * dims, atom * dims + dims)) })) }))
    .filter((a) => a.moves.length).map((a) => ({ ...a, typical: spread(a.moves) }));
}

// the moves a rule may play: those it pins, else every move of its action
export const pinnedMoves = (moves, pins = []) => (pins.length ? moves.filter((m) => pins.includes(m.id)) : moves);

// what a rule ({ action, moves }) asks that the model's actions lack, as a warning; '' when it has it all
export function missingOf(actions, { action, moves = [] }) {
  if (!action || action === 'none') return '';
  const found = actions.find((a) => a.id === action);
  if (!found) return `The model has no ${action} action: this rule plays no move`;
  const lost = moves.filter((id) => !found.moves.some((m) => m.id === id)).length;
  return lost ? `${lost} of its ${moves.length} pinned moves are not in the model's ${action}${lost === moves.length ? ': this rule plays no move' : ''}` : '';
}
