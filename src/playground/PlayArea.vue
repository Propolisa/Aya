<script setup>
import { ui } from '@/ui/registry.js';
import { run } from '@/aya.js';
import { scene } from '../viewport/view.js';
import { free } from './free-view.js';
import { playing } from './character.js';
import PlayControls from '@/input/PlayControls.vue';
import ContextPrompt from '@/input/ContextPrompt.vue';
import ActionPrompt from '@/input/ActionPrompt.vue';
import WheelPrompt from '@/input/WheelPrompt.vue';
import ControlsOverlay from '@/input/ControlsOverlay.vue';
import HudReadouts from './HudReadouts.vue';
import WatchCard from '@/motion/WatchCard.vue';
import PoseComposition from './PoseComposition.vue';
import MoveSelection from './MoveSelection.vue';
import SheetLabels from './SheetLabels.vue';
import ReportMoment from '@/playtest/ReportMoment.vue';
import FloatingCard from '@/ui/panels/FloatingCard.vue';
import { Trophy } from '@lucide/vue';
import { current, scenarioOf } from '@/motion/watch.js';

// The Go To tool: a click on the view asks the playing Character to plan its way there. The IK Target tool: a
// click sets where the playing Character reaches to, at the point under it. Neither click reaches the view to capture
// the mouse, nor does any click in the Free view. Clicks on what floats over the view (its cards) are their own.
const pointAt = (e) => { const r = e.target.getBoundingClientRect(), hit = scene().pick(e.clientX - r.left, e.clientY - r.top, (m) => m.isPickable && m.isEnabled()); return hit?.hit ? hit.pickedPoint.asArray() : null; };
const TOOLS = {
  'builtin.go_to': (e) => { const at = pointAt(e); if (at) run('character.go_to', { at: [at[0], at[2]] }).catch(() => {}); },
  'builtin.ik_target': (e) => { const at = pointAt(e); if (at) run('character.reach_to', { at }).catch(() => {}); },
};
defineProps({ area: { type: String, default: '' }, sheet: { type: Object, required: true } });
function useTool(e) {
  const tool = TOOLS[ui.tools.view3d];
  if (e.button !== 0 || e.target.id !== 'view' || !(tool || free.on)) return;
  e.stopPropagation();
  tool?.(e);
}
</script>

<template>
  <!-- (the report floats over the view's corner, and on a narrow screen sits below it, the view shrinking to make room) -->
  <div class="play-column">
  <div id="play" :data-tool="ui.tools.view3d" :data-character="playing.character || undefined" :data-free="free.on || undefined" @click.capture="useTool">
    <canvas id="view"></canvas>
    <SheetLabels :sheet />
    <PlayControls />
    <ContextPrompt :sheet />
    <ActionPrompt />
    <WheelPrompt />
    <ControlsOverlay />
    <HudReadouts />
    <FloatingCard v-if="current() && scenarioOf(current())" id="scenario" label="Scenario" :icon="Trophy" width="22rem" :dock="{ editor: 'view3d', category: 'Gym' }"><WatchCard /></FloatingCard>
    <PoseComposition :area />
    <MoveSelection />
    <div id="prompt" class="prompt"></div>
  </div>
  <ReportMoment />
  </div>
</template>

<style>
.play-column { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; }
#play { position: relative; width: 100%; flex: 1 1 0; min-height: 0; overflow: hidden; }
/* (under the menus and popovers, z-50 and up) */
#play.max, [data-area].max { position: fixed; inset: 0; z-index: 40; width: 100vw; height: 100dvh; }
#play.max { background: #000; }
#view { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
#play[data-tool='builtin.go_to'] #view, #play[data-tool='builtin.ik_target'] #view { cursor: crosshair; }
#play .prompt { position: absolute; left: 50%; bottom: 18%; transform: translateX(-50%); display: grid; gap: 3px; padding: 4px 12px; border-radius: 8px; background: rgba(0, 0, 0, 0.55); color: #fff; font-weight: 600; white-space: nowrap; }
#play .prompt .act { cursor: pointer; } #play .prompt .hint { position: static; padding: 0; background: none; font-weight: 400; }
#play .prompt:empty, #play[data-character] .prompt { display: none; }
#play .prompt kbd { font: inherit; padding: 0 6px; margin-right: 6px; border-radius: 4px; background: rgba(255, 255, 255, 0.2); }
</style>
