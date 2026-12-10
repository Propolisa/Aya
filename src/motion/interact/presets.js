// Presets: the everyday behaviours as plain datablocks a user starts from and edits like any other. A rule preset is the
// rules (and the styles they play) that make one behaviour; an item preset an Item; the townsperson a Character that
// follows every everyday rule. Nothing here plays: the commands copy these into the project.
import { layerKinds } from '../stages.js';
import '../layers.js';
import { Layer, uniqueName, kindLabel } from '../stack.js';
import { socketsFor } from './items.js';

// a layer of a kind, its settings over the kind's defaults
const layer = (kind, settings = {}, name = kindLabel(kind)) => Layer.parse({ kind, name, settings: layerKinds.get(kind).settings.parse(settings) });
const hands = (space, timing, extra = {}) => [
  layer('reach', { part: 'RightWrist', space, timing, ...extra, ...(space === 'socket' && { socket: 'right' }) }, 'Right Hand'),
  layer('reach', { part: 'LeftWrist', space, timing, ...extra, ...(space === 'socket' && { socket: 'left' }) }, 'Left Hand'),
];
const named = (layers) => layers.reduce((out, l) => [...out, { ...l, name: uniqueName(out, l.name) }], []);
const use = { input: 'button', button: 'use' };

export const RULE_PRESETS = {
  sit: {
    label: 'Sit on Seats', describe: 'Sit on a chair or any surface at sitting height near the body on use; stand up on use, or walk off with the stick',
    rules: {
      sit: { action: 'sit', situation: 'seat', height: [0.3, 0.6], distance: 1.5, ...use, label: 'Sit', hold: true },
      stand: { action: 'stand', situation: 'seated', ...use, label: 'Stand Up' },
      'stand-to-walk': { action: 'stand', situation: 'seated', input: 'stick' },
    },
  },
  touch: {
    label: 'Touch Things', describe: 'Reach for a thing marked to touch within reach on use, the hand drawn onto it at the reach\'s peak',
    rules: { touch: { action: 'reach', situation: 'touch', height: [0.3, 2.4], distance: 1.6, ...use, label: 'Touch', layers: named(hands('found', 'peak', { chain: 6, steps: 12 })) } },
  },
  // (made as a user would: Touch Things duplicated in the Node Editor, then edited; docs/high-five.md)
  'high-five': {
    label: 'High Five', describe: 'High five a raised hand marked high-five at 1.2 to 2 m within reach on use: the right hand meets it palm ahead, quickly, holds a moment and springs back, the body leaning in',
    // (pinned to HOLD's one-handed right reaches: the others lift both arms or reach left)
    rules: { 'high-five': { action: 'reach', situation: 'touch', tag: 'high-five', height: [1.2, 2], distance: 1.6, ...use, label: 'High Five',
      moves: ['HOLD SingleHandAR_000@133.63', 'HOLD SingleHandAR_002@68.47', 'HOLD SingleHandAR_003@231.07'], layers: named([
      layer('transform-bone', { bone: 'spine', rotation: [8, 0, 0], space: 'character' }, 'Lean In'),
      layer('reach', { part: 'RightWrist', space: 'found', timing: 'strike', palm: 'ahead', chain: 6, steps: 12 }, 'Right Hand'),
    ]) } },
  },
  carry: {
    label: 'Pick Up and Carry', describe: 'Pick up an item on use, carry it with the hands on its sockets, leaning against its mass, and put it down on use',
    rules: {
      // (carrying first: its hands and balance hold the item, which a pick and a put then take over from, so neither pulls against them)
      carry: { action: 'none', situation: 'carrying', input: 'auto', layers: named([...hands('socket', 'blend'), layer('balance', { ease: 0.15 })]) },
      pick: { action: 'pick', situation: 'item', height: [0, 1.2], distance: 1.5, ...use, label: 'Pick Up', layers: named(hands('socket', 'grab')) },
      put: { action: 'put', situation: 'carrying', ...use, label: 'Put Down', layers: named(hands('socket', 'release')) },
    },
  },
  sneak: {
    label: 'Sneak', describe: 'Crouch and creep while sneak is held: the sneak style over the walk',
    rules: { sneak: { action: 'none', situation: 'none', input: 'held', button: 'sneak', layers: [{ ...layer('style', { style: 'sneak', play: 'pose' }, 'Sneak'), weight: 0.65 }] } },
    styles: { sneak: { from: 'clips', clips: ['generated/sneak_crouch_walk_s42_clean.bvh', 'generated/sneak_crouch_walk_s7_clean.bvh'], neutral: ['100style/Neutral_FW.bvh', 'hold/S0_normal_walk_0.bvh', 'hold/S0_normal_walk_1.bvh'] } },
  },
  wade: {
    label: 'Wade', describe: 'Walk into water from 0.3 m deep, carried at chest depth (1.25 m) as the water deepens',
    rules: { wade: { action: 'none', situation: 'water', height: [0.3, 1.25], input: 'auto' } },
  },
};

export const ITEM_PRESETS = {
  crate: { label: 'Crate', describe: 'A wooden crate, held by its sides in both hands', values: { size: [0.7, 0.4, 0.45], mass: 8, sockets: socketsFor([0.7, 0.4, 0.45]), hold: { ahead: 0.2, below: 0.3, ease: 0.1 } } },
  box: { label: 'Box', describe: 'A small cardboard box, light, held close', values: { size: [0.4, 0.3, 0.3], mass: 2, sockets: socketsFor([0.4, 0.3, 0.3]), hold: { ahead: 0.15, below: 0.35 } } },
};

export const CHARACTER_PRESETS = {
  townsperson: { label: 'Townsperson', describe: 'Walks the town, sits, touches things, gives high fives, carries a crate, sneaks and wades', rules: ['sit', 'touch', 'high-five', 'carry', 'sneak', 'wade'], items: ['crate'] },
};
