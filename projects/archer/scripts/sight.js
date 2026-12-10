// The sight shared by the bow and the throw: the arc what is let go now would fly, grown out of the hand as far as
// `shown` (0 to 1), and a reticle where it lands, the same size on screen however far it is.
import { add, length, scale, sub, turnFromTo } from 'aya';

const RETICLE = 0.12, ON_SCREEN = 0.04, GOLD = '#ffd257';

export function sight({ arc, hit, at, normal }, shown, view) {
  if (!arc?.length || shown <= 0) return [];
  const end = Math.max(1, Math.round(shown * (arc.length - 1)));
  const props = [{ asset: 'line', points: arc.map((p, i) => arc[Math.min(i, end)]), colour: GOLD }];
  if (hit) props.push({ asset: 'torus', at: add(at, scale(normal, 0.01)), rotation: turnFromTo([0, 1, 0], normal), scale: Array(3).fill(shown * Math.max(RETICLE, length(sub(at, view?.from ?? at)) * ON_SCREEN)), colour: GOLD });
  return props;
}
