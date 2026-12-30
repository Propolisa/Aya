// Import Videos: videos picked or dropped become takes. Named as Aya names a take's videos (imports.js NAMING) they are
// read at once; otherwise the Import Videos dialog shows them grouped into takes, to regroup and order by hand, and
// reads them all with one setup. Every take is read in turn through the one pipeline (takes.js), as one job.
import { markRaw, reactive, watch } from 'vue';
import { z } from 'zod';
import { run } from '@/aya.js';
import { defineCommand, CommandError } from '@/core/commands.js';
import { ref, settingsOf } from '@/core/refs.js';
import { startJob } from '@/ui/screen/jobs.js';
import { moveItem, splitGroup, mergeGroups } from '@/ui/regroup.js';
import { videoInfo } from '@/ui/video-info.js';
import { keepInClip } from '@/clips/record.js';
import { clipEditor } from '@/clips/editor.js';
import { groupVideos, footageOf, warningsOf } from './imports.js';
import { readFootage, setupOf } from './takes.js';
import { capture, stopCapture } from './capture.js';
import { several } from './views.js';
import { fitCapture } from './session.js';

// what is being imported: the files, each one's { name, modified, duration, thumb } and camera index (or null), the
// groups (regroup.js: { take, items, how }), and each group's read once asked ({ state, take, starts, error }), by take
export const importing = reactive({ open: false, files: [], videos: [], cameras: [], groups: [], reads: {} });
const rigCameras = () => several.rig?.cameras ?? [];
export const warnings = (group) => warningsOf(group, importing.videos, importing.cameras);
const footageAt = (g) => footageOf(importing.groups[g], importing.files, importing.cameras, rigCameras());

// files to import: grouped, then read at once (with mocap.import_read's `input`) where their names group them all,
// else shown in the dialog
export async function importVideos(files, input = {}) {
  const videos = await Promise.all(files.map(async (f) => ({ name: f.name, modified: f.lastModified, ...(await videoInfo(f)) })));
  const { groups, cameras } = groupVideos(videos, rigCameras());
  Object.assign(importing, { files: markRaw(files), videos, cameras, groups, reads: {}, open: files.length > 1 && groups.some((g) => g.how === 'guessed') });
  if (!importing.open) return run('mocap.import_read', { preset: 'live', ...input });
}
defineCommand({
  name: 'mocap.import_videos', label: 'Import Videos...', effect: 'view',
  describe: "Read videos into takes, as many as you pick: one take's cameras named <take>, <take>-1, <take>-2... are read together, others grouped in the Import Videos dialog",
  input: z.object({}),
  run: () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'video/*', multiple: true });
    input.onchange = () => importVideos([...input.files]);
    input.click();
  },
});

const Group = z.number().int().min(0).meta({ description: 'A group, by its place in the list' });
const changed = (groups) => { importing.groups = groups.map((g) => ({ take: g.take ?? importing.videos[g.items[0]].name.replace(/\.\w+$/, ''), how: g.how ?? 'guessed', items: g.items })); };
defineCommand({
  name: 'mocap.import_move', label: 'Move Video', effect: 'view',
  describe: 'Move a video being imported to another take, a place in its own (the cameras in the rig\'s order), or a take of its own (the group after the last)',
  input: z.object({ video: z.number().int().min(0).meta({ description: 'The video, by its place in the files' }), group: Group, at: z.number().int().min(0).optional().meta({ description: 'Its place in the group; its end where left out' }) }),
  run: (_, { video, group, at }) => changed(moveItem(importing.groups, video, group, at)),
});
defineCommand({
  name: 'mocap.import_split', label: 'Split Take', effect: 'view', describe: 'Split a take being imported before one of its videos, the rest a take of their own',
  input: z.object({ group: Group, at: z.number().int().min(1).meta({ description: 'The first video of the new take, by its place in the group' }) }),
  run: (_, { group, at }) => changed(splitGroup(importing.groups, group, at)),
});
defineCommand({
  name: 'mocap.import_merge', label: 'Merge Takes', effect: 'view', describe: "Add a take's videos being imported to another's, as its cameras after them",
  input: z.object({ into: Group, group: Group }),
  run: (_, { into, group }) => changed(mergeGroups(importing.groups, into, group)),
});

// the takes read in turn, each kept as a take with its Clip, a strip of the Clip shown at the playhead
async function readAll(setupFor, until, here) {
  let stopped = false;
  const done = startJob('Importing videos', { cancel: () => { stopped = true; stopCapture(); } }), count = importing.groups.length;
  let at = 0;
  const told = watch(() => capture.progress, (p) => done.progress((at + (p ?? 0)) / count), { immediate: true });
  try {
    for (const [g, group] of importing.groups.entries()) {
      if (stopped) break;
      at = g;
      importing.reads[group.take] = { state: 'reading' };
      const footage = { ...footageAt(g), until }, setup = setupFor(footage), read = importing.reads[group.take];
      done.label(`Importing ${group.take} (${g + 1} of ${importing.groups.length})`);
      try {
        fitCapture();
        const kept = await readFootage(footage, setup);
        Object.assign(read, { state: 'kept', starts: kept.sides.map((s) => s.start), take: await keepInClip(kept, clipEditor.time, { ...setup, licence: 'as its source' }, { here }) });
      } catch (e) { Object.assign(read, { state: 'failed', error: e.message }); clipEditor.status = `${group.take}: ${e.message}`; }
    }
  } finally { told(); done(); }
}
defineCommand({
  name: 'mocap.import_read', label: 'Read Takes', effect: 'edit',
  describe: 'Read every take being imported with one setup, in turn, each kept as a take with its Clip; a take with cameras beside the main one is read from all of them where a rig places them',
  input: z.object({ preset: ref('mocap-reads', 'What they are read with').default('best'), settings: settingsOf('preset', 'Your own settings, for Custom'),
    until: z.number().positive().optional().meta({ description: 'Read only the first s of each take' }),
    here: z.boolean().default(false).meta({ description: "Keep the takes' Clips in the project, not Global" }) }),
  poll: () => importing.groups.length > 0,
  run: (_, { preset, settings, until, here }) => {
    if (capture.source) throw new CommandError('Stop the camera or the video being read first');
    return readAll((footage) => setupOf(footage, preset, settings), until, here);
  },
});
