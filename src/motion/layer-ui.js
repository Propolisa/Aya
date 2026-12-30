// The layer panels' view state and icons: which panels are open, kept per stack and layer name as Blender keeps a
// modifier's expanded state, and each kind's icon.
import { computed, reactive } from 'vue';
import { Accessibility, ArrowLeftRight, Boxes, BrickWall, Camera, Compass, Copy, Eye, FileCode, FlipHorizontal2, Footprints, Hand, Layers, Mountain, Palette, PersonStanding, Rotate3d, Scale, Spline, Waves, Wind } from '@lucide/vue';
import { layerKinds } from './stages.js';

const ICONS = {
  style: Palette, reach: Hand, hands: Hand, 'push-out': BrickWall, balance: Scale, 'two-bone-ik': Accessibility, 'chain-ik': Spline, 'foot-placement': Footprints, 'look-at': Eye,
  'stride-warp': ArrowLeftRight, 'orientation-warp': Compass, 'slope-warp': Mountain, 'spring-bones': Waves, pose: PersonStanding, lean: Wind, 'copy-bone': Copy, mirror: FlipHorizontal2, 'transform-bone': Rotate3d, group: Boxes, mocap: Camera,
};
export const layerIcon = (kind) => ICONS[kind] ?? (layerKinds.get(kind)?.script ? FileCode : Layers);

const opened = reactive({});
const keyOf = (path, name) => `${path.replace(/\[\d+\]$/, '')}/${name}`;
export const layerOpen = (path, name) => computed({ get: () => opened[keyOf(path(), name())] ?? true, set: (v) => { opened[keyOf(path(), name())] = v; } });
