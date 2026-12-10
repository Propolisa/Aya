<script setup>
// A clip's obstacle labels seen from the side along its way: the ground, its boxes (the dataset's filled, inferred
// outlined), walls and edges, its hand and foot contacts (filled where they bear load), the warp targets and the
// playhead. A click picks an obstacle to relabel, move or size; Accept marks the labels checked by eye.
import { computed, ref } from 'vue';
import { run } from '@/aya.js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { reviews } from '@/motions/review.js';
import { obstacleIndex, loadObstacles, labelsOf, sideOf, KINDS } from './obstacles.js';

const props = defineProps({ clip: { type: String, required: true }, frame: { type: Number, default: 0 }, fps: { type: Number, default: 30 } });
const emit = defineEmits(['seek']);
loadObstacles();
const labels = computed(() => labelsOf(obstacleIndex.value?.clips[props.clip], reviews.value[props.clip]));
const picked = ref(-1), W = 400, H = 160, PAD = 10;
const FIELD = 'h-row gap-1 rounded-widget border-0 bg-widget px-2 text-ui';

// the view's scale: every contact, obstacle and target in, metres to pixels alike both ways
const view = computed(() => {
  const l = labels.value; if (!l?.contacts.length) return null;
  const { along, box } = sideOf(l), xs = [], ys = [l.ground];
  for (const c of l.contacts) { xs.push(along(c.at)); ys.push(c.at[1]); }
  for (const o of l.obstacles) { if (o.type === 'box') { xs.push(...box(o)); ys.push(o.top); } else { xs.push(along(o.at)); ys.push(o.touched ?? o.at[1]); } }
  const lo = [Math.min(...xs) - 0.5, Math.min(...ys) - 0.2], hi = [Math.max(...xs) + 0.5, Math.max(...ys) + 1.8], k = Math.min((W - 2 * PAD) / (hi[0] - lo[0]), (H - 2 * PAD) / (hi[1] - lo[1]));
  return { along, box, x: (v) => PAD + (v - lo[0]) * k, y: (v) => H - PAD - (v - lo[1]) * k, k };
});
const time = computed(() => props.frame / props.fps);
const active = (c) => props.frame >= c.from && props.frame < c.to;
const playhead = computed(() => { const l = labels.value, v = view.value; if (!l || !v) return null; const c = l.contacts.reduce((b, c) => (Math.abs(c.from - props.frame) < Math.abs(b.from - props.frame) ? c : b)); return v.x(v.along(c.at)); });

const obstacle = computed(() => labels.value?.obstacles[picked.value] ?? null);
const act = (action, edit) => run('data.obstacles', { clip: props.clip, action, ...(edit && { edit: { index: picked.value, ...edit } }) }).catch(() => {});
const number = (v) => (Number.isFinite(+v) ? +v : undefined);
</script>

