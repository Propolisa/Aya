// How the 3D views navigate, as Blender's Keymap, Input and Navigation preferences: the keymap preset their navigation
// keys come from (viewport/navigation-keys.js), the laptop's emulations (ui/input/emulate.js), and Auto Perspective.
import { z } from 'zod';

export const KEYMAP_PRESETS = { blender: 'Blender' };
export const Navigation = z.object({
  keymapPreset: z.enum(Object.keys(KEYMAP_PRESETS)).default('blender').meta({ title: 'Keymap Preset', description: "Whose 3D editor the views' navigation keys follow", names: KEYMAP_PRESETS }),
  emulate3Button: z.boolean().default(false).meta({ title: 'Emulate 3 Button Mouse', description: 'Alt and the left button act as the middle button, for a mouse or trackpad without one' }),
  emulateNumpad: z.boolean().default(false).meta({ title: 'Emulate Numpad', description: "The top row's digits, minus and equals act as the numpad's keys, for a keyboard without one" }),
  autoPerspective: z.boolean().default(true).meta({ title: 'Auto Perspective', description: 'A front, side, top or bottom view turns orthographic, and orbiting away turns it back to perspective' }),
});
