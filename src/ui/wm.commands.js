// The window manager's commands, as Blender's wm operators: menu search, calling menus, help on what is under the
// pointer and the window's fullscreen. Saving the project is the save layer's (store/saving.commands.js).
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { openMenu } from './menu.js';
import { find, remember } from './search.js';
import { openProps } from './dialog.js';
import { menus } from './registry.js';

const at = (event) => (event?.x === undefined ? undefined : { x: event.x, y: event.y });
const heldBy = (event) => (event?.value === 'PRESS' && /MOUSE$/.test(event.type) ? event.type : undefined);

const search = (_, __, event) => { openMenu(null, at(event), { find, picked: remember }); };
defineCommand({ name: 'wm.search_menu', label: 'Menu Search', describe: 'Search every command, datablock and clip by name and run or open it', effect: 'view',
  input: z.object({}), run: search, invoke: search });

const callMenu = (_, { name }, event) => {
  if (!menus.has(name)) throw new CommandError(`no menu ${name}`);
  openMenu(name, at(event), { held: heldBy(event) });
};
defineCommand({ name: 'wm.call_menu', label: 'Call Menu', describe: 'Open a menu by its id at the pointer', effect: 'view',
  input: z.object({ name: z.string() }), run: callMenu, invoke: callMenu });

// The manual (docs.html), as Blender's Help > Manual; at the page that covers a menu or panel when one is named
const manual = (ui) => window.open(`docs.html${ui ? `#ui=${encodeURIComponent(ui)}` : ''}`, 'aya-manual');
defineCommand({ name: 'wm.doc_view_manual', label: 'Manual', describe: "Open Aya's manual, at the page about a menu or panel when one is named", effect: 'view',
  input: z.object({ ui: z.string().optional().meta({ description: "A menu's or panel's id, e.g. VIEW3D_PT_onion_skins" }) }), run: (_, { ui }) => manual(ui) });

// Help on what is under the pointer: a command's (data-command), else the manual at its panel (data-panel), else the
// Help menu
defineCommand({ name: 'wm.doc_view_manual_ui_context', label: 'Context Help', describe: 'Explain what is under the pointer', effect: 'view',
  input: z.object({}), run: () => openMenu('TOPBAR_MT_help'),
  invoke: (_, __, event) => {
    const target = event?.target?.closest?.('[data-command], [data-panel]');
    if (target?.dataset.command) openProps('aya.help', { topic: target.dataset.command }, at(event), { run: true });
    else if (target) manual(target.dataset.panel);
    else openMenu('TOPBAR_MT_help', at(event));
  } });

defineCommand({ name: 'wm.window_fullscreen_toggle', label: 'Toggle Window Fullscreen', describe: 'Show Aya on the whole screen, or back in its window', effect: 'view',
  input: z.object({}), run: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()) });
