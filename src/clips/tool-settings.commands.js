// The tool settings' commands: Proportional and Temporal Editing on and off and how they reach (tool-settings.js), and
// the falloff menu Shift O opens, as Blender's
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { changesTo } from '@/core/doc.js';
import { defineMenu } from '@/ui/registry.js';
import { watch } from 'vue';
import { overlays } from '@/playground/overlays.js';
import { AUTO_KEY_SETS, FALLOFFS, ToolSettings, toolSettings } from './tool-settings.js';

// (Temporal Editing turned on shows what it reaches: the ghosts and Motion Curves, with the overlays on)
watch(() => toolSettings.temporal, (on) => { if (on) Object.assign(overlays, { show: true, onion: true, onionGhosts: true, onionCurves: true }); });

defineCommand({
  name: 'tool.settings_set', label: 'Tool Settings', effect: 'view',
  describe: 'Set how an edit reaches beyond the selection: Proportional Editing in space and Temporal Editing in time, each with its falloff and size',
  input: changesTo(ToolSettings), run: (_, settings) => Object.assign(toolSettings, settings),
});
const TOGGLES = ['proportional', 'proportionalConnected', 'proportionalProjected', 'temporal', 'temporalAlongPath', 'autoKey', 'autoIk'];
defineCommand({
  name: 'tool.settings_toggle', label: 'Toggle Tool Setting', effect: 'view',
  describe: 'Turn a tool setting on or off: Proportional Editing (O), Connected Only (Alt O), Projected from View, Temporal Editing (Shift Alt O), Along Path, Auto Keying, Auto IK',
  input: z.object({ setting: z.enum(TOGGLES) }),
  run: (_, { setting }) => { toolSettings[setting] = !toolSettings[setting]; return toolSettings[setting]; },
});
for (const [id, setting, label] of [['VIEW3D_MT_proportional_falloff', 'proportionalFalloff', 'Proportional Falloff'], ['VIEW3D_MT_temporal_falloff', 'temporalFalloff', 'Temporal Falloff']]) {
  defineMenu({ id, label, items: () => Object.entries(FALLOFFS).map(([falloff, f]) => ({ command: 'tool.settings_set', input: { [setting]: falloff }, label: f.label, checked: toolSettings[setting] === falloff })) });
}
// (the keys, in every editor that edits a Clip)
export const TOOL_SETTING_KEYS = [
  ['O', 'tool.settings_toggle', { setting: 'proportional' }], ['alt O', 'tool.settings_toggle', { setting: 'proportionalConnected' }],
  ['shift O', 'wm.call_menu', { name: 'VIEW3D_MT_proportional_falloff' }], ['shift alt O', 'tool.settings_toggle', { setting: 'temporal' }],
];
// Clip > Auto Keying: on or off, and which bones it keys
defineMenu({ id: 'CLIP_MT_auto_keying', label: 'Auto Keying', items: () => [{ command: 'tool.settings_toggle', input: { setting: 'autoKey' }, label: 'Auto Keying', checked: toolSettings.autoKey }, '-',
  ...Object.entries(AUTO_KEY_SETS).map(([scope, label]) => ({ command: 'tool.settings_set', input: { autoKeyScope: scope }, label, checked: toolSettings.autoKeyScope === scope }))] });
