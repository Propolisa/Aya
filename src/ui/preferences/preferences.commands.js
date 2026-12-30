// The preferences as commands, so a menu, F3, a key, a script and the assistant change them alike: the theme, the
// resolution scale and the keymap. They belong to this device (localStorage), not the project, so undo leaves them alone.
import { changesTo } from '@/core/doc.js';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineMenu, keymaps, menus } from '@/ui/registry.js';
import { keymapItems, restoreKey, restoreKeymap, setKey } from '@/ui/input/keymap.js';
import { keyText, parseKeys } from '@/ui/input/keys.js';
import { labelOf } from '@/ui/input/invoke.js';
import { humanize } from '@/ui/props/schema.js';
import { inView, showTemporary } from '@/ui/screen/screen.js';
import { SECTIONS, prefs, resetAsked, showSection } from './preferences.js';
import { THEMES } from './themes.js';
import { PREFERENCES, UNTOUCHED, resetPreferences } from '@/store/device.js';
import { saving } from '@/aya.js';
import { newProject } from '@/store/projects.js';
import { Navigation } from './navigation.js';
import { QUALITIES, setQuality } from '@/clips/captured.js';

defineCommand({
  name: 'screen.userpref_show', label: 'Preferences', describe: 'Show the Preferences editor at a section: Interface, Keymap, Input, Assistant, Save & Load, Storage or System', effect: 'view',
  doc: 'It opens over the whole screen until Back to Previous, as Blender\'s Preferences set to open in a maximized area. An area already showing the Preferences editor switches section instead.',
  input: z.object({ section: z.enum(SECTIONS.map((s) => s.id)).optional().meta({ description: SECTIONS.map((s) => `${s.id}: ${s.describe}`).join('; ') }) }),
  run: (_, { section }) => { if (section) showSection(section); if (!inView('preferences')) showTemporary('preferences'); },
});

export const Theme = z.enum(THEMES.map((t) => t.id)).meta({ description: 'The look and feel of the whole interface: its colours, corners, glass, glow and motion', names: Object.fromEntries(THEMES.map((t) => [t.id, t.label])), descriptions: Object.fromEntries(THEMES.map((t) => [t.id, t.describe])) });
export const Scheme = z.enum(['dark', 'light', 'system']).meta({ title: 'Scheme', description: 'The theme dark or light, or as the system is', descriptions: { dark: 'Light text on dark', light: 'Dark text on light', system: 'Dark or light as the system is set, following it as it changes' } });
export const Background = z.enum(['animated', 'still']).default('animated').meta({ title: 'Background', description: "The theme's image behind the areas, where it has one that moves (XBokkes)", descriptions: { animated: 'Its glows drift and breathe slowly, held still when the system asks for less motion', still: 'Held as drawn' } });
defineCommand({ name: 'preferences.theme_set', label: 'Theme', describe: 'Show the interface in a theme (Blender, XBokkes, Paper or Synth), dark, light or as the system is, its background animated or still', effect: 'view',
  input: z.object({ theme: Theme.optional(), scheme: Scheme.optional(), background: Background.optional() }),
  run: (_, { theme, scheme, background }) => { if (theme) prefs.theme = theme; if (scheme) prefs.scheme = scheme; if (background) prefs.background = background; } });

export const Scale = z.number().min(0.5).max(2).default(1).meta({ title: 'Resolution Scale', description: 'The size of the whole interface: its text, widgets, headers and regions', step: 0.05, precision: 2 });
defineCommand({ name: 'preferences.ui_scale_set', label: 'Resolution Scale', describe: 'Make the whole interface larger or smaller, 1 being Blender\'s size', effect: 'view',
  doc: 'As Blender\'s Resolution Scale: text, widgets, headers and side regions grow together, from 0.5 to 2.',
  input: z.object({ scale: Scale }), run: (_, { scale }) => { prefs.scale = scale; } });

export const Density = z.number().min(0.75).max(1.5).default(1).meta({ title: 'Density', description: 'How much room the interface gives: its rows, headers, menus and gaps tighter or roomier, text the same size', step: 0.05, precision: 2 });
defineCommand({ name: 'preferences.density_set', label: 'Density', describe: 'Make the interface more compact or roomier without changing its text size, 1 being the spacing Blender has', effect: 'view',
  input: z.object({ density: Density }), run: (_, { density }) => { prefs.density = density; } });

