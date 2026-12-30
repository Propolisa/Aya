<script setup>
// A picture of a body under some controls, drawn on the graphics card once it is seen and whenever the body changes: of its very parts in the view, once
// they are up, else of its shapes in clay.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { cardOf, picturedByCard } from './card.js';
import { pictured, turnedTo } from './jobs.js';
import { marked, namesOf, paletteOf } from './paint.js';
import { plain } from './creator.js';
import { coming, pictureOff } from './figure.js';
import { mouthed } from '../aya/index.js';

const props = defineProps({ settings: Object, controls: { type: Object, default: null }, whole: Boolean, view: Object });
const canvas = ref(null), drawn = ref(false), clay = ref(false); let asked = 0, seen = false, eye = null;
async function draw() {
  if (!seen || !props.settings || !props.view) return; const mine = ++asked, settings = plain(props.settings), controls = props.controls && { ...(props.whole ? {} : settings.aya.controls), ...props.controls };
  if (await cardOf()) {
    const got = await turnedTo({ settings, controls }, () => mine !== asked).catch(() => null), view = plain(props.view), sharp = Math.max(2, devicePixelRatio); if (!got) return;
    for (;;) { if (mine !== asked || !canvas.value) return; const shot = await pictureOff(mouthed({ ...settings, ...got }).scene, { ...view, width: Math.round(sharp * view.width), height: Math.round(sharp * view.height) }).catch((e) => (console.error('a small picture could not be taken:', e.message), null)); if (mine !== asked) return; if (shot) { clay.value = false; await nextTick(); show(shot); return; } if (!coming()) break; await new Promise((r) => setTimeout(r, 400)); }
    clay.value = true; await nextTick(); if (!canvas.value) return; await picturedByCard(canvas.value, marked(got.scene), plain(props.view), paletteOf(namesOf(got.scene))); drawn.value = true; return; }
  const p = await pictured({ settings, controls, view: plain(props.view) }, () => mine !== asked).catch(() => null); if (!p || mine !== asked || !canvas.value) return;
  show(p);
}
function show({ data, width, height }) { Object.assign(canvas.value, { width, height }); canvas.value.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0); drawn.value = true; }
onMounted(() => { eye = new IntersectionObserver(([e]) => { if (e.isIntersecting && !seen) { seen = true; draw(); } }); eye.observe(canvas.value); });
onBeforeUnmount(() => { eye?.disconnect(); asked++; });
watch(() => [props.settings, JSON.stringify(props.controls), JSON.stringify(props.view)], draw);
</script>

<template><canvas :key="clay" ref="canvas" :class="['rounded-md bg-field object-contain transition-opacity', drawn ? '' : 'animate-pulse']" /></template>
