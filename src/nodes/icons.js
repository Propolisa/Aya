// Lucide icons by name ("hash", "move-up-right"), as socket types name theirs: the built-in types' at hand, any other
// (a project's own type's) loaded once with the rest of the set
import { markRaw, shallowReactive } from 'vue';
import { AudioWaveform, Box, Boxes, CircleDot, CircleQuestionMark, ClockArrowUp, File, Footprints, Gamepad2, GitBranch, Hash, List, ListOrdered, LocateFixed, MoveUpRight, Orbit, Package, PersonStanding,
  Rotate3d, Route, Shapes, Sigma, Spline, ToggleLeft, Type, Zap } from '@lucide/vue';

const AT_HAND = { 'audio-waveform': AudioWaveform, box: Box, boxes: Boxes, 'circle-dot': CircleDot, 'circle-question-mark': CircleQuestionMark, 'clock-arrow-up': ClockArrowUp, file: File, footprints: Footprints,
  'gamepad-2': Gamepad2, 'git-branch': GitBranch, hash: Hash, list: List, 'list-ordered': ListOrdered, 'locate-fixed': LocateFixed, 'move-up-right': MoveUpRight, orbit: Orbit, package: Package,
  'person-standing': PersonStanding, 'rotate-3d': Rotate3d, route: Route, shapes: Shapes, sigma: Sigma, spline: Spline, 'toggle-left': ToggleLeft, type: Type, zap: Zap };
const loaded = shallowReactive({});
let all = null;
const pascal = (name) => name.replace(/(^|-)(\w)/g, (_, dash, c) => c.toUpperCase());
export function iconNamed(name) {
  if (AT_HAND[name]) return AT_HAND[name];
  if (!(name in loaded)) {
    loaded[name] = null;
    (all ??= import('@lucide/vue/dist/esm/icons/index.mjs')).then((set) => { loaded[name] = markRaw(set[pascal(name)] ?? Shapes); });
  }
  return loaded[name];
}
