// Preferences > Save & Load, File > Recover, the offer to pick up where you left off and the window title's dot while
// edits are unsaved.
import { watch, watchEffect } from 'vue';
import { defineMenu, definePanel } from '@/ui/registry.js';
import { PROJECT, saving, state } from '@/aya.js';
import { prefs } from '@/ui/preferences/preferences.js';
import { rows } from '@/ui/preferences/preferences.ui.js';
import { Ceiling, Interval, Keep, Live, Mode, OwnMode, Pause, Recovery, Reopen, Timer } from './saving.js';
import { toast } from '@/ui/toast.js';
import { savedClips } from '@/clips/library.js';
import { GLOBAL, savedGlobalBlock } from '@/core/global.js';
import { resolve } from '@/core/library.js';
import { Clip } from '@/clips/clip.js';
globalThis.aya = { ...globalThis.aya, saving };
// a Clip as last saved and whether it has edits since: the project's, through its link to Global, else Global's
// (a Clip the project links from Global, or has none of, is kept in Global)
const globalKey = (key) => { const own = saving.savedBlock(`clips/${key}`); return own ? own.link?.library === GLOBAL && own.link.id : key; };
savedClips.stored = (key) => { const g = globalKey(key), block = g ? savedGlobalBlock('clips', g) : saving.savedBlock(`clips/${key}`); return block && (g ? { global: g, block } : { block }); };
savedClips.block = (key) => { const s = savedClips.stored(key); return s && (s.global ? s.block : resolve(Clip, s.block)); };
savedClips.unsaved = (key) => { const g = globalKey(key); return saving.state.paths.includes(g ? `global:clips/${g}` : `clips/${key}`); };

const COMMAND = 'preferences.autosave_set';
const device = rows(prefs.saving, COMMAND, { autosave: Mode, pause: Pause, interval: Interval, live: Live });
// (the project's own Auto Save as kept in settings["project"]; a row's preview leaves it as it is)
const own = rows({ get project() { return state.value.settings?.project?.autosave ?? 'preferences'; }, set project(_) {} }, COMMAND, { project: OwnMode });
definePanel({ id: 'USERPREF_PT_saveload_blend', editor: 'preferences', region: 'main', category: 'save', label: 'Saving', component: { render: () => [device.render(), own.render()] } });
definePanel({ id: 'USERPREF_PT_saveload_blend_autosave', editor: 'preferences', region: 'main', category: 'save', label: 'Recovery Snapshots',
  component: rows(prefs.saving, COMMAND, { recovery: Recovery, reopen: Reopen, timer: Timer, keep: Keep, ceiling: Ceiling }) });

export const when = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium', hour12: false });
export const count = (n) => `${n} ${n === 1 ? 'datablock' : 'datablocks'}`;
defineMenu({ id: 'TOPBAR_MT_file_recover', label: 'Recover', items: () => [{ menu: 'TOPBAR_MT_file_recover_auto_save' }] });
defineMenu({ id: 'TOPBAR_MT_file_recover_auto_save', label: 'Auto Save', items: () => (saving.state.snapshots.length
  ? [...saving.state.snapshots].reverse().map(({ time, files }) => ({ command: 'wm.recover_auto_save', input: { time }, label: `${when(time)}, ${count(Object.keys(files).length)}`, describe: Object.keys(files).join(', ') }))
  : [{ command: 'wm.recover_auto_save', label: 'No Snapshots' }]) });

watchEffect(() => { document.title = `${saving.state.unsaved ? '* ' : ''}${state.value.settings?.project?.title || PROJECT || 'project'} - Aya`; });
watch(() => saving.state.restored, (time) => time && toast(`Restored unsaved changes from ${when(time)}`, 'File > Revert to Last Manual Save goes back to the saved files', 8000));
