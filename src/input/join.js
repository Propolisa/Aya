// A pad no player holds asks what it is for when pressed (PadPrompt.vue). On the Play screen: which player it controls,
// one playing now or a new one, drawn as the next model in the players' order that no one plays as (or another chosen).
// Elsewhere: go and play, or not now. A pad put off asks again once it reconnects.
import { reactive, watch } from 'vue';
import { prefJson, setPref } from '@/store/device.js';
import { MODELS } from '@/models/index.js';
import { toast } from '@/ui/toast.js';
import { run } from '@/aya.js';
import { playing } from '@/playground/character.js';
import { layered } from './prompts.js';
import { deviceOf, padListeners } from './devices.js';
import { LEAVE_HINT, addPlayer, assignDevice, holder, players } from './players.js';

const ORDER = 'aya:player-models';
// the models new players are drawn as, in order
export const order = reactive(((kept) => [...kept.filter((k) => MODELS[k]), ...Object.keys(MODELS).filter((k) => !kept.includes(k))])(prefJson(ORDER, [])));
watch(order, () => setPref(ORDER, [...order]));
export const move = (key, by) => { const i = order.indexOf(key), j = Math.max(0, Math.min(order.length - 1, i + by)); order.splice(i, 1); order.splice(j, 0, key); };
// the next model no one plays as
export const nextModel = () => order.find((k) => !playing.cast.some((c) => c.model === k)) ?? order[0];

// pad: the pad asking; choice: the card chosen; model: a new player's
export const asking = reactive({ pad: null, choice: 0, model: '' });
const putOff = new Set();
// (play: a Character playing in a 3D Viewport)
export const onPlay = () => !!playing.character;
// the cards on the Play screen: each player playing, then a new one
export const cards = () => [...playing.cast.map((c) => ({ slot: c.player - 1, player: c.player, name: c.name, model: c.model })),
  { slot: 'new', player: players.length + 1, name: 'New Player', model: asking.model }];

const close = () => { asking.pad = null; };
const notNow = () => { putOff.add(asking.pad); close(); };
function play() {
  const id = asking.pad, card = cards()[asking.choice];
  close();
  if (card.slot === 'new') toast(`Player ${addPlayer(id, asking.model)} joined as ${MODELS[asking.model]?.name ?? asking.model}`, LEAVE_HINT);
  else { assignDevice(id, card.slot); toast(`Player ${card.player} plays with this controller`); }
}
const wrap = (i, n) => (i + n) % n;
const choose = (by) => () => { asking.choice = wrap(asking.choice + by, cards().length); };
const redraw = (by) => () => { if (cards()[asking.choice].slot === 'new') asking.model = order[wrap(order.indexOf(asking.model) + by, order.length)]; };

export const joinActions = () => (onPlay() ? [
  { id: 'play', label: 'Play', key: 'RET', pad: 'buttonSouth', run: play },
  { id: 'notNow', label: 'Not Now', key: 'ESC', pad: 'buttonEast', back: true, run: notNow },
  { id: 'choose', label: 'Choose', key: 'RIGHT_ARROW', pad: 'dpadRight', repeat: true, run: choose(1) },
  { id: 'chooseBack', key: 'LEFT_ARROW', pad: 'dpadLeft', hidden: true, repeat: true, run: choose(-1) },
  { id: 'model', label: 'Character', key: 'DOWN_ARROW', pad: 'dpadDown', repeat: true, run: redraw(1) },
  { id: 'modelBack', key: 'UP_ARROW', pad: 'dpadUp', hidden: true, repeat: true, run: redraw(-1) },
] : [
  { id: 'play', label: 'Play', hint: 'Go to the Play screen and choose a player', key: 'RET', pad: 'buttonSouth', run: () => run('screen.workspace_set', { workspace: 'play' }).catch(() => {}) },
  { id: 'notNow', label: 'Not Now', hint: 'Use it for menus only', key: 'ESC', pad: 'buttonEast', back: true, run: notNow },
]);
export const pick = (choice) => { asking.choice = choice; };

if (globalThis.document) {
  padListeners.add((button, down, id) => {
    if (down && !asking.pad && !holder(id) && !putOff.has(id) && !layered()) Object.assign(asking, { pad: id, choice: 0, model: nextModel() });
  });
  // (a pad that disconnects stops asking, and asks again when it is back)
  setInterval(() => {
    for (const id of putOff) if (!deviceOf(id).connected()) putOff.delete(id);
    if (asking.pad && (!deviceOf(asking.pad).connected() || holder(asking.pad))) close();
  }, 1000);
}
