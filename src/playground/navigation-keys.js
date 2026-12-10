// The 3D views' navigation keys by keymap preset (Preferences > Keymap > Preset): another 3D editor's are one more
// entry here. The chosen preset's fill the '3D View Navigation' keymap; a person's own changes to it are kept as any
// keymap's (ui/input/keymap.js).
import { watchEffect } from 'vue';
import { defineKeymap } from '@/ui/registry.js';
import { prefs } from '@/ui/preferences/preferences.js';

const axis = (type) => ['view3d.view_axis', { type }], orbit = (type) => ['view3d.view_orbit', { type }], pan = (type) => ['view3d.view_pan', { type }];
export const NAVIGATION_KEYS = {
  // Blender's, numpad and all: on a keyboard without one, Preferences > Keymap > Emulate Numpad, or ` for the views
  blender: [
    ['MIDDLEMOUSE', 'view3d.rotate'], ['shift MIDDLEMOUSE', 'view3d.move'], ['ctrl MIDDLEMOUSE', 'view3d.zoom'],
    ['WHEELUPMOUSE', 'view3d.zoom', { delta: 1 }], ['WHEELDOWNMOUSE', 'view3d.zoom', { delta: -1 }],
    ['TRACKPADPAN', 'view3d.rotate'], ['shift TRACKPADPAN', 'view3d.move'], ['ctrl TRACKPADPAN', 'view3d.zoom'], ['TRACKPADZOOM', 'view3d.zoom'],
    ['NUMPAD_PLUS', 'view3d.zoom', { delta: 1 }], ['NUMPAD_MINUS', 'view3d.zoom', { delta: -1 }],
    ['HOME', 'view3d.view_selected'], ['NUMPAD_PERIOD', 'view3d.view_selected'],
    ['NUMPAD_0', 'view3d.camera_set', { mode: 'follow' }],
    ['NUMPAD_1', ...axis('front')], ['ctrl NUMPAD_1', ...axis('back')], ['NUMPAD_3', ...axis('right')], ['ctrl NUMPAD_3', ...axis('left')],
    ['NUMPAD_7', ...axis('top')], ['ctrl NUMPAD_7', ...axis('bottom')], ['NUMPAD_5', 'view3d.view_persportho'],
    ['NUMPAD_4', ...orbit('left')], ['NUMPAD_6', ...orbit('right')], ['NUMPAD_8', ...orbit('up')], ['NUMPAD_2', ...orbit('down')], ['NUMPAD_9', ...orbit('opposite')],
    ['ctrl NUMPAD_4', ...pan('left')], ['ctrl NUMPAD_6', ...pan('right')], ['ctrl NUMPAD_8', ...pan('up')], ['ctrl NUMPAD_2', ...pan('down')],
    ['shift NUMPAD_4', 'view3d.view_roll', { angle: -15 }], ['shift NUMPAD_6', 'view3d.view_roll', { angle: 15 }],
    ['ACCENT_GRAVE', 'wm.call_menu', { name: 'VIEW3D_MT_view_viewpoint' }],
  ],
};
watchEffect(() => defineKeymap('3D View Navigation', NAVIGATION_KEYS[prefs.keymapPreset] ?? NAVIGATION_KEYS.blender));
