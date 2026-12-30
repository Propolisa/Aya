// The Preferences editor (Edit > Preferences, Ctrl Comma): Interface, Keymap, Input, Assistant, Save & Load,
// Storage and System, each a section of panels.
import { h } from 'vue';
import { liveSetting } from '@/ui/props/live.js';
import { Settings } from '@lucide/vue';
import { defineEditor, definePanel } from '@/ui/registry.js';
import { run } from '@/aya.js';
import Row from '@/ui/props/Row.vue';
import PreferencesEditor from './PreferencesEditor.vue';
import KeymapPanel from './KeymapPanel.vue';
import ConfigPanel from './ConfigPanel.vue';
import { prefs } from './preferences.js';
import { Navigation } from './navigation.js';
import { Backend, Background, Density, MotionQuality, Scale, Scheme, Semantic, Shadows, Sounds, Theme, Volume, Zoom } from './preferences.commands.js';
import { quality as motionQuality } from '@/clips/captured.js';

defineEditor({ id: 'preferences', name: 'Preferences', icon: Settings, group: 'Data', main: PreferencesEditor });

const attempt = (name, input) => run(name, input).catch(() => {});
// preferences as property rows, each of holder[key] by its schema: a dragged value shows as it goes, Esc puts the one
// before back, and the value let go of runs the command (or the command named for its key) with { [key]: value }
export function rows(holder, command, schemas) {
  const live = liveSetting(holder, (key, v) => attempt(command[key] ?? command, { [key]: v }));
  const row = ([key, schema]) => h(Row, { key, name: key, schema, modelValue: holder[key], ...live(key) });
  return { render: () => h('div', { class: 'flex flex-col gap-1' }, Object.entries(schemas).map(row)) };
}
definePanel({ id: 'USERPREF_PT_interface_display', editor: 'preferences', region: 'main', category: 'interface', label: 'Display',
  component: rows(prefs, { scale: 'preferences.ui_scale_set', density: 'preferences.density_set' }, { scale: Scale, density: Density }) });
definePanel({ id: 'USERPREF_PT_theme', editor: 'preferences', region: 'main', category: 'interface', label: 'Theme', component: rows(prefs, 'preferences.theme_set', { theme: Theme, scheme: Scheme, background: Background }) });
definePanel({ id: 'USERPREF_PT_viewport_quality', editor: 'preferences', region: 'main', category: 'interface', label: 'Viewport', component: rows(prefs, 'preferences.shadows_set', { shadows: Shadows }) });
// (a holder whose `quality` is the motion quality, for rows to read and set)
const motion = { get quality() { return motionQuality.value; }, set quality(q) { motionQuality.value = q; } };
definePanel({ id: 'USERPREF_PT_motion_quality', editor: 'preferences', region: 'main', category: 'interface', label: 'Motion', component: rows(motion, 'preferences.motion_quality_set', { quality: MotionQuality }) });
const NAVIGATION = 'preferences.navigation_set', { keymapPreset, emulate3Button, emulateNumpad, autoPerspective } = Navigation.shape;
definePanel({ id: 'USERPREF_PT_navigation_zoom', editor: 'preferences', region: 'main', category: 'interface', label: 'Navigation',
  component: rows(prefs, { zoom: 'preferences.zoom_set', autoPerspective: NAVIGATION }, { zoom: Zoom, autoPerspective }) });
definePanel({ id: 'USERPREF_PT_sounds', editor: 'preferences', region: 'main', category: 'interface', label: 'Sounds', component: rows(prefs, 'preferences.sounds_set', { sounds: Sounds, volume: Volume }) });
definePanel({ id: 'USERPREF_PT_search', editor: 'preferences', region: 'main', category: 'interface', label: 'Search', component: rows(prefs, 'preferences.semantic_set', { semantic: Semantic }) });
definePanel({ id: 'USERPREF_PT_system_backend', editor: 'preferences', region: 'main', category: 'system', label: 'Backend', component: rows(prefs, 'preferences.backend_set', { backend: Backend }) });
definePanel({ id: 'USERPREF_PT_keymap_preset', editor: 'preferences', region: 'main', category: 'keymap', label: 'Preset', component: rows(prefs, NAVIGATION, { keymapPreset }) });
definePanel({ id: 'USERPREF_PT_input_emulation', editor: 'preferences', region: 'main', category: 'keymap', label: 'Emulation', component: rows(prefs, NAVIGATION, { emulate3Button, emulateNumpad }) });
definePanel({ id: 'USERPREF_PT_keymap', editor: 'preferences', region: 'main', category: 'keymap', label: 'Keymap', hideHeader: true, component: KeymapPanel });
definePanel({ id: 'USERPREF_PT_assistant', editor: 'preferences', region: 'main', category: 'assistant', label: 'Assistant', component: ConfigPanel });
