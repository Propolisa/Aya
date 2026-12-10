<script setup>
// The Atlas's main region: the map in Babylon (scene.js), drawn only when something it shows changes, with the 2D overlay
// (overlay.js), the view's text info and the legend over it, as Blender writes a view's info. Hovering a point names its
// clip. The active tool's keymap acts first here (atlas.ui.js).
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useResizeObserver } from '@vueuse/core';
import { LABEL } from '@/motions/clips.js';
import { tip } from '@/ui/panels/tooltip.js';
import { state } from '@/aya.js';
import { atlas, cursor, display, groups, loadFirstMap, regions, selectedClips, shown, status, SERIES } from './atlas.js';
import { RADIUS, camera, clipAt, frameAll, nearestPoint, screen, toScreen, worldAt } from './view.js';
import { drawOverlay } from './overlay.js';
import { createScene, tokenColour } from './scene.js';
import { TOOL_KEYMAPS } from './tools.js';

const el = useTemplateRef('el'), over = useTemplateRef('over'), hover = ref(-1);
let scene = null, pending = 0, ring = null;
const render = () => { pending ||= requestAnimationFrame(() => {
  pending = 0; if (!scene || !shown.value) return;
  const start = performance.now(), ready = scene.render({ points: display.points, any: selectedClips.value.includes(1), ring });
  drawOverlay(over.value, hover.value);
  screen.ms = performance.now() - start;
  if (!ready) render();
}); };

// each point's colour by its group; the selected points again, on top
const series = () => [...Array.from({ length: SERIES }, (_, g) => tokenColour(`series-${g + 1}`)), tokenColour('series-other')];
let tints = null;
function colourPoints() {
  const pts = shown.value, of = groups.value.of, colours = series();
  tints = new Float32Array(4 * pts.clip.length);
  for (let i = 0; i < pts.clip.length; i++) tints.set(colours[of[pts.clip[i]]], 4 * i);
  scene.setPoints(pts.at, tints);
}
function showSelected() {
  const pts = shown.value, flags = selectedClips.value, picked = pts.clip.reduce((n, c) => n + flags[c], 0), at = new Float32Array(3 * picked), tint = new Float32Array(4 * picked);
  for (let i = 0, k = 0; i < pts.clip.length; i++) if (flags[pts.clip[i]]) { at.set(pts.at.subarray(3 * i, 3 * i + 3), 3 * k); tint.set(tints.subarray(4 * i, 4 * i + 4), 4 * k++); }
  scene.setSelected(at, tint);
}
function paint() {
  ring = tokenColour('text-hi'); scene.setBackground(tokenColour('view-back'));
  scene.setGrid({ grid: tokenColour('view-grid'), x: tokenColour('axis-x'), y: tokenColour('axis-y'), z: tokenColour('axis-z') }, display.axes[2] < 0);
}
const refresh = () => { if (scene && shown.value) { paint(); colourPoints(); showSelected(); render(); } };

watch([shown, groups], refresh);
watch(selectedClips, () => { if (scene && tints) { showSelected(); render(); } });
watch([camera, regions, hover, cursor, () => display.points], render, { deep: true });
watch(() => atlas.value?.source, (now) => { if (now) frameAll(); });
useResizeObserver(el, () => { scene?.resize(); Object.assign(screen, { width: el.value.clientWidth, height: el.value.clientHeight }); render(); });
const theme = new MutationObserver(refresh);

function showTip(i) {
  const at = i >= 0 && toScreen(worldAt(i));
  if (!at) { tip.value = null; return; }
  const clip = clipAt(i), set = LABEL[clip.set] ?? clip.set, r = el.value.getBoundingClientRect(), R = RADIUS[display.points];
  tip.value = { label: clip.name, description: clip.style === set ? set : `${set} · ${clip.style}`, rect: { left: r.left + at[0] - R, right: r.left + at[0] + R, top: r.top + at[1] - R, bottom: r.top + at[1] + R } };
}
const move = (e) => { if (e.buttons) return; const i = nearestPoint(e.clientX, e.clientY); if (i !== hover.value) { hover.value = i; showTip(i); } };
const leave = () => { hover.value = -1; tip.value = null; };

onMounted(async () => {
  Object.assign(screen, { el: el.value, width: el.value.clientWidth, height: el.value.clientHeight });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-scheme'] });
  const B = await import('babylonjs');
  scene = createScene(el.value, B.default ?? B);
  if (atlas.value) { frameAll(); refresh(); } else if (!status.value) loadFirstMap(Object.keys(state.value.pipelines ?? {}));
});
onBeforeUnmount(() => { screen.el = null; theme.disconnect(); cancelAnimationFrame(pending); leave(); scene?.dispose(); scene = null; tints = null; });

const counts = computed(() => atlas.value && { atoms: shown.value.atoms, clips: groups.value.legend.reduce((a, g) => a + g.count, 0), selected: selectedClips.value.reduce((a, f) => a + f, 0) });
const swatch = (s) => ({ background: `var(--${s < SERIES ? `series-${s + 1}` : 'series-other'})` });
</script>

<template>
  <div class="bl-ui relative size-full overflow-hidden bg-view-back">
    <canvas ref="el" data-atlas data-select="atlas" :data-keymap="TOOL_KEYMAPS[display.tool]" class="block size-full touch-none outline-none" @pointermove="move" @pointerleave="leave" @pointerdown="leave"></canvas>
    <canvas ref="over" class="pointer-events-none absolute inset-0 size-full text-ui-sm"></canvas>
    <div class="pointer-events-none absolute top-1.5 left-2 flex flex-col text-ui-sm text-foreground/80 tabular-nums [text-shadow:0_1px_2px_var(--window)]">
      <template v-if="counts">
        <span>{{ camera.ortho ? 'Orthographic' : 'Perspective' }} · {{ atlas.name }}<template v-if="atlas.explained">, {{ Math.round(atlas.explained * 100) }}% of the spread</template></span>
        <span>{{ counts.atoms }} atoms of {{ counts.clips }} clips<template v-if="counts.selected">, {{ counts.selected }} selected</template></span>
      </template>
      <span v-if="status">{{ status }}</span>
    </div>
    <ul v-if="atlas" class="pointer-events-none absolute bottom-1.5 left-2 m-0 flex max-w-[70%] flex-wrap gap-x-3 gap-y-0.5 rounded-widget bg-view-back/80 px-1.5 py-1 text-ui-sm text-muted-foreground">
      <li v-for="g in groups.legend" :key="g.name" class="flex items-center gap-1"><span class="size-2 rounded-full" :style="swatch(g.series)"></span>{{ g.name }} <span class="tabular-nums opacity-70">{{ g.count }}</span></li>
    </ul>
  </div>
</template>
