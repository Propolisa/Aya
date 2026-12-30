// A body's mass: how much there is of it, one number of the Character (75 kg where it says none), and how it is spread over the bones, by which all that weighs a body weighs it.
/** kg, of a Character that does not say */
export const BODY_MASS = 75;
// (each segment's share, and how far along its bone its middle lies: de Leva 1996, from 115 living men and women scanned; the hands' and feet's bones whole)
const SHARES = { Hips: [0.112, 0], Chest: [0.082, 0.5], Chest2: [0.081, 0.5], Chest3: [0.08, 0.5], Chest4: [0.08, 0.3], Head: [0.069, 0], Shoulder: [0.027, 0.577], Elbow: [0.016, 0.457], Wrist: [0.006, 0], Hip: [0.142, 0.41], Knee: [0.043, 0.446], Ankle: [0.014, 0.5] };
/** a bone's share of the body and how far along it that lies, or null where it bears none */
export const shareOf = (name) => SHARES[name] ?? SHARES[name.replace(/^(Right|Left)/, '')] ?? null;
/** a skeleton's: each bone's `children`, its share of the whole (`mass`, all of them 1) and how far `along` toward its children that lies */
export function massModel({ names, parents }) {
  const own = names.map(shareOf), all = own.reduce((a, s) => a + (s ? s[0] : 0), 0);
  return { children: names.map((_, b) => parents.flatMap((p, c) => (p === b ? [c] : []))), mass: own.map((s) => (s ? s[0] / all : 0)), along: own.map((s) => (s ? s[1] : 0)) };
}
