<script setup>
// A Graph Editor Time Warp lane, over the curves: a warp (the Clip's, in content time, or a node's input, in its own s)
// as a small graph of its own on the shared time axis, how slowly each moment plays up its height (1× normal at the middle, a dashed guide; 2× half speed
// above, ½× double below), its keys as diamonds, the playhead. Dim with no warp. Its keys edit as time-warp.ui.js says.
import { computed, useTemplateRef } from 'vue';
import { token, useCanvas } from '@/timeline/canvas.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { clipEditor, clipView } from './editor.js';
import { LANE, activeLane, laneKeys, laneSpan, laneX, laneY, warpEdit } from './time-warp.ui.js';
import { scaleAt } from './time-warp.js';

const props = defineProps({ lane: { type: Object, required: true } });
const canvas = useTemplateRef('canvas');
const keysShown = () => laneKeys(props.lane), active = () => activeLane()?.id === props.lane.id;
const TIP = computed(() => (props.lane.clip ? CLIP_TIP : { label: props.lane.label, description: `${props.lane.about}. I keys it at the playhead, a drag moves a key, S scales` }));
const CLIP_TIP = { label: 'Time Warp', description: 'How slowly each moment of the Clip plays, in the time it is kept in: 1× normal, 2× half speed, ½× double. Played time differs where it is not 1×: View > Warped Time shows it. I keys it at the playhead, a drag moves a key, S scales, right click for Apply' };

function draw(ctx, { width, height }) {
  const keys = keysShown(), span = laneSpan(keys), y = (v) => laneY(v, height, span), on = keys.length > 0;
  ctx.fillStyle = token('--region-side'); ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = token('--outline'); ctx.fillRect(0, height - 1, width, 1);
  ctx.textAlign = 'left'; ctx.font = '10px sans-serif';
  for (const [v, label] of [[2, '2×'], [1, '1×'], [0.5, '½×']]) {
    const gy = Math.round(y(v)) + 0.5;
    ctx.strokeStyle = token('--view-grid'); ctx.setLineDash(v === 1 ? [4, 3] : []); ctx.globalAlpha = v === 1 ? 1 : 0.5;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(width, gy); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.fillStyle = token('--muted-foreground'); ctx.fillText(label, 3, gy - 2);
  }
  if (on) {
    ctx.strokeStyle = token('--select'); ctx.lineWidth = 1.5; ctx.beginPath();
    for (let x = 0; x <= width; x += 2) ctx[x ? 'lineTo' : 'moveTo'](x, y(scaleAt(keys, (x - clipView.x) / clipView.zoom)));
    ctx.stroke(); ctx.lineWidth = 1;
    keys.forEach((k, i) => {
      const kx = laneX(k.t), ky = y(k.v), sel = active() && warpEdit.selected.includes(i);
      ctx.fillStyle = token(sel ? '--vertex-select' : '--text-hi');
      ctx.beginPath(); ctx.moveTo(kx, ky - 5); ctx.lineTo(kx + 5, ky); ctx.lineTo(kx, ky + 5); ctx.lineTo(kx - 5, ky); ctx.closePath(); ctx.fill();
    });
  } else {
    ctx.fillStyle = token('--muted-foreground'); ctx.fillText('No Time Warp: I keys it at the playhead', 28, height / 2 + 4);
  }
  ctx.fillStyle = token('--playhead'); ctx.fillRect(Math.round(laneX(clipEditor.time)) - 1, 0, 2, height);
}
useCanvas(canvas, draw, () => [keysShown(), warpEdit.selected, warpEdit.lane, clipView.x, clipView.zoom, clipEditor.time]);
</script>

<template>
  <div v-tip="TIP" :data-warp-lane="lane.id" data-keymap="Time Warp Lane" class="absolute inset-x-0 touch-none" :style="{ height: `${LANE}px` }" :class="!keysShown().length && 'opacity-70'">
    <canvas ref="canvas" class="size-full"></canvas>
  </div>
</template>
