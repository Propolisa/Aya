// A move's labels as selection reads them, cut from its clip's obstacle labels (src/corpus/obstacles/moves.mjs) at build:
// the clip's measured quality, how sure the labels are of the move, its load-bearing contacts in the move's own time
// (s), and the contact states it starts and ends in (ground, top, hang, wall), so moves chain by data, not by kind.
// (s a contact must reach a move's end within to set its state; m a move rises to end on a top; the least confidence a
// rule may pick, src/corpus/obstacles ELIGIBLE)
const NEAR = 0.1, TOP = 0.45, ELIGIBLE = 0.6;
export const STATES = ['ground', 'top', 'hang', 'wall'];

// the state the contacts held at t make: hands on an edge with no foot down hang, a foot on a wall runs it, else the
// feet stand where the move has risen to
export function stateAt(contacts, t, rise = 0) {
  const on = contacts.filter((c) => c.from <= t + NEAR && c.to >= t - NEAR), feet = on.filter((c) => c.limb.endsWith('foot'));
  if (on.some((c) => c.surface === 'edge') && !feet.some((c) => c.surface !== 'wall')) return 'hang';
  if (feet.length && feet.every((c) => c.surface === 'wall')) return 'wall';
  return rise > TOP ? 'top' : 'ground';
}
// a move's states, [start, end], from its labels, else its kind (a hang the jump to an edge, a climb-up from it), else its rise
const KIND_STATES = { hang: ['ground', 'hang'], 'climb-up': ['hang', 'top'] };
export const statesOf = (m) => m.labels?.states ?? KIND_STATES[m.kind] ?? ['ground', stateAt([], 0, m.rise)];
export const endsHanging = (m) => statesOf(m)[1] === 'hang', startsHanging = (m) => statesOf(m)[0] === 'hang';

// a move's labels from its clip's ({ quality, confidence, contacts: [[limb, from, to, surface]], moves: [[kind, from,
// to, height, confidence, eligible]], boxes: [[from, to, height, depth]], flights: [[from, to, fall, reach]] }, s in the
// clip) over the span it was cut from
export function moveLabels(clip, [from, to], rise) {
  const overlap = ([a, b]) => Math.min(b, to) - Math.max(a, from);
  const contacts = clip.contacts.filter(([, a, b]) => overlap([a, b]) >= 0).map(([limb, a, b, surface]) => ({ limb, from: round(Math.max(0, a - from)), to: round(Math.min(to, b) - from), surface }));
  const named = clip.moves.filter(([, a, b]) => overlap([a, b]) > 0).sort((p, q) => overlap(q.slice(1)) - overlap(p.slice(1)))[0];
  const confidence = named?.[4] ?? clip.confidence;
  const fit = fitOf(clip, overlap);
  return { quality: clip.quality, confidence, eligible: named ? named[5] : confidence >= ELIGIBLE, ...(named && { kind: named[0] }), contacts,
    states: [stateAt(contacts, 0), stateAt(contacts, to - from, rise)], ...(fit && { fit }) };
}
// the obstacle a move fits, as its clip's labels have it over the move's span: the box it meets most (its height over
// the ground and its depth, m) and its longest flight (how far it falls and reaches, m); null with neither
function fitOf({ boxes = [], flights = [] }, overlap) {
  const most = (rows) => rows.filter(([a, b]) => overlap([a, b]) >= 0).sort((p, q) => overlap(q) - overlap(p))[0];
  const box = most(boxes), flight = most(flights);
  return box || flight ? { ...(box && { height: box[2], depth: box[3] }), ...(flight && { fall: flight[2], gap: flight[3] }) } : null;
}
const round = (v) => +v.toFixed(3);
