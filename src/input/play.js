// Play's side of the input: each frame the player driving a Character asks its Intent, and that player's Look and View
// turn and change the camera, which follows it. While a Character plays, the keys and touch widgets the players' maps
// bind are Play's alone (devices.js ownership).
import { shallowReactive } from 'vue';
import { run, state } from '@/aya.js';
import { stageState } from '../viewport/view.js';
import { lookWay, nextView, ownWay } from '@/playground/camera.js';
import { lookedBy } from '@/motion/camera.js';
import { ownership } from './devices.js';
import { cameraAxes, cameraRay, intentOf } from './intent.js';
import { mapsOf, playerInput, players } from './players.js';

// the pitch the first-person view keeps within (a follow view's framing keeps its own)
const FIRST = [0.15, 2.9];
function driveCamera({ look, view }, camera, dt, own, lead) {
  if (look[0] || look[1]) {
    const { alpha, beta } = lookedBy(camera, look, dt);
    camera.alpha = alpha;
    camera.beta = !own && stageState.camera === 'first' ? Math.min(FIRST[1], Math.max(FIRST[0], beta)) : beta;
  }
  if (view && lead && !own) nextView();
}

// each player's actions as last read, for the Input editor, and the kind of device each used last, for the prompt
export const live = shallowReactive([]), schemes = shallowReactive([]);

// an offer the prompt was tapped on, by its rule, taken by the next frame's Use
let tapped = null;
export const takeOffer = (rule) => { tapped = rule; };

// the commands of the project's Input Actions pressed this frame, run as a keymap item runs one: each an undoable step,
// asked of no area, so no Adjust Last Operation panel opens over play
function commandsPressed(slot, actions) {
  for (const [id, action] of Object.entries(state.value.inputactions ?? {})) {
    if (action.command && actions[id] && !live[slot]?.[id]) run(action.command.name, action.command.input, { area: null }).catch((e) => console.warn(`${id}: ${e.message}`));
  }
}

// what a player slot asks its Character; `offers`: what Use takes here, as the prompt shows them; Use's controls take them
// in order (keys 1 to 4, X and Y); own: the camera is the player's own (split screen); lead: the prompt's player
export function playIntent(slot, camera, dt, speeds, offers = [], { own = false, lead = true } = {}) {
  const axes = cameraAxes(camera), { actions, device, which } = playerInput(slot, state.value, { dt, speeds, camera: axes });
  commandsPressed(slot, actions); live[slot] = actions; schemes[slot] = device;
  driveCamera(actions, camera, dt, own, lead);
  const offer = (lead ? tapped : null) ?? (actions.use ? offers[which('use')]?.rule ?? null : null); if (lead) tapped = null;
  const pointer = device === 'keyboard' && !document.pointerLockElement;
  return intentOf(offer === null ? actions : { ...actions, use: 1 }, axes, offer, { ...cameraRay(camera, pointer), own: ownWay(camera, pointer), ...(!own && { look: lookWay(camera) }) });
}

let boundFrom = null, bound = new Set();
ownership.bound = (path) => {
  const from = [state.value, ...players.map((p) => `${p.devices} ${p.contexts}`)];
  if (!boundFrom?.every((x, i) => x === from[i])) { boundFrom = from; bound = new Set(players.flatMap((p) => mapsOf(state.value, p)).flatMap((m) => m.bindings.flatMap((b) => b.controls))); }
  return bound.has(path);
};
