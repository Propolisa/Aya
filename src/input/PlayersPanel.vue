<script setup>
// Preferences > Input > Players: each player slot with its devices, the Character it drives, the model it is drawn as
// and, while it plays, what it asks. A device's menu gives it to another player; a new pad asks which player it is for
// (join.js), and Leave lets a player go. New players are drawn as the next model in the order below no one plays as.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ChevronDown, ChevronUp, Gamepad2, Hand, Keyboard, LogOut, Plus } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { openMenu } from '@/ui/menu.js';
import { vTip } from '@/ui/panels/tooltip.js';
import { playing } from '@/playground/character.js';
import { actions } from './actions.js';
import { deviceOf, kindOf } from './devices.js';
import { lengthOf } from './modifiers.js';
import { live } from './play.js';
import { joinPads, paused, players } from './players.js';
import { nextModel, order } from './join.js';
import { MODELS, thumbOf } from '@/models/index.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const ICONS = { keyboard: Keyboard, gamepad: Gamepad2, touch: Hand };
// (pads are polled: a browser lists one only once a button on it is pressed)
const polled = ref(0);
let timer = 0;
onMounted(() => { timer = setInterval(() => { joinPads(); polled.value++; }, 500); });
onBeforeUnmount(() => clearInterval(timer));

const nameOf = (id) => state.value.characters?.[id]?.name ?? id;
const asks = (a) => (a ? [...actions.values()].filter((x) => lengthOf(a[x.id] ?? 0) > 0).map((x) => (x.id === 'move' ? `Move ${lengthOf(a.move).toFixed(1)} m/s` : x.label)).join(', ') || 'Nothing' : '');
const rows = computed(() => (polled.value, players.map((p, i) => {
  const driving = playing.cast.some((c) => c.player === i + 1);
  return { i, devices: p.devices.map((id) => { const d = deviceOf(id); return { id, icon: ICONS[kindOf(id)], label: d.label, connected: d.connected() }; }),
    drives: p.character ? nameOf(p.character) : playing.character ? nameOf(playing.character) : 'The Character playing',
    status: paused(p) ? 'paused: its pad disconnected' : driving ? 'playing' : playing.character ? 'waits: press a button on a new pad' : 'waits: no Character plays', asks: driving ? asks(live[i]) : '' };
})));

const moveDevice = (id, e) => openMenu(players.map((_, i) => ({ label: `Player ${i + 1}`, checked: players[i].devices.includes(id), run: () => attempt('input.device_assign', { device: id, player: i + 1 }) })), e.currentTarget, { title: 'Give to' });
const chooseCharacter = (i, e) => openMenu([{ label: 'The Character playing', checked: !players[i].character, run: () => attempt('input.player_drive', { player: i + 1 }) },
  ...Object.values(state.value.characters ?? {}).map((c) => ({ label: c.name, checked: players[i].character === c.id, run: () => attempt('input.player_drive', { player: i + 1, character: c.id }) }))], e.currentTarget, { title: 'Drives' });
const chooseModel = (i, e) => openMenu([{ label: 'As the view draws it', checked: !players[i].model, run: () => attempt('input.player_model', { player: i + 1 }) },
  ...order.map((m) => ({ label: MODELS[m].name, checked: players[i].model === m, run: () => attempt('input.player_model', { player: i + 1, model: m }) }))], e.currentTarget, { title: 'Drawn As' });
const adding = ref('');
const BUTTON = 'ui-button min-w-0';
</script>

<template>
  <div class="flex min-w-0 flex-col gap-1.5">
    <section v-for="r in rows" :key="r.i" class="flex min-w-0 flex-col gap-1" :data-player="r.i + 1">
      <div class="flex min-w-0 items-center gap-1.5">
        <span class="shrink-0 font-semibold">Player {{ r.i + 1 }}</span>
        <button v-tip="{ command: 'input.player_drive', label: 'Drives', description: 'The Character this player drives' }" type="button" :class="[BUTTON, 'max-w-40']" @click="chooseCharacter(r.i, $event)">
          <span class="truncate">{{ r.drives }}</span>
        </button>
        <button v-if="r.i" v-tip="{ command: 'input.player_model' }" type="button" :class="[BUTTON, 'max-w-32']" data-model @click="chooseModel(r.i, $event)">
          <img v-if="MODELS[players[r.i].model]" :src="thumbOf(players[r.i].model, 64)" alt="" class="size-4 rounded-full" />
          <span class="truncate">{{ MODELS[players[r.i].model]?.name ?? 'As viewed' }}</span>
        </button>
        <span class="min-w-0 flex-1 truncate text-label">{{ r.status }}</span>
        <button v-if="r.i" v-tip="{ command: 'input.player_remove', label: 'Leave', description: 'Its pad asks again when pressed. Holding View on the pad leaves too' }" type="button" :class="[BUTTON, 'shrink-0']" data-leave
          @click="attempt('input.player_remove', { player: r.i + 1 })"><LogOut class="size-3" />Leave</button>
      </div>
      <div class="flex min-w-0 flex-wrap gap-1">
        <button v-for="d in r.devices" :key="d.id" v-tip="{ command: 'input.device_assign', label: d.label, description: d.connected ? 'Connected: give it to another player' : 'Not connected now' }" type="button"
          :class="[BUTTON, !d.connected && 'text-label opacity-60']" :data-device="d.id" @click="moveDevice(d.id, $event)">
          <component :is="d.icon" class="size-3.5 shrink-0" /><span class="truncate">{{ d.label }}</span>
        </button>
        <span v-if="!r.devices.length" class="flex h-(--row) items-center text-label">No devices: connect a pad, or give it one</span>
      </div>
      <span v-if="r.asks" class="truncate text-label tabular-nums" data-asks>Asks: {{ r.asks }}</span>
    </section>
    <div class="flex items-center gap-1">
      <button v-tip="{ command: 'input.player_add', label: 'Add Player' }" type="button" :class="BUTTON" @click="attempt('input.player_add', { model: adding || nextModel() })"><Plus class="size-3" />Add Player</button>
      <select v-model="adding" v-tip="{ command: 'input.player_add', label: 'Drawn As', description: 'Left as Next: the next model in the order below no one plays as' }" aria-label="Drawn as" :class="[BUTTON, 'max-w-40']" data-add-model>
        <option value="">Next ({{ MODELS[nextModel()].name }})</option>
        <option v-for="m in order" :key="m" :value="m">{{ MODELS[m].name }}</option>
      </select>
    </div>
    <details class="text-label">
      <summary class="cursor-default">Player model order</summary>
      <ol class="m-0 mt-1 flex list-none flex-col gap-0.5 p-0" data-model-order>
        <li v-for="(m, k) in order" :key="m" class="flex items-center gap-1.5">
          <img :src="thumbOf(m, 64)" alt="" class="size-4 rounded-full" /><span class="flex-1 truncate text-foreground">{{ k + 1 }}. {{ MODELS[m].name }}</span>
          <button v-tip="{ command: 'input.model_order', label: 'Earlier' }" type="button" :disabled="!k" :class="[BUTTON, 'px-1 disabled:opacity-40']" @click="attempt('input.model_order', { model: m, by: -1 })"><ChevronUp class="size-3" /></button>
          <button v-tip="{ command: 'input.model_order', label: 'Later' }" type="button" :disabled="k === order.length - 1" :class="[BUTTON, 'px-1 disabled:opacity-40']" @click="attempt('input.model_order', { model: m, by: 1 })"><ChevronDown class="size-3" /></button>
        </li>
      </ol>
    </details>
  </div>
</template>
