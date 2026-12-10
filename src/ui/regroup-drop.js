// Dragging an item of a RegroupList: one drop box for every list, the place under the pointer naming the group and
// the place in it the item goes to
import { defineDropBox } from './input/index.js';

const moves = new Map();
let made = 0;
export const lists = { add: (move) => { moves.set(++made, move); return made; }, remove: (id) => moves.delete(id) };
// the list, group and place under the pointer (a group's end off its items), or null
function placeAt(el) {
  const list = el?.closest?.('[data-regroup]'), group = el?.closest?.('[data-regroup-group]'), at = el?.closest?.('[data-regroup-at]');
  return list && group ? { list: +list.dataset.regroup, group: +group.dataset.regroupGroup, at: at ? +at.dataset.regroupAt : undefined } : null;
}
defineDropBox({ id: 'ui.regroup', type: 'regroup',
  poll: ([item], at) => placeAt(at.el)?.list === item.value.list,
  label: ([item]) => `Move ${item.label}`,
  drop: ([item], at) => { const p = placeAt(at.el); moves.get(p.list)?.(item.value.item, p.group, p.at); } });
