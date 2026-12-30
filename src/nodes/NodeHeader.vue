<script setup>
// The Node Editor's header, as Blender's node tree browser: the Character whose graph it shows (the active one, as the
// Properties editor shows it), and Play to watch it live in the 3D Viewport; once it plays, the button pauses and plays
// the scene as the Timeline's does, never switching to another runtime.
import { computed, ref } from 'vue';
import { Activity, ChevronDown, ChevronRight, Link, Pause, PersonStanding, Play } from '@lucide/vue';
import { ctx, run, state } from '@/aya.js';
import { linkMenu } from '@/ui/props/props.commands.js';
import { formatPath } from '@/core/paths.js';
import { ui } from '@/ui/registry.js';
import { activeId } from '@/ui/props/active.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { playing } from '@/playground/character.js';
import { stageState } from '../viewport/view.js';
import { insideGraph } from './graph.js';
import { selection, overlays } from './state.js';

const id = computed(() => activeId('characters')), character = computed(() => state.value.characters?.[id.value]);
const browser = ref(null);
// the fold, group or behaviour the editor is inside
const inside = computed(() => (selection.inside && id.value && insideGraph(selection.inside, id.value, state.value)?.label) || selection.inside);
const browse = () => openMenu(Object.values(state.value.characters ?? {}).map(({ id: c, name }) => ({ label: name, checked: c === id.value, run: () => { ui.active.characters = c; } })),
  browser.value, { title: 'Character' });
const live = computed(() => playing.character && playing.character === id.value);
const running = computed(() => live.value && stageState.playing);
const toggle = () => (live.value ? run('screen.animation_play') : run('character.play', { character: id.value })).catch(() => {});
// the linked datablocks the graph shows (the Character, its Pipeline), each with its link menu
const linked = computed(() => [['characters', id.value, 'Character'], ['pipelines', character.value?.pipeline, 'Pipeline']]
  .filter(([c, b]) => state.value[c]?.[b]?.link).map(([c, b, kind]) => ({ kind, path: formatPath([c, b]), name: state.value[c][b].name })));
const linkOptions = (l, e) => openMenu(linkMenu(ctx, l.path), e.currentTarget, { title: `${l.kind} ${l.name}: Library Override` });
const BUTTON = 'flex h-row items-center gap-1 rounded-widget px-1.5 hover:bg-widget-hover';
</script>

<template>
  <div class="contents">
    <button ref="browser" v-tip="{ label: 'Browse Character', description: 'The Character whose motion process the graph shows' }" type="button" :class="[BUTTON, 'bg-widget']" @click="browse">
      <PersonStanding class="size-3.5" /><span class="max-w-40 truncate">{{ character?.name ?? 'No Character' }}</span><ChevronDown class="size-3 opacity-70" />
    </button>
    <button v-for="l in linked" :key="l.path" v-tip="{ label: `${l.kind} ${l.name} is linked`, description: 'The library values, with the overrides edits make. Adding, removing or relinking nodes asks for a local copy. Click for Make Local Copy, Make Local and Reset All Overrides' }"
      type="button" :data-link="l.path" :class="[BUTTON, 'bg-widget text-overridden']" @click="linkOptions(l, $event)"><Link class="size-3" />{{ l.kind }}</button>
    <button v-if="character" v-tip="live ? { command: 'screen.animation_play', label: running ? 'Pause' : 'Play' } : { command: 'character.play', label: 'Play', description: 'Play this Character in the 3D Viewport: each node reads out what it does now' }" type="button"
      :class="[BUTTON, running ? 'bg-widget text-node-live' : 'bg-widget']" @click="toggle">
      <component :is="running ? Pause : Play" class="size-3" />{{ running ? 'Playing' : live ? 'Paused' : 'Play' }}
    </button>
    <button v-if="character" v-tip="{ command: 'node.live_values_toggle' }" type="button" data-live-values :class="[BUTTON, overlays.liveValues ? 'bg-node-live/20 text-node-live' : 'bg-widget']" @click="run('node.live_values_toggle').catch(() => {})"><Activity class="size-3" /></button>
    <button v-if="selection.inside" v-tip="{ command: 'node.group_edit', label: 'Leave', description: 'Back to the Character\'s graph (Tab)' }" type="button" :class="[BUTTON, 'bg-widget']"
      @click="run('node.group_edit').catch(() => {})"><ChevronRight class="size-3" />{{ inside }}</button>
    <span v-if="live && playing.move" class="truncate text-muted-foreground">{{ playing.move }}</span>
  </div>
</template>
