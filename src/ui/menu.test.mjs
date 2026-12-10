// node --import ./scripts/node-vite.mjs src/ui/menu.test.mjs: keys typed ahead of a menu being drawn (a script's, or a
// fast hand's) open its sub-menus, which are placed beside their rows once drawn; rows are found by their index, so
// separators before them do not shift them.
import assert from 'node:assert/strict';
import { defineMenu } from './registry.js';
import { activate, levels, openMenu, place, closeMenus } from './menu.js';

globalThis.Element = class {}; globalThis.innerWidth = 1000; globalThis.innerHeight = 800;
const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
// a drawn menu: its frame, and its rows by index (separators skipped) 22 px apart
const drawn = (menu, frame) => {
  const rows = menu.rows.flatMap((r, i) => (r.separator ? [] : [i])), top = (i) => frame.top + 4 + 22 * rows.indexOf(i);
  menu.el = { offsetWidth: frame.width, offsetHeight: frame.height, getBoundingClientRect: () => frame,
    querySelector: (s) => { const i = +s.match(/data-row="(\d+)"/)?.[1]; return rows.includes(i) ? { offsetTop: top(i) - frame.top, offsetHeight: 22, getBoundingClientRect: () => rect(frame.left, top(i), frame.width, 22) } : null; } };
  return menu.el;
};

defineMenu({ id: 'TEST_MT_sub', label: 'More', items: () => [{ label: 'Deep', run: () => {} }] });
defineMenu({ id: 'TEST_MT_main', label: 'Main', items: () => [{ label: 'One', run: () => {} }, '-', { label: 'Two', run: () => {} }, '-', { menu: 'TEST_MT_sub' }] });

openMenu('TEST_MT_main', { x: 100, y: 100 });
assert.doesNotThrow(() => activate(0, 4, true), 'a sub-menu opens before its menu is drawn');
assert.equal(levels.length, 2);
assert.equal(levels[1].active, 0, 'opened from the keys, its first row is active');

// drawn in order, as the overlay mounts them: the menu, then its sub-menu beside the sub-menu's row
drawn(levels[0], rect(50, 60, 160, 100));
const sub = place(levels[1], drawn(levels[1], rect(0, 0, 120, 30)));
assert.deepEqual([sub.left, sub.top], ['209px', `${60 + 4 + 22 * 2 - 4}px`], "the third row's sub-menu, past two separators");

closeMenus();
const popup = openMenu('TEST_MT_main', { x: 300, y: 300 });
popup.active = 2;
assert.equal(place(popup, drawn(popup, rect(0, 0, 160, 100))).top, `${300 - (4 + 22 + 11)}px`, 'a popup puts the pointer on its active row');
closeMenus();
console.log('menu: all passed');
