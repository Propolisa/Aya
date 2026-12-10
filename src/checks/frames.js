// What the checks read from a frame: a Gym recorder's frame (metrics.js) with its skeleton ({ names, parents }, shared by
// every frame of a track) as `skeleton`. Its time step, the root's speed, which foot points are down, whether the body is
// in the air, and the frames just before it.
export const CONTACT = 0.5, CONTACT_OFF = 0.3, SIDES = ['Left', 'Right'], FOOT = ['Toe', 'Ankle'];
// (HAND: m a wrist over a surface may be and still bear weight on it, as a hand planted on a ledge does)
export const HAND = [-0.05, 0.08];

export const dtOf = (f) => f.dt || 1 / 30;
export const moveLabel = (f) => (f?.move ? `${f.move.kind} ${f.move.clip}` : null);
export const percentile = (sorted, p) => sorted[Math.floor(sorted.length * p)];
export const round = (v, digits) => +v.toFixed(digits);
export const sum = (list, of = (x) => x) => list.reduce((a, x) => a + of(x), 0);
export const mean = (list) => sum(list) / (list.length || 1);

// the joints the checks read, by index, found once per skeleton
const known = new WeakMap();
export function anatomy(skeleton) {
  if (!known.has(skeleton)) {
    const at = (n) => skeleton.names.indexOf(n);
    known.set(skeleton, { hips: Math.max(0, at('Hips')), feet: SIDES.map((s) => FOOT.map((p) => at(`${s}${p}`))), wrists: SIDES.map((s) => at(`${s}Wrist`)) });
  }
  return known.get(skeleton);
}

// a foot's points (indices into FOOT) down in a frame: a foot is down when any is, as far as the frame knows its points
export const downPoints = (f, side) => FOOT.flatMap((p, k) => ((f.contact?.[`${side}${p}`] ?? 0) >= CONTACT ? [k] : []));
// whether a wrist (its height over the surface under it) rests on that surface
export const planted = (height) => height > HAND[0] && height < HAND[1];
// no foot point down (every one the frame knows under CONTACT_OFF, or over it where `bears(side, point)` has it bear
// nothing) and no hand planted on a surface
// and no hand planted on a surface (as `handed` reads it, else by its wrist's height over the surface under it)
export function airborne(f, bears = () => true, handed = null) {
  const feet = SIDES.flatMap((side) => FOOT.flatMap((p) => (f.contact?.[`${side}${p}`] === undefined ? [] : [[side, p, f.contact[`${side}${p}`]]])));
  return feet.length > 0 && feet.every(([side, p, v]) => v < CONTACT_OFF || !bears(side, p)) && !(handed ? handed(f) : (f.hands ?? []).some(planted));
}

// the root's horizontal speed into a frame from the one before (m/s)
export const speedOf = (f, prev) => Math.hypot(f.at[0] - prev.at[0], f.at[2] - prev.at[2]) / dtOf(f);

// The last `n` frames up to this one, oldest first, kept while frames come in order (each one's prev the frame before).
// null stands before a track's first frame; out of order, the history starts again from prev.
export function recent(n) {
  let kept = [];
  return (frame, prev) => {
    if (kept.at(-1) === frame) return kept;
    if (!(prev && kept.at(-1) === prev)) kept = [prev];
    kept.push(frame);
    if (kept.length > n) kept.shift();
    return kept;
  };
}
// the root's speed into each frame kept (null where unknown); a track's first frame, with none before it, keeps the next's
export function speedsOf(kept) {
  const v = kept.map((f, k) => (f && kept[k - 1] ? speedOf(f, kept[k - 1]) : null));
  return v.map((s, k) => (kept[k] && kept[k - 1] === null ? v[k + 1] ?? null : s));
}
