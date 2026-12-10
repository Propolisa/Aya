// The Data workspace: the clip table and the problems list on the left, the clip under review and the threshold explorer
// on the right. N and P step through the problems; the table selects as the Library does, on its selection.
import { Clapperboard, ChartColumn, Database, Sheet, TriangleAlert } from '@lucide/vue';
import { defineEditor, defineKeymap, defineMenu, defineWorkspace } from '@/ui/registry.js';
import { selectAll } from '@/ui/keymaps/default.js';
import { state } from '@/aya.js';
import '@/ui/screen/workspaces.js';
import ClipTable from './ClipTable.vue';
import DataHeader from './DataHeader.vue';
import BulkBar from './BulkBar.vue';
import ProblemsList from './ProblemsList.vue';
import ProblemsHeader from './ProblemsHeader.vue';
import ClipReview from './ClipReview.vue';
import ThresholdExplorer from './ThresholdExplorer.vue';
import { PRESET_VIEWS } from './views.js';
import { data } from './data.js';
import { rereadItem } from '@/mocap/takes.js';

defineEditor({ id: 'clip_table', name: 'Clip Table', icon: Sheet, group: 'Data', main: ClipTable, header: DataHeader, footer: BulkBar, single: true,
  keymaps: ['Data', 'File Select'], menus: ['DATA_MT_view', 'DATA_MT_select', 'DATA_MT_clip'] });
defineEditor({ id: 'problems', name: 'Problems', icon: TriangleAlert, group: 'Data', main: ProblemsList, header: ProblemsHeader, single: true, keymaps: ['Data'] });
defineEditor({ id: 'clip_review', name: 'Clip Review', icon: Clapperboard, group: 'Data', main: ClipReview, single: true, keymaps: ['Data'] });
defineEditor({ id: 'thresholds', name: 'Thresholds', icon: ChartColumn, group: 'Data', main: ThresholdExplorer, single: true, keymaps: ['Data'] });

// (on a phone the table over the clip under review over the problems; the thresholds a switch of editor away)
const PHONE = matchMedia('(max-width: 640px)').matches;
defineWorkspace({ id: 'data', name: 'Data', icon: Database, devServer: true, layout: PHONE
  ? { dir: 'column', size: 36, children: [{ editor: 'clip_table' }, { dir: 'column', size: 62, children: [{ editor: 'clip_review' }, { editor: 'problems' }] }] }
  : { dir: 'row', size: 58, children: [
    { dir: 'column', size: 64, children: [{ editor: 'clip_table' }, { editor: 'problems' }] },
    { dir: 'column', size: 58, children: [{ editor: 'clip_review' }, { editor: 'thresholds' }] },
  ] } });

defineKeymap('Data', [
  ['N', 'data.next_problem'],
  ['P', 'data.previous_problem'],
  ...selectAll('data.select_all'),
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'DATA_MT_clip' }],
]);

const views = () => Object.values(state.value.dataviews ?? {});
defineMenu({ id: 'DATA_MT_view', label: 'View', items: () => [
  ...PRESET_VIEWS.map((v) => ({ command: 'data.view_open', input: { view: v.id }, label: v.name })),
  ...(views().length ? ['-', ...views().map((v) => ({ command: 'data.view_open', input: { view: v.id }, label: v.name }))] : []),
  '-', 'data.view_save',
] });
defineMenu({ id: 'DATA_MT_select', label: 'Select', items: () => [
  { command: 'data.select_all', input: { action: 'select' }, label: 'All' }, { command: 'data.select_all', input: { action: 'deselect' }, label: 'None' },
  { command: 'data.select_all', input: { action: 'invert' }, label: 'Invert' }, '-', 'data.next_problem', 'data.previous_problem',
] });
const DECIDE = [['trim', 'Trim to Clean Stretch'], ['repair', 'Repair Short Problems'], ['exclude', 'Exclude from Training'], ['include', 'Include in Training'], ['reset', 'Reset to Checks\' Decision']];
defineMenu({ id: 'DATA_MT_clip', label: 'Clip', items: () => [
  ...DECIDE.map(([action, label]) => ({ command: 'data.decide', input: { action }, label })), '-',
  'data.accept', 'data.tag', '-', { menu: 'MOTIONS_MT_rate' }, { command: 'review.comment', label: 'Open Review Thread...' }, '-',
  rereadItem(openTake()),
] });
// (the take the clip open is, if it is one)
const openTake = () => (data.clip?.key.startsWith('mocap/') ? data.clip.key.slice('mocap/'.length) : undefined);
