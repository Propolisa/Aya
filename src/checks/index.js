// Every quality check, registered as its module loads, and the sets of them that come ready to use.
import './speed.js';
import './snap.js';
import './accel.js';
import './jerk.js';
import './kept.js';
import './float.js';
import './slide.js';
import './stride.js';
import './intersect.js';
import './self.js';
import './control.js';
import './plausibility.js';
import './source.js';
import './profile.js';

import { checks } from './registry.js';

export { checks, evaluator } from './registry.js';
export { series, judge } from './reading.js';

// the checks registered later that ask the Gym to judge them too (gym: true), as a script's check does
export const judgedToo = () => [...checks.values()].filter((c) => c.gym).map((c) => ({ id: c.id }));
// what the Gym and realism judge a run by, in the order its problems read; `limits` as a gym keeps them
export const LIMITS = { snap: 4, accel: 12, jerk: 3000, hesitation: 0.8, skate: 0.25, intersect: 0.05 };
export const realism = (limits = LIMITS) => [
  { id: 'snap', settings: { ratio: limits.snap } }, { id: 'accel', settings: { limit: limits.accel } }, { id: 'jerk', settings: { limit: limits.jerk ?? LIMITS.jerk } }, { id: 'kept', settings: { limit: limits.hesitation } },
  { id: 'float' }, { id: 'slide', settings: { limit: limits.skate } }, { id: 'stride' }, { id: 'intersect', settings: { limit: limits.intersect ?? LIMITS.intersect } },
];
// what a live character shows by default: each check with its own settings
export const LIVE = ['speed', 'accel', 'slide', 'intersect'].map((id) => ({ id }));
