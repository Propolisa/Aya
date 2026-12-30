// The 3D Viewport's capabilities, started on each of its instances (viewport/instances.js): Play's and every Clip
// viewport's draw and edit the same way.
import { startOverlays } from './overlays.js';
import { startNodeOverlays } from '../viewport/node-overlays.js';
import { startOnionSkins } from './onion.js';
import { startMotionCurves } from '../clips/paths.js';
import { startComposition } from './composition.js';
import { startPoseMode } from '../clips/pose-mode.js';
import { startPoseSelect } from '../clips/pose-select.js';
import '../clips/influence-paint.js';
import { startWeightPaint } from '../viewport/weight-paint.js';
import { startBackgroundImages } from './background-images.js';

export function startCapabilities(view) {
  for (const start of [startOverlays, startNodeOverlays, startOnionSkins, startMotionCurves, startComposition, startPoseMode, startPoseSelect, startWeightPaint, startBackgroundImages]) start(view);
}
