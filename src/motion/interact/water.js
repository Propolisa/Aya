// Water (markup tagged water: a flat surface over a bed): the body wades in from the least depth of the height range
// and is carried at its most, its support never further under the surface (chest
// deep; swimming once there are motions for it).
import { defineSituation } from '../situations.js';

// the water over the ground at the body, its surface's height
function waterAt(s, world, far) {
  const [x, , z] = s.at, bed = world.ground(x, z);
  const water = (world.markup?.([x, bed, z], far) ?? []).find((m) => m.tags.includes('water') && m.centre && Math.hypot(x - m.centre[0], z - m.centre[2]) <= m.size[0] / 2);
  return water && { level: water.centre[1], depth: water.centre[1] - bed };
}

defineSituation({
  kind: 'water', label: 'Water', describe: 'Water at the body at least as deep as the height range\'s least; it is carried at its most',
  find(s, rule, world) { const w = world && waterAt(s, world, rule.height[1] + 3); return w && w.depth >= rule.height[0] ? w : null; },
  cost: () => 0,
  floor: (w, rule) => w.level - rule.height[1],
});
