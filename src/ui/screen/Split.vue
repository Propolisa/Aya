<script setup>
import { computed, useTemplateRef } from 'vue';
import { useElementSize } from '@vueuse/core';
import { Pane, Splitpanes } from 'splitpanes';
import 'splitpanes/dist/splitpanes.css';
import { headerHeight, screen } from './screen.js';
import { prefs } from '@/ui/preferences/preferences.js';
import { openMenu } from '@/ui/menu.js';
import Area from './Area.vue';

const props = defineProps({ node: { type: Object, required: true } });
const panes = useTemplateRef('panes');
const { width, height } = useElementSize(panes);
// Blender keeps every area at least a header tall or wide.
const min = computed(() => {
  // (--header-h in px as laid out, at the scale and density set)
  void prefs.scale; void prefs.density;
  const header = headerHeight();
  const length = props.node.dir === 'row' ? width.value : height.value;
  return length ? Math.min(45, (100 * header) / length) : 5;
});
const resized = ({ panes: [first] }) => { props.node.size = first.size; };
// (a folded area's size asks for all or nothing; each pane keeps at least a header)
const first = computed(() => Math.max(min.value, Math.min(100 - min.value, props.node.size)));

const areaAt = (x, y) => document.elementsFromPoint(x, y).map((el) => el.closest('[data-area]')).find(Boolean)?.dataset.area;
// An edge's context menu (Area Options) for the areas on its two sides where it was clicked.
function edgeMenu(e) {
  const splitter = e.target.closest('.splitpanes__splitter');
  if (splitter?.parentElement !== e.currentTarget) return;
  e.preventDefault(); e.stopPropagation();
  const r = splitter.getBoundingClientRect(), off = 8;
  const areas = props.node.dir === 'row' ? [areaAt(r.left - off, e.clientY), areaAt(r.right + off, e.clientY)] : [areaAt(e.clientX, r.top - off), areaAt(e.clientX, r.bottom + off)];
  screen.edge = { areas, dir: props.node.dir };
  openMenu('SCREEN_MT_area_options', { x: e.clientX, y: e.clientY });
}
</script>

<template>
  <Area v-if="node.area" :id="node.area" :key="node.area" />
  <Splitpanes v-else ref="panes" class="screen-split" :horizontal="node.dir === 'column'" :push-other-panes="false" :maximize-panes="false" @resized="resized" @contextmenu="edgeMenu">
    <Pane :size="first" :min-size="min"><Split :node="node.children[0]" /></Pane>
    <Pane :size="100 - first" :min-size="min"><Split :node="node.children[1]" /></Pane>
  </Splitpanes>
</template>

<style>
.screen-split > .splitpanes__pane { transition: none !important; overflow: visible; }
.screen-split > .splitpanes__splitter { position: relative; z-index: 20; flex-shrink: 0; background: var(--window); }
.screen-split.splitpanes--vertical > .splitpanes__splitter { width: var(--gap-w); cursor: ew-resize; }
.screen-split.splitpanes--horizontal > .splitpanes__splitter { height: var(--gap-w); cursor: ns-resize; }
.screen-split > .splitpanes__splitter::before { content: ''; position: absolute; inset: calc(-1 * var(--edge)) 0; }
.screen-split.splitpanes--vertical > .splitpanes__splitter::before { inset: 0 calc(-1 * var(--edge)); }
.screen-split > .splitpanes__splitter:hover { background: var(--select); }
</style>