export const Zoom = z.number().min(0.1).max(4).default(1).meta({ title: 'Zoom Sensitivity', description: 'How far a wheel step or a pinch zooms the 3D views, 1 being a tenth of the distance a step', step: 0.05, precision: 2 });
defineCommand({ name: 'preferences.zoom_set', label: 'Zoom Sensitivity', describe: 'Make the wheel and pinch zoom the 3D views in smaller or larger steps', effect: 'view',
  input: z.object({ zoom: Zoom }), run: (_, { zoom }) => { prefs.zoom = zoom; } });

export const Shadows = z.enum(['off', 'low', 'medium', 'high']).default('medium').meta({ title: 'Shadows', description: 'How the 3D views draw shadows: cascaded shadow maps over what the camera sees, finer and farther the higher', descriptions: {
  off: 'No shadows: the fastest', low: 'Two cascades out to 40 m with hard edges', medium: 'Three cascades out to 70 m with soft edges', high: 'Four larger cascades out to 90 m with soft edges' } });
export const MotionQuality = z.enum(QUALITIES).default('default').meta({ title: 'Motion Quality', description: "How captured Clips play, each quality made from the captured channels: Draft on this device when first played (Default meanwhile), Default as the take is kept, Full the channels themselves", descriptions: {
  draft: 'The fewest components: the lightest to play', default: 'As kept in the project: indistinguishable from the capture', full: 'Every channel as captured, uncompressed' } });
defineCommand({ name: 'preferences.motion_quality_set', label: 'Motion Quality', describe: 'Play captured Clips at Draft, Default or Full quality, on this device', effect: 'view',
  input: z.object({ quality: MotionQuality }), run: (_, { quality }) => setQuality(quality) });
defineCommand({ name: 'preferences.shadows_set', label: 'Shadows', describe: 'Draw shadows off, or at low, medium or high quality: lower is faster', effect: 'view',
  input: z.object({ shadows: Shadows }), run: (_, { shadows }) => { prefs.shadows = shadows; } });

export const Backend = z.enum(['webgl2', 'webgpu']).default('webgl2').meta({ title: 'Backend', description: 'What the 3D views draw with, and cloth and hair run on when on the GPU. Applies when Aya is loaded again', descriptions: {
  webgl2: 'WebGL 2: every browser', webgpu: 'WebGPU where the browser has it, else WebGL 2' } });
defineCommand({ name: 'preferences.backend_set', label: 'Backend', describe: 'Draw the 3D views with WebGL 2 or WebGPU, from the next load', effect: 'view',
  input: z.object({ backend: Backend }), run: (_, { backend }) => { prefs.backend = backend; } });

export const Semantic = z.boolean().default(true).meta({ title: 'Semantic Search', description: 'A clip search also finds clips by meaning, below the exact matches (dev server tool, research model, never exported)' });
defineCommand({ name: 'preferences.semantic_set', label: 'Semantic Search', describe: 'Turn finding clips by meaning in the clip search on or off', effect: 'view',
  input: z.object({ semantic: Semantic }), run: (_, { semantic }) => { prefs.semantic = semantic; } });

defineCommand({ name: 'preferences.navigation_set', label: 'Navigation', describe: "Set how the 3D views navigate: the keymap preset, the laptop's emulations, Auto Perspective", effect: 'view',
  input: changesTo(Navigation), run: (_, settings) => { Object.assign(prefs, settings); } });

defineMenu({ id: 'USERPREF_MT_theme', label: 'Theme', items: () => [
  ...THEMES.map((t) => ({ command: 'preferences.theme_set', label: t.label, description: t.describe, input: { theme: t.id }, checked: prefs.theme === t.id })), '-',
  ...['dark', 'light', 'system'].map((scheme) => ({ command: 'preferences.theme_set', label: humanize(scheme), input: { scheme }, checked: prefs.scheme === scheme })),
] });

// ---- the keymap
const KeymapName = z.string().meta({ description: 'A keymap by name, as preferences.keymaps lists them: Window, Screen, Outliner...' });
const ItemId = z.string().meta({ description: 'A keymap item by id, its command and input as preferences.keymaps lists them: ed.undo {} or screen.workspace_cycle {"direction":"next"}' });
const fail = (message) => { throw new CommandError(message); };
const keymapNamed = (name) => (keymaps.has(name) ? name : fail(`no keymap ${name}; keymaps: ${[...keymaps.keys()].join(', ')}`));
const itemOf = (keymap, id) => keymapItems(keymapNamed(keymap)).find((i) => i.id === id) ?? fail(`no item ${id} in the ${keymap} keymap`);

