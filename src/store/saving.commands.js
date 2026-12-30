// Saving the project, as Blender's File menu and VS Code's Auto Save: Save, Revert and Recover, and Preferences > Save &
// Load, for a person, a script and the assistant.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { loadProject, run, saving } from '@/aya.js';
import { prefs } from '@/ui/preferences/preferences.js';
import { openProps } from '@/ui/dialog.js';
import { projectName, projectTitle } from './projects.js';
import { EXAMPLE_OPEN } from '@/core/global.js';
import { Ceiling, Interval, Keep, Live, Mode, OwnMode, Pause, Recovery, Settings, Timer } from './saving.js';

defineTopic({ name: 'saving', describe: 'When edits reach the project files: Save, Auto Save (off by default), Revert and recovery snapshots',
  doc: 'An edit is unsaved until wm.save_mainfile (Ctrl S) writes it to the project files; the status bar and the window title show a dot meanwhile, and leaving asks first. Auto Save (preferences.autosave_set autosave, off by default, as VS Code\'s) writes them by itself: after a pause, immediately or periodically; a project can keep its own (settings["project"].autosave). Recovery Snapshots (on by default) keep unsaved edits in the project store\'s .recovery folder after each pause and when the window hides or closes, never over the project files: a manifest of the changed datablocks\' hashes, each datablock stored once, gzipped; the last 20, at most 200 MB. A project opened with a snapshot newer than its last save offers it: storage.recovery_restore, storage.recovery_dismiss, or storage.recovery_copy for a new project. storage.snapshots lists them and wm.recover_auto_save brings one back. A datablock saved elsewhere while it has unsaved edits here is a conflict: storage.resolve keeps one side. Sync targets follow the project files, so they never get unsaved edits.' });

const time = (t) => new Date(t).toLocaleString([], { hour12: false });
const At = z.number().meta({ description: 'The snapshot by its time, as storage.snapshots lists them' });
const attempt = async (step) => { try { return await step(); } catch (e) { throw new CommandError(e.message); } };

defineCommand({ name: 'wm.save_mainfile', label: 'Save', describe: 'Write every unsaved edit to the project files now', effect: 'destructive',
  doc: 'A datablock in conflict (saved elsewhere while it had unsaved edits here) stays unsaved until storage.resolve keeps one side.',
  input: z.object({}),
  // (from the interface an untitled project asks for its name first, as Blender's Save does for an untitled file)
  invoke: (_, __, event) => (EXAMPLE_OPEN && saving.state.paths.some((p) => !p.includes(':')) ? openProps('wm.save_example_as', {}, event) : projectName().startsWith('untitled') ? openProps('wm.save_as_mainfile', { name: projectTitle() === projectName() ? '' : projectTitle() }, event) : run('wm.save_mainfile').catch(() => {})),
  run: async () => {
    const failed = await saving.save(), { conflicts } = saving.state;
    if (failed.length) throw new CommandError(`not saved: ${failed.join('; ')}`);
    if (conflicts.length) throw new CommandError(`${conflicts.join(', ')} kept unsaved: saved elsewhere meanwhile, storage.resolve keeps one side`);
    if (EXAMPLE_OPEN && saving.state.unsaved) throw new CommandError('an example is read-only: wm.save_example_as saves its edits as a project of your own');
  } });

defineCommand({ name: 'wm.revert_mainfile', label: 'Revert to Last Manual Save', describe: 'Load the project again as it is saved, discarding unsaved edits and the undo history', effect: 'destructive',
  confirm: () => 'Revert to the saved project? Unsaved edits are lost', input: z.object({}), run: () => loadProject() });

defineCommand({ name: 'storage.snapshots', label: 'Recovery Snapshots', describe: 'List the recovery snapshots of unsaved edits, newest first: when each was kept and its datablocks', effect: 'read',
  input: z.object({}), run: () => [...saving.state.snapshots].reverse().map((s) => ({ time: s.time, kept: time(s.time), datablocks: Object.keys(s.files) })) });

defineCommand({ name: 'wm.recover_auto_save', label: 'Recover Auto Save', describe: 'Bring back the unsaved edits of a recovery snapshot, as one undoable change', effect: 'edit',
  doc: 'They come back unsaved; Save writes them to the project files.',
  input: z.object({ time: At }), poll: () => saving.state.snapshots.length > 0,
  run: (_, { time: at }) => attempt(async () => `${await saving.restore(at)} datablocks recovered`) });

const offered = () => !!saving.state.pending;
defineCommand({ name: 'storage.recovery_restore', label: 'Restore', describe: 'Pick up where you left off: the offered snapshot\'s edits come back unsaved', effect: 'edit',
  input: z.object({}), poll: offered, run: () => attempt(async () => `${await saving.restore(saving.state.pending.time)} datablocks recovered`) });
defineCommand({ name: 'storage.recovery_dismiss', label: 'Last Manual Save', describe: 'Keep the project as saved; the offered snapshot stays in File > Recover', effect: 'edit',
  input: z.object({}), poll: offered, run: () => saving.dismiss() });
defineCommand({ name: 'storage.recovery_copy', label: 'Keep Both', describe: 'Restore the offered snapshot as a new project beside this one, which stays as saved, and open it in a new tab', effect: 'edit',
  input: z.object({}), poll: offered,
  run: () => attempt(async () => { const name = await saving.restoreAsCopy(saving.state.pending.time); globalThis.open?.(`?project=${name}`, '_blank'); return `projects/${name}`; }) });

defineCommand({ name: 'preferences.autosave_set', label: 'Auto Save', describe: 'Set when edits are written to the project files and how recovery snapshots are kept: on this device, or the project\'s own Auto Save', effect: 'edit',
  doc: 'autosave: off (the default: only Save writes), after_pause (once edits stop for pause seconds, and when the window loses focus, hides or closes), immediately or periodically (every interval minutes). live (Play Unsaved Edits): Characters on the stage play Clips with their unsaved edits, else as last saved, the Clip being edited always with its edits. recovery turns recovery snapshots on or off; timer is the minutes one snapshot is updated in place before the next starts; keep and ceiling (MB) bound them. These belong to this device (localStorage). project sets the project\'s own Auto Save, kept with it (settings["project"].autosave) and used on every device, as one undoable edit; preferences hands it back to each device\'s.',
  input: z.object({ autosave: Mode.optional(), pause: Pause.optional(), interval: Interval.optional(), live: Live.optional(), recovery: Recovery.optional(), timer: Timer.optional(), keep: Keep.optional(), ceiling: Ceiling.optional(), project: OwnMode.optional() }),
  run: ({ doc }, { project, ...device }) => {
    Object.assign(prefs.saving, device);
    if (project) doc.set(['settings', 'project'], Settings.schema.parse({ id: 'project', name: 'project', ...doc.get(['settings', 'project']), autosave: project }));
    saving.reschedule();
  } });