<template>
  <div v-if="labels && view" class="bl-ui flex flex-col gap-1">
    <div class="flex flex-wrap items-baseline gap-x-2 text-ui-sm">
      <b class="text-text-hi">Obstacles</b>
      <span class="text-muted-foreground">{{ labels.source === 'dataset' ? "the dataset's terrain" : 'inferred' }}, {{ Math.round(labels.confidence * 100) }}% sure, quality {{ labels.quality.score.toFixed(2) }}
        (skate {{ labels.quality.skate.toFixed(2) }} m/s, sunk {{ (labels.quality.penetration * 100).toFixed(0) }} cm)</span>
      <span v-if="labels.owner" :class="['ml-auto font-bold uppercase', labels.accepted ? 'text-good' : 'text-weak']">{{ labels.accepted ? 'accepted' : 'edited' }}</span>
    </div>
    <svg :viewBox="`0 0 ${W} ${H}`" class="block w-full rounded-sm bg-muted" @click.self="picked = -1">
      <line :x1="0" :x2="W" :y1="view.y(labels.ground)" :y2="view.y(labels.ground)" class="stroke-muted-foreground" stroke-width="1.5" />
      <template v-for="(o, i) in labels.obstacles" :key="i">
        <rect v-if="o.type === 'box'" :x="view.x(view.box(o)[0])" :y="view.y(o.top)" :width="(view.box(o)[1] - view.box(o)[0]) * view.k" :height="Math.max(1, view.y(Math.max(labels.ground, o.centre[1] - o.size[1] / 2)) - view.y(o.top))"
          :class="['cursor-pointer', o.source === 'dataset' ? 'fill-primary/40' : 'fill-weak/15 stroke-weak', picked === i && 'stroke-foreground']" :stroke-dasharray="o.source === 'dataset' ? null : '4 3'" stroke-width="1.5" @click="picked = i" />
        <line v-else :x1="view.x(view.along(o.at))" :x2="view.x(view.along(o.at))" :y1="view.y(o.bottom ?? labels.ground)" :y2="view.y((o.touched ?? o.at[1]) + 0.3)"
          :class="['cursor-pointer', o.type === 'wall' ? 'stroke-fail' : 'stroke-weak', picked === i && 'stroke-foreground']" stroke-width="4" @click="picked = i" />
      </template>
      <circle v-for="(c, i) in labels.contacts" :key="`c${i}`" :cx="view.x(view.along(c.at))" :cy="view.y(c.at[1])" :r="active(c) ? 4.5 : 3"
        :class="[c.limb.endsWith('foot') ? 'stroke-primary' : 'stroke-good', c.bears ? (c.limb.endsWith('foot') ? 'fill-primary' : 'fill-good') : 'fill-none']" stroke-width="1.25" class="cursor-pointer" @click="emit('seek', c.from)">
        <title>{{ c.limb }} on a {{ c.surface }}, {{ ((c.to - c.from) / fps).toFixed(2) }} s{{ c.bears ? (c.pull ? ', pulled on' : ', bearing load') : '' }}</title>
      </circle>
      <g v-for="(t, i) in labels.targets.filter((x) => x.name !== 'landing' || x.fall > 0.4)" :key="`t${i}`" class="fill-foreground">
        <path :d="`M${view.x(view.along(t.at))} ${view.y(t.at[1]) - 6} l4 -7 h-8 z`" :opacity="time >= t.from && time <= t.to + 0.2 ? 1 : 0.5" />
        <text :x="view.x(view.along(t.at)) + 5" :y="view.y(t.at[1]) - 9" font-size="8">{{ t.name }}</text>
      </g>
      <line v-if="playhead != null" :x1="playhead" :x2="playhead" y1="0" :y2="H" class="stroke-playhead" stroke-width="1" />
    </svg>
    <div class="flex flex-wrap items-center gap-1.5 text-ui-sm text-muted-foreground">
      <span v-if="!labels.moves.length">No traversal move</span>
      <span v-for="(m, i) in labels.moves" :key="i" :class="m.eligible ? 'text-foreground' : 'text-weak'" :title="m.eligible ? `${Math.round(m.confidence * 100)}% sure: rules may pick it` : `${Math.round(m.confidence * 100)}% sure: for review only, no rule picks it`">
        {{ m.kind }}{{ m.height != null ? ` ${m.height.toFixed(1)} m` : '' }}{{ m.eligible ? '' : ' (review)' }}</span>
    </div>
    <div v-if="obstacle" class="flex flex-wrap items-center gap-1.5">
      <Select :model-value="obstacle.type" @update:model-value="(type) => act('edit', { type })">
        <SelectTrigger size="sm" :class="[FIELD, 'w-24']" title="What it is"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem v-for="(about, k) in KINDS" :key="k" :value="k" :title="about">{{ k[0].toUpperCase() + k.slice(1) }}</SelectItem></SelectContent>
      </Select>
      <template v-if="obstacle.type === 'box'">
        <label class="flex items-center gap-1">Top <Input :model-value="obstacle.top.toFixed(2)" class="h-row w-16 text-ui" @change="(e) => act('edit', { top: number(e.target.value) })" /></label>
        <label class="flex items-center gap-1">Depth <Input :model-value="obstacle.size[2].toFixed(2)" class="h-row w-16 text-ui" @change="(e) => act('edit', { depth: number(e.target.value) })" /></label>
      </template>
      <Button size="xs" variant="secondary" class="h-row" title="Move it 10 cm back along the way" @click="act('edit', { shift: -0.1 })">Back</Button>
      <Button size="xs" variant="secondary" class="h-row" title="Move it 10 cm on along the way" @click="act('edit', { shift: 0.1 })">On</Button>
      <Button size="xs" variant="ghost" class="h-row" @click="act('edit', { remove: true }); picked = -1">Remove</Button>
    </div>
    <div class="flex flex-wrap items-center gap-1.5">
      <Button size="xs" variant="secondary" class="h-row" title="The labels are right as they stand" @click="act('accept')">Accept Obstacles</Button>
      <Button v-if="labels.owner" size="xs" variant="ghost" class="h-row" @click="act('reset')">Reset to Inferred</Button>
      <span class="ml-auto text-ui-sm text-muted-foreground">Click an obstacle to edit it, a contact to play it</span>
    </div>
  </div>
</template>
