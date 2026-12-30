// This device's preferences, as Blender's: the theme, the resolution scale and when the project is saved, kept in
// localStorage and applied as they change. The keymap's changes are the input system's own (input/keymap.js). The
// Preferences editor shows one section at a time.
import { computed, reactive, ref, watch, watchEffect } from 'vue';
import { layoutOf } from '@/ui/panels/panel-state.js';
import { SaveSettings } from '@/store/saving.js';
import { pref, prefJson, setPref } from '../../store/device.js';
import { themeData } from './themes.js';
import { driftWindow } from '@/themes/drift.js';
import { Navigation } from './navigation.js';

// each field as kept, or its default when missing or broken
const repaired = (schema, kept) => Object.fromEntries(Object.entries(schema.shape).map(([k, s]) => [k, s.safeParse(kept[k]).data ?? s.parse(undefined)]));

// (a theme kept as 'dark' or 'light' from before themes had schemes is Blender's in that scheme)
const keptTheme = pref('aya:theme', 'blender'), oldScheme = ['dark', 'light'].includes(keptTheme) && keptTheme;
// (a touch device, a phone or tablet, starts on the lighter shadows, as its GPU has less to give)
const TOUCH = !!globalThis.matchMedia?.('(pointer: coarse)').matches;
export const prefs = reactive({ theme: oldScheme ? 'blender' : keptTheme, scheme: oldScheme || pref('aya:scheme', 'dark'), scale: +pref('aya:ui-scale', 1) || 1, density: +pref('aya:density', 1) || 1, saving: repaired(SaveSettings, prefJson('aya:saving')),
  zoom: +pref('aya:zoom', 1) || 1, backend: pref('aya:backend', 'webgl2'), semantic: pref('aya:semantic', 'on') !== 'off', shadows: pref('aya:shadows', TOUCH ? 'low' : 'medium'),
  background: pref('aya:background', 'animated'), sounds: pref('aya:sounds', 'on') !== 'off', volume: Math.min(1, Math.max(0, +pref('aya:sound-volume', 0.5))),
  ...repaired(Navigation, prefJson('aya:navigation')) });
// (the 3D views' navigation, kept as one: navigation.js)
const NAVIGATION_PREFS = Object.keys(Navigation.shape);
// (a page to apply them to: Node's tests have none)
const page = globalThis.document?.documentElement;
// (the system's scheme, followed while the scheme is System)
const systemDark = globalThis.matchMedia?.('(prefers-color-scheme: dark)'), system = ref(systemDark?.matches ?? true);
systemDark?.addEventListener('change', (e) => { system.value = e.matches; });
// once the theme's styles apply: the installed app's window takes the top bar's colour, the first paint's colour
// (index.html) gives way to the theme's window, and its image drifts where the theme's does
const showWindow = (drift) => {
  const colour = getComputedStyle(page).getPropertyValue('--topbar').trim(); if (colour) document.querySelector('meta[name=theme-color]')?.setAttribute('content', colour);
  page.style.removeProperty('background'); page.style.removeProperty('color-scheme');
  driftWindow(drift);
};
if (page) watchEffect(() => {
  const data = themeData(prefs.theme, prefs.scheme, system.value);
  Object.assign(page.dataset, data);
  page.style.setProperty('--ui-scale', prefs.scale); page.style.setProperty('--density', prefs.density);
  const drift = prefs.background === 'animated' && data.effects.includes('drift');
  requestAnimationFrame(() => showWindow(drift));
});
watch(() => NAVIGATION_PREFS.map((k) => prefs[k]), (values) => setPref('aya:navigation', Object.fromEntries(NAVIGATION_PREFS.map((k, i) => [k, values[i]]))));
watch(prefs, ({ theme, scale, saving, zoom, semantic }) => {
  setPref('aya:theme', theme); setPref('aya:scheme', prefs.scheme); setPref('aya:ui-scale', scale); setPref('aya:density', prefs.density); setPref('aya:saving', saving); setPref('aya:zoom', zoom); setPref('aya:backend', prefs.backend); setPref('aya:shadows', prefs.shadows); setPref('aya:background', prefs.background); setPref('aya:sounds', prefs.sounds ? 'on' : 'off'); setPref('aya:sound-volume', prefs.volume); setPref('aya:semantic', semantic ? 'on' : 'off');
});

// Help > Reset to Factory Defaults asking first
export const resetAsked = ref(false);

export const SECTIONS = [
  { id: 'interface', label: 'Interface', describe: 'The theme and the size of the interface' },
  { id: 'keymap', label: 'Keymap', describe: 'Every key and mouse button and what it runs' },
  { id: 'input', label: 'Input', describe: 'How players play: their devices, and the keys, buttons and touch widgets bound to each action' },
  { id: 'assistant', label: 'Assistant', describe: 'The model the assistant runs, as aya.config.yaml sets it' },
  { id: 'save', label: 'Save & Load', describe: 'When edits are saved, and recovery snapshots of unsaved ones' },
  { id: 'storage', label: 'Storage', describe: 'Where the project is kept and what it syncs with' },
  { id: 'system', label: 'System', describe: 'What the 3D views draw with' },
];
const shown = layoutOf('preferences', 'main');
export const section = computed(() => (SECTIONS.some((s) => s.id === shown.tab) ? shown.tab : SECTIONS[0].id));
export const showSection = (id) => { shown.tab = id; };