// an item as the keymap editor names it: its command's label (a menu's own for Call Menu) and the input that sets it apart
const detailOf = (input) => Object.entries(input).map(([k, v]) => (typeof v === 'string' ? humanize(v) : v === true ? humanize(k) : `${humanize(k)} ${v}`)).join(', ');
export const describeItem = (item) => (item.command === 'wm.call_menu'
  ? { label: menus.get(item.input.name)?.label ?? item.input.name, detail: 'Menu' }
  : { label: labelOf(item.command), detail: detailOf(item.input) });

defineCommand({
  name: 'preferences.keymaps', label: 'Keymaps', describe: 'List the keymaps, or one, with each item\'s id, what it runs and its keys', effect: 'read',
  input: z.object({ keymap: KeymapName.optional() }),
  run: (_, { keymap }) => (keymap ? [keymapNamed(keymap)] : [...keymaps.keys()]).map((name) => ({ keymap: name,
    items: keymapItems(name).map((i) => ({ id: i.id, ...describeItem(i), keys: i.keys, shown: i.binding ? keyText(i.binding) : 'None', changed: i.keys !== i.defaults })) })),
});

defineCommand({
  name: 'preferences.keyitem_set', label: 'Set Keys', describe: 'Bind a keymap item to other keys, or unbind it with none', effect: 'view',
  doc: 'Keys as Blender names them: ctrl Z, shift A, F3, ctrl COMMA, LEFTMOUSE click, ctrl RIGHTMOUSE drag, WHEELUPMOUSE. A word after the key is the event (click, double, drag, release; press when left out), and repeat lets a held key repeat. They are kept on this device (localStorage aya:keymap) and preferences.keyitem_restore brings an item\'s own back.',
  input: z.object({ keymap: KeymapName, item: ItemId, keys: z.string().meta({ description: 'The keys, e.g. shift ctrl Z; empty unbinds the item' }) }),
  run: (_, { keymap, item, keys }) => {
    itemOf(keymap, item);
    if (keys.trim() && !parseKeys(keys).type) fail(`${keys} names no key: give one after the modifiers, as in ctrl Z`);
    setKey(keymap, item, keys.trim());
  },
});

defineCommand({ name: 'preferences.keyitem_restore', label: 'Restore Item', describe: 'Bring a keymap item\'s own keys back', effect: 'view',
  input: z.object({ keymap: KeymapName, item: ItemId }), run: (_, { keymap, item }) => { itemOf(keymap, item); restoreKey(keymap, item); } });

defineCommand({ name: 'preferences.keymap_restore', label: 'Restore', describe: 'Bring a keymap\'s own keys back, or every keymap\'s when none is named', effect: 'view',
  input: z.object({ keymap: KeymapName.optional() }), confirm: (_, { keymap }) => (keymap ? `Restore the ${keymap} keymap?` : 'Restore every keymap?'),
  run: (_, { keymap }) => restoreKeymap(keymap && keymapNamed(keymap)) });

defineCommand({ name: 'app.reset_preferences', label: 'Reset to Factory Defaults', effect: 'destructive',
  describe: 'Bring this browser\'s preferences back to their defaults and open a fresh project from the General template; your projects and their recovery snapshots stay',
  doc: `As Blender's Load Factory Preferences, for this browser only. It resets: ${PREFERENCES.map((p) => p.label).join(', ')}. It keeps: ${UNTOUCHED.join(', ')}.`,
  input: z.object({}), invoke: () => { resetAsked.value = true; },
  run: async () => { await saving.openSavedNext(); resetPreferences(); await newProject('default').catch(() => location.reload()); } });

export const Sounds = z.boolean().default(true).meta({ title: 'Interface Sounds', description: 'Short chirps as menus open and close and their buttons are chosen, as a console’s' });
export const Volume = z.number().min(0).max(1).default(0.5).meta({ title: 'Volume', description: 'How loud the interface sounds are' });
defineCommand({ name: 'preferences.sounds_set', label: 'Interface Sounds', describe: 'Turn the interface sounds on or off, and set how loud they are', effect: 'view',
  input: z.object({ sounds: Sounds.optional(), volume: Volume.optional() }), run: (_, { sounds, volume }) => { if (sounds !== undefined) prefs.sounds = sounds; if (volume !== undefined) prefs.volume = volume; } });
