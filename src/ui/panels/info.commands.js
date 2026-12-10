// Blender's Info editor: every command run, its input and outcome. Selected entries copy as a script and replay, so the
// log doubles as macros and repro steps; the script runs in the browser console as it is (aya.run is global).
import { z } from 'zod';
import { Info } from '@lucide/vue';
import { defineCommand } from '@/core/commands.js';
import { defineEditor, defineMenu } from '@/ui/registry.js';
import { reports, run } from '@/aya.js';
import { selected, selectedReports, shown } from './info.js';
import { scriptLine } from './script.js';
import InfoEditor from './InfoEditor.vue';
import InfoHeader from './InfoHeader.vue';

globalThis.aya = { ...globalThis.aya, run: (...args) => run(...args) };
const some = () => selected.value.size > 0;

defineCommand({ name: 'info.select_all', label: 'Select All', describe: 'Select or deselect every entry of the Info log', effect: 'view',
  input: z.object({ action: z.enum(['select', 'deselect', 'toggle']).default('toggle') }),
  run: (_, { action }) => {
    const all = action === 'select' || (action === 'toggle' && selected.value.size < shown.value.length);
    selected.value = new Set(all ? shown.value.map((r) => r.id) : []);
  } });
defineCommand({ name: 'info.copy', label: 'Copy as Script', describe: 'Copy the selected Info entries as a script of aya.run lines', effect: 'view', input: z.object({}),
  poll: some, run: () => { const script = selectedReports().map(scriptLine).join('\n'); navigator.clipboard?.writeText(script); return script; } });
defineCommand({ name: 'info.delete', label: 'Delete', describe: 'Remove the selected entries from the Info log', effect: 'view', input: z.object({}),
  poll: some, run: () => { reports.value = reports.value.filter((r) => !selected.value.has(r.id)); selected.value = new Set(); } });
defineCommand({ name: 'info.replay', label: 'Replay', describe: 'Run the selected Info entries again, in order, stopping at the first that fails', effect: 'edit', input: z.object({}),
  poll: some, run: async () => { for (const r of selectedReports().filter((r) => !r.name.startsWith('info.'))) await run(r.name, r.input); } });

defineMenu({ id: 'INFO_MT_info', label: 'Info', items: () => [{ command: 'info.select_all', input: { action: 'select' }, label: 'Select All' },
  { command: 'info.select_all', input: { action: 'deselect' }, label: 'Deselect All' }, '-', 'info.replay', 'info.copy', '-', 'info.delete'] });
defineEditor({ id: 'info', name: 'Info', icon: Info, group: 'Scripting', main: InfoEditor, header: InfoHeader, keymaps: ['Info'], menus: ['INFO_MT_info'] });
