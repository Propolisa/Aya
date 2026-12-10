<script setup>
import { computed, useTemplateRef, watchEffect } from 'vue';
import { ChevronLeft, ChevronRight, Minimize2, PanelLeft, PanelRight } from '@lucide/vue';
import { editors } from '@/ui/registry.js';
import { run } from '@/aya.js';
import { hosts, layout, ownerOf, regionState, regionsOf, singleIn } from './screen.js';
import { dragCorner } from './gestures.js';
import { openMenu } from '@/ui/menu.js';
import RedoPanel from '@/ui/panels/RedoPanel.vue';
import EditorType from './EditorType.vue';
import MenuButton from '@/ui/MenuButton.vue';
import Region from './Region.vue';

const props = defineProps({ id: { type: String, required: true }, full: Boolean });
const area = computed(() => layout.value.areas[props.id]);
const editor = computed(() => editors.get(area.value.editor));
const single = computed(() => singleIn(area.value));
const owns = computed(() => !single.value || ownerOf(editor.value.id) === props.id);
const has = (region) => !!regionsOf(area.value.editor)[region];
// (a further instance of a single editor, as a Clip's 3D Viewport, shows the menus that act on it alone)
const further = computed(() => !single.value && !!editor.value?.single);
const menus = computed(() => (further.value ? editor.value.instanceMenus : editor.value?.menus) ?? []);
const shown = (region) => !props.full && owns.value && has(region) && regionState(area.value, region).shown;
const attempt = (name, input) => run(name, input).catch(() => {});
const toggle = (region) => attempt('screen.region_toggle', { region, area: props.id });
// a tap on the header's empty space folds the area to its header, or opens it again
const foldOnEmpty = (e) => { if (e.target === e.currentTarget || e.target.matches('[data-spacer], [data-spacer-own]')) attempt('screen.area_collapse_toggle', { area: props.id }); };

const main = useTemplateRef('main');
watchEffect((onCleanup) => {
  if (!main.value || !single.value) return;
  const { id } = props;
  hosts.set(id, main.value);
  onCleanup(() => hosts.delete(id));
});

// The header's context menu, except over a text field, which keeps the browser's own.
const headerMenu = (e) => { if (e.target.closest('input, textarea')) return; e.preventDefault(); openMenu('SCREEN_MT_header', { x: e.clientX, y: e.clientY }); };
const scrollAcross = (e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; };
const others = computed(() => [...editors.values()].filter((e) => e.id !== area.value.editor));
const CORNERS = ['top-0 left-0 [clip-path:polygon(0_0,100%_0,0_100%)]', 'top-0 right-0 [clip-path:polygon(0_0,100%_0,100%_100%)]',
  'bottom-0 left-0 [clip-path:polygon(0_0,0_100%,100%_100%)]', 'bottom-0 right-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]'];
// The side regions: a header toggle each, and a tab on the area's edge while hidden (on touch a half circle, its arrow at
// the half circle's middle rather than its box's).
const SIDES = [
  { region: 'toolbar', icon: PanelLeft, reveal: ChevronRight, edge: 'left-0 rounded-r-widget pointer-coarse:rounded-r-full', arrow: 'pointer-coarse:-translate-x-0.5', title: 'Toolbar (T)' },
  { region: 'sidebar', icon: PanelRight, reveal: ChevronLeft, edge: 'right-0 rounded-l-widget pointer-coarse:rounded-l-full', arrow: 'pointer-coarse:translate-x-0.5', title: 'Sidebar (N)' },
];
</script>

<template>
  <section :data-area="id" class="relative flex size-full min-h-0 min-w-0 flex-col overflow-hidden rounded-area bg-region">
    <header v-if="!full" data-region="header" class="flex h-header shrink-0 items-center gap-1 overflow-x-auto overflow-y-hidden bg-header px-1 [scrollbar-width:none]"
      @contextmenu="headerMenu" @wheel.passive="scrollAcross" @click="foldOnEmpty">
      <EditorType :area="id" :editor="area.editor" />
      <template v-if="owns"><MenuButton v-for="m in menus" :key="m" :menu="m" /></template>
      <component :is="editor.header" v-if="editor?.header && owns" :area="id" />
      <!-- An editor's header may place its own spacer (Blender's separator_spacer), then this one gives way. -->
      <span class="flex-1 [header:has([data-spacer])>&]:hidden" data-spacer-own></span>
      <template v-for="s in SIDES" :key="s.region">
        <button v-if="owns && has(s.region)" type="button" :title="s.title" :aria-pressed="shown(s.region)"
          :class="['grid size-row shrink-0 place-items-center rounded-widget', shown(s.region) ? 'bg-widget text-text-hi' : 'text-muted-foreground hover:bg-widget']" @click="toggle(s.region)">
          <component :is="s.icon" class="size-3.5" />
        </button>
      </template>
    </header>
    <div class="flex min-h-0 flex-1">
      <Region v-if="shown('toolbar')" :area="id" region="toolbar" side="left" />
      <main ref="main" data-region="main" class="relative min-w-main-min flex-1 overflow-hidden">
        <component :is="editor.main" v-if="editor && !single" :area="id" />
        <div v-else-if="!owns || !editor" class="grid size-full place-content-center gap-3 p-4 text-center text-muted-foreground">
          <p v-if="!editor" class="m-0">No editor named {{ area.editor }}.</p>
          <template v-else>
            <p class="m-0">The {{ editor.name }} shows in another area.</p>
            <button type="button" class="mx-auto h-row rounded-widget bg-widget px-3 text-foreground hover:bg-widget-hover" @click="attempt('screen.space_type_set_or_cycle', { space_type: editor.id, area: id })">Show it here</button>
          </template>
          <div class="flex flex-wrap justify-center gap-1">
            <button v-for="e in others" :key="e.id" type="button" class="flex h-row items-center gap-1.5 rounded-widget px-2 text-foreground hover:bg-widget" @click="attempt('screen.space_type_set_or_cycle', { space_type: e.id, area: id })">
              <component :is="e.icon" class="size-3.5" />{{ e.name }}
            </button>
          </div>
        </div>
        <template v-for="s in SIDES" :key="s.region">
          <button v-if="owns && has(s.region) && !shown(s.region) && !full" type="button" :title="s.title" @click="toggle(s.region)"
            :class="['absolute top-1/2 z-10 grid h-8 w-3 -translate-y-1/2 place-items-center bg-header/80 text-muted-foreground hover:text-foreground pointer-coarse:h-12 pointer-coarse:w-6', s.edge]"><component :is="s.reveal" :class="['size-3 pointer-coarse:size-4', s.arrow]" /></button>
        </template>
        <button v-if="full" type="button" title="Back to Previous (Ctrl Alt Space)" class="absolute top-1 right-1 z-10 grid size-row place-items-center rounded-widget bg-header/80 text-muted-foreground hover:text-foreground"
          @click="attempt('screen.back_to_previous')"><Minimize2 class="size-3.5" /></button>
        <RedoPanel :area="id" />
      </main>
      <Region v-if="shown('sidebar')" :area="id" region="sidebar" side="right" />
    </div>
    <footer v-if="editor?.footer && shown('footer')" data-region="footer" class="shrink-0 bg-header empty:hidden"><component :is="editor.footer" :area="id" /></footer>
    <span v-for="c in full ? [] : CORNERS" :key="c" :class="['absolute z-30 size-corner cursor-crosshair touch-none hover:bg-foreground/30', c]" @pointerdown="dragCorner($event, id)"></span>
  </section>
</template>
