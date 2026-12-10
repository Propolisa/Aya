// node src/ui/input/input.test.mjs
import assert from 'node:assert/strict';
import { parseKeys, matches, keyText, keyType, keysOf } from './keys.js';
import { defineKeymap, defineEditor, ui } from '../registry.js';
import { keymap, keymapItems, keyFor, bindings, activeKeymaps, itemId, overrides, setKey, restoreKey, restoreKeymap } from './keymap.js';

const press = (type, mods = {}) => ({ type, value: 'PRESS', shift: false, ctrl: false, alt: false, ...mods });

assert.deepEqual(parseKeys('shift ctrl Z'), { type: 'Z', value: 'PRESS', shift: true, ctrl: true, alt: false, any: false, repeat: false });
assert.equal(parseKeys('LEFTMOUSE drag').value, 'CLICK_DRAG');
assert.equal(parseKeys('ctrl ,').type, 'COMMA');
assert.equal(parseKeys('1').type, 'ONE');
assert.ok(parseKeys('any ESC').any);
assert.equal(parseKeys('SPACE any').value, 'ANY');

assert.ok(matches(parseKeys('ctrl Z'), press('Z', { ctrl: true })));
assert.ok(!matches(parseKeys('ctrl Z'), press('Z', { ctrl: true, shift: true })), 'modifiers match exactly');
assert.ok(matches(parseKeys('any ESC'), press('ESC', { shift: true })));
assert.ok(!matches(parseKeys('ctrl Z'), { ...press('Z', { ctrl: true }), repeat: true }), 'a held key repeats only where asked');
assert.ok(matches(parseKeys('ctrl Z repeat'), { ...press('Z', { ctrl: true }), repeat: true }));
assert.ok(!matches(parseKeys('LEFTMOUSE click'), press('LEFTMOUSE')));

for (const keys of ['shift ctrl Z', 'ctrl Z repeat', 'LEFTMOUSE drag', 'any ESC', 'SPACE any', 'shift LEFTMOUSE double', 'COMMA']) assert.equal(keysOf(parseKeys(keys)), keys);
assert.equal(keyText(parseKeys('shift ctrl Z')), 'Shift Ctrl Z');
assert.equal(keyText(parseKeys('ctrl ,')), 'Ctrl ,');
assert.equal(keyText(parseKeys('NUMPAD_PERIOD')), 'Numpad .');
assert.equal(keyText(parseKeys('ctrl RIGHTMOUSE drag')), 'Ctrl RMB Drag');
assert.equal(keyType({ key: 'z', code: 'KeyY' }), 'Z', 'letters as the layout types them');
assert.equal(keyType({ key: '!', code: 'Digit1' }), 'ONE');
assert.equal(keyType({ key: '.', code: 'NumpadDecimal' }), 'NUMPAD_PERIOD');

defineKeymap('Test', [['A', 'test.select_all', { action: 'select' }], ['alt A', 'test.select_all', { action: 'deselect' }], ['ctrl A', 'test.select_all', { action: 'select' }], ['LEFTMOUSE click', 'test.pick']]);
defineKeymap('Window', [['ctrl Z', 'ed.undo']]);
defineEditor({ id: 'test', name: 'Test', icon: '', main: null, keymaps: ['Test'] });
ui.editor = 'test'; ui.region = 'main';
assert.deepEqual(activeKeymaps(), ['Test', 'Screen', 'Window']);
ui.region = 'header';
assert.deepEqual(activeKeymaps(), ['Screen', 'Window'], "an editor's keys act in its main region only");
ui.region = 'main';
assert.deepEqual(bindings(activeKeymaps(), press('A', { alt: true })).map((i) => i.input), [{ action: 'deselect' }]);
assert.equal(keyFor('test.select_all', { action: 'select' }), 'A', 'the first binding, a key before a mouse button');
assert.equal(keyFor('ed.undo'), 'Ctrl Z');
assert.equal(keyFor('test.pick'), 'LMB');
defineKeymap('Test Gestures', [['LEFTMOUSE drag', 'test.box'], ['B', 'test.box']]);
assert.equal(keyFor('test.box'), 'B', 'a key before a mouse button, also when the mouse binding comes first');
assert.equal(keyFor('nothing.bound'), '');
assert.equal(itemId('x.y', { b: 1, a: 2 }), 'x.y {"a":2,"b":1}');

overrides.value = { Test: { [itemId('test.select_all', { action: 'select' })]: 'shift S', 'test.zoom {"delta":1}': 'ctrl EQUAL', [`${itemId('test.select_all', { action: 'select' })} #2`]: '' } };
assert.equal(keyFor('test.select_all', { action: 'select' }), 'Shift S', 'a person rebinds an item');
assert.equal(keyFor('test.zoom', { delta: 1 }), 'Ctrl =', 'and adds one');
assert.equal(keymap('Test').filter((i) => i.command === 'test.select_all').length, 2, 'and unbinds the second Ctrl A');

// rebinding as Preferences > Keymap does: by item id, an unbound item listed still, its own keys dropping the change
overrides.value = {};
const selectAll = itemId('test.select_all', { action: 'select' });
setKey('Test', selectAll, 'shift S');
assert.equal(keyFor('test.select_all', { action: 'select' }), 'Shift S');
setKey('Test', `${selectAll} #2`, '');
assert.equal(keymapItems('Test').find((i) => i.id === `${selectAll} #2`).keys, '', 'an unbound item is still listed');
assert.ok(!keymap('Test').some((i) => i.id === `${selectAll} #2`), 'but no longer bound');
setKey('Test', selectAll, 'A');
assert.deepEqual(overrides.value, { Test: { [`${selectAll} #2`]: '' } }, 'its own keys again are no change');
restoreKey('Test', `${selectAll} #2`);
assert.deepEqual(overrides.value.Test, {});
setKey('Test', selectAll, 'Q'); setKey('Window', itemId('ed.undo'), 'ctrl U');
restoreKeymap('Test');
assert.deepEqual(Object.keys(overrides.value), ['Window'], 'one keymap restored');
restoreKeymap();
assert.deepEqual(overrides.value, {}, 'and all of them');
console.log('input: all passed');
