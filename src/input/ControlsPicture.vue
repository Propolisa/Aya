<script setup>
// A device's picture in the controls overlay (device-pictures.js) as SVG: keys and mouse buttons lit with their actions,
// a pad with a callout from each bound button, the touch widgets on the screen's frame, and a wheel as its ring.
import { computed } from 'vue';
import { iconNamed } from './icons.js';

const props = defineProps({ picture: { type: Object, required: true }, room: { type: Object, required: true } });
// (fit to the room, or larger to keep its labels readable)
const scale = computed(() => { const [w, h] = props.picture.size; return Math.max(Math.min(props.room.width / w, props.room.height / h), props.picture.least); });
const files = import.meta.glob('./prompts/*.svg', { query: '?url', import: 'default', eager: true });
const url = (name) => files[`./prompts/${name}.svg`];
// (a key's or button's text and label sizes, by the picture's units)
const unit = computed(() => (props.picture.device === 'keyboard' ? 1 : props.picture.device === 'touch' ? 100 : 5.5));
const centre = ([x, y, w, h]) => [x + w / 2, y + h / 2];
// (a wheel slot's place on its ring)
const slotAt = (angle) => { const { centre: [x, y], radius } = props.picture.wheel, a = (angle * Math.PI) / 180; return [x + Math.sin(a) * radius * 0.72, y - Math.cos(a) * radius * 0.72]; };
</script>

<template>
  <svg :viewBox="`0 0 ${picture.size[0]} ${picture.size[1]}`" :width="Math.floor(picture.size[0] * scale)" :height="Math.floor(picture.size[1] * scale)" class="m-auto shrink-0 overflow-visible font-sans" data-picture>
    <rect v-if="picture.image?.name === ''" v-bind="{ x: 0, y: 0, width: picture.size[0], height: picture.size[1] }" :rx="unit * 0.4" class="fill-hud-back/40 stroke-hud-edge" :stroke-width="unit * 0.04" />
    <image v-else-if="picture.image" :href="url(picture.image.name)" :x="picture.image.rect[0]" :y="picture.image.rect[1]" :width="picture.image.rect[2]" :height="picture.image.rect[3]" opacity="0.9" />
    <g v-for="(s, k) in picture.shapes" :key="k">
      <rect v-if="s.kind === 'round'" :x="s.rect[0]" :y="s.rect[1]" :width="s.rect[2]" :height="s.rect[3]" :rx="s.rect[2] / 2" :class="s.lit ? 'fill-hud-accent/25 stroke-hud-accent' : 'fill-hud-raised stroke-hud-edge'" :stroke-width="unit * 0.04" />
      <rect v-else :x="s.rect[0] + unit * 0.04" :y="s.rect[1] + unit * 0.04" :width="s.rect[2] - unit * 0.08" :height="s.rect[3] - unit * 0.08" :rx="s.kind === 'body' ? s.rect[2] / 2 : unit * 0.12"
        :class="[s.kind === 'note' ? 'fill-transparent stroke-hud-muted/50' : s.lit ? 'fill-hud-accent/25 stroke-hud-accent' : 'fill-hud-raised/70 stroke-hud-edge']" :stroke-dasharray="s.kind === 'note' ? unit * 0.1 : undefined" :stroke-width="unit * 0.03" />
      <text v-if="s.text && s.kind !== 'note'" :x="s.kind === 'round' ? centre(s.rect)[0] : s.rect[0] + unit * 0.14" :y="s.kind === 'round' ? s.rect[1] + s.rect[3] * 0.3 : s.rect[1] + unit * 0.3"
        :text-anchor="s.kind === 'round' ? 'middle' : 'start'" :font-size="unit * 0.2" :class="s.lit ? 'fill-hud-text' : 'fill-hud-muted/60'">{{ s.text }}</text>
      <template v-if="s.lit">
        <component :is="iconNamed(s.icon)" v-if="iconNamed(s.icon)" :x="centre(s.rect)[0] - unit * 0.17" :y="centre(s.rect)[1] - unit * 0.17" :width="unit * 0.34" :height="unit * 0.34" class="text-hud-accent" />
        <text :x="s.labelAt[0]" :y="s.labelAt[1]" text-anchor="middle" :font-size="unit * 0.17" font-weight="600" class="fill-hud-text">{{ s.kind === 'note' ? `${s.text}: ${s.label}` : s.label }}</text>
      </template>
    </g>
    <g v-for="c in picture.callouts" :key="c.glyph + c.label">
      <template v-if="c.from">
        <polyline :points="`${c.from} ${c.to[0] + (c.side === 'left' ? 1 : -1)},${c.to[1]}`" class="fill-none stroke-hud-accent/70" stroke-width="0.25" />
        <circle :cx="c.from[0]" :cy="c.from[1]" r="0.7" class="fill-hud-accent" />
      </template>
      <image :href="url(c.glyph)" :x="c.side === 'left' ? c.to[0] - 5 : c.to[0]" :y="c.to[1] - 2.5" width="5" height="5" />
      <text :x="c.side === 'left' ? c.to[0] - 6 : c.to[0] + 6" :y="c.to[1] + 1" :text-anchor="c.side === 'left' ? 'end' : 'start'" font-size="2.8" font-weight="600" class="fill-hud-text">{{ c.label }}</text>
    </g>
    <g v-if="picture.wheel" data-wheel-ring>
      <circle :cx="picture.wheel.centre[0]" :cy="picture.wheel.centre[1]" :r="picture.wheel.radius" class="fill-hud-raised/70 stroke-hud-edge" :stroke-width="picture.wheel.radius * 0.01" />
      <circle :cx="picture.wheel.centre[0]" :cy="picture.wheel.centre[1]" :r="picture.wheel.radius * 0.4" class="fill-hud-back/60" />
      <g v-for="s in picture.wheel.slots" :key="s.label" :transform="`translate(${slotAt(s.angle)})`">
        <component :is="iconNamed(s.icon)" v-if="iconNamed(s.icon)" :x="-picture.wheel.radius * 0.08" :y="-picture.wheel.radius * 0.14" :width="picture.wheel.radius * 0.16" :height="picture.wheel.radius * 0.16" class="text-hud-accent" />
        <text :y="picture.wheel.radius * 0.12" text-anchor="middle" :font-size="picture.text" font-weight="600" class="fill-hud-text">{{ s.label }}</text>
      </g>
      <text :x="picture.wheel.centre[0]" :y="picture.wheel.centre[1] + picture.wheel.radius * 1.22" text-anchor="middle" :font-size="picture.text" class="fill-hud-muted">
        Hold {{ picture.wheel.how.open.names.join(' ') }}, point {{ picture.wheel.how.point.names.join(' ') }}
      </text>
    </g>
  </svg>
</template>
