// Player slots, as Unity's PlayerInputManager: each has its own devices (the keyboard and mouse, touch, any gamepad by
// index), the contexts its maps apply in, and the Character it drives (none named: the one playing). Pads join as in couch
// co-op games (joinPads). Kept on this device, as its devices are.
import { reactive, watch } from 'vue';
import { z } from 'zod';
import { evaluate } from './evaluate.js';
import { actions, offered } from './actions.js';
import { lengthOf } from './modifiers.js';
import { deviceOf, kindOf, padIds } from './devices.js';
import { InputMap } from './maps.js';
import { playMaps, presetMap } from './presets.js';
export { presetMap };
import { prefJson, setPref } from '../store/device.js';
import { toast } from '../ui/toast.js';

const KEY = 'aya:players';
const Slot = z.object({ devices: z.array(z.string()).default([]), contexts: z.array(z.string()).default(['play']), character: z.string().default(''),
  model: z.string().default('').meta({ description: 'The model its Character is drawn as; empty: as the view draws it' }) });
export const newSlot = (devices = [], model = '') => Slot.parse({ devices, model });
export const players = reactive(z.array(Slot).min(1).safeParse(prefJson(KEY, null)).data ?? [newSlot(['keyboard', 'touch'])]);
watch(players, () => setPref(KEY, players), { deep: true });

// A pad no player has asks what it is for (input/join.js), but one that left a player paused when it disconnected,
// which resumes it. Holding View leaves. A player whose pads all disconnect pauses until one comes back, or another pad
// not given to anyone.
const HOLD = 1500, LEAVE = 'select';
export const LEAVE_HINT = 'Hold View to leave, or Leave in the Players panel';
const isPad = (id) => kindOf(id) === 'gamepad', on = (id) => deviceOf(id).connected();
const pressed = (id, control) => deviceOf(id).frame().value(`gamepad/${control}`) > 0.5;
const lost = (p) => p.devices.some(isPad) && !p.devices.some((id) => isPad(id) && on(id));
export const paused = (p) => p.devices.some(isPad) && !p.devices.some(on);
export const holder = (id) => players.find((p) => p.devices.includes(id));
// (settling: pads given a player, read once the press that gave them is let go, so it does not jump)
const left = new Set(), holding = new Map(), seen = new Map(), settling = new Set();
const CONFIRM = ['buttonSouth', 'start'];

export function joinPads(ids = padIds(), now = performance.now()) {
  for (const id of ids.filter((id) => !holder(id))) {
    const back = !left.has(id) && players.find(lost);
    if (back) { back.devices = [...back.devices.filter((d) => !isPad(d)), id]; toast(`Player ${players.indexOf(back) + 1} resumes (Gamepad)`); }
  }
  for (const id of settling) if (!on(id) || !CONFIRM.some((c) => pressed(id, c))) settling.delete(id);
  players.forEach((p, i) => p.devices.filter(isPad).forEach((id) => { noteConnection(p, i, id); if (i) holdToLeave(i, id, now); }));
}
function noteConnection(p, i, id) {
  const now = on(id), was = seen.get(id);
  seen.set(id, now);
  if (was === undefined || was === now) return;
  if (now) toast(`Player ${i + 1} resumes (Gamepad reconnected)`);
  else toast(paused(p) ? `Player ${i + 1} paused: Gamepad disconnected` : `Player ${i + 1}'s Gamepad disconnected`, paused(p) ? 'Reconnect it, or plug in a pad, to play on' : '');
}
function holdToLeave(i, id, now) {
  if (!on(id) || !pressed(id, LEAVE)) return holding.delete(id);
  if (!holding.has(id)) holding.set(id, now);
  else if (now - holding.get(id) >= HOLD) { holding.delete(id); removePlayer(i); }
}
export function assignDevice(id, slot) {
  for (const p of players) p.devices = p.devices.filter((d) => d !== id);
  players[slot].devices.push(id);
  left.delete(id); if (isPad(id)) settling.add(id);
}
// a pad joining as a new player drawn as `model`; its number
export function addPlayer(id, model = '') {
  for (const p of players) p.devices = p.devices.filter((d) => d !== id);
  left.delete(id); settling.add(id); players.push(newSlot([id], model));
  return players.length;
}
// a player leaving gives its keyboard and touch to the first; its pads join again on Start or A
export function removePlayer(slot) {
  const [gone] = players.splice(slot, 1);
  players[0].devices.push(...gone.devices.filter((id) => !isPad(id)));
  gone.devices.filter(isPad).forEach((id) => left.add(id));
  toast(`Player ${slot + 1} left`);
}
// the slot that drives a Character: the one naming it, else the first naming none, else the first
export function driverOf(character) {
  const named = players.findIndex((p) => p.character === character);
  return named >= 0 ? named : Math.max(0, players.findIndex((p) => !p.character));
}

// a player's maps in its contexts, for each kind of device it has
export const mapsOf = (data, player) => playMaps(data, player.devices.map(kindOf), player.contexts);

// an action's controls on a kind of device, in the order of its maps and bindings (Use: keys 1 to 4 on the keyboard)
export const boundControls = (maps, kind, action) => maps.filter((m) => m.device === kind).flatMap((m) => m.bindings.filter((b) => !action || b.action === action).flatMap((b) => b.controls));

const states = new WeakMap(), used = new WeakMap();
// a player's input this frame, its connected devices each read once: its actions (evaluate.js), the kind of device it
// used last (a bound control pressed, or pushed past a stick's drift), as Unity's control scheme, and which(action): the place of
// the action's control down now among its controls on its device (key 2 of Use: 1)
export function playerInput(slot, data, ctx) {
  joinPads();
  const player = players[slot], maps = mapsOf(data, player);
  const read = player.devices.filter((id) => !settling.has(id)).map(deviceOf).filter((d) => d.connected()).map((d) => ({ id: d.id, kind: d.kind, frame: d.frame() }));
  if (!states.has(player)) states.set(player, new Map());
  const down = (d, c) => d.frame.presses(c) > 0 || lengthOf(d.frame.value(c)) > 0.25;
  const indexOn = (d, action) => boundControls(maps, d.kind, action).findIndex((c) => down(d, c));
  const device = read.find((d) => indexOn(d) >= 0)?.kind ?? used.get(player) ?? null;
  used.set(player, device);
  const which = (action) => read.map((d) => indexOn(d, action)).find((k) => k >= 0) ?? null;
  const types = Object.fromEntries(Object.entries(data.inputactions ?? {}).map(([id, a]) => [id, a.type]));
  const claims = new Set([...offered.keys()].filter((id) => data.inputactions?.[id]?.offered ?? actions.get(id)?.offered));
  return { actions: evaluate(maps, read, states.get(player), { ...ctx, types, claims }), device, which };
}
