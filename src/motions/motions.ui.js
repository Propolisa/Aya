// The Library: the project's and Global's own poses and motions, and the mocap corpus's sets as a grid to triage, with the
// sets in its toolbar and the review threads in its sidebar.
import { Activity, LibraryBig } from '@lucide/vue';
import { defineEditor, definePanel, defineTypeUI } from '@/ui/registry.js';
import MotionsView from '@/views/MotionsView.vue';
import MotionBrowserHeader from '@/components/MotionBrowserHeader.vue';
import SelectionBar from '@/components/SelectionBar.vue';
import CatalogsPanel from '@/components/CatalogsPanel.vue';
import ReviewPanel from '@/components/ReviewPanel.vue';
import { threads } from '@/motions/review.js';

defineTypeUI('actions', { context: 'data', icon: Activity, detail: (a) => `${a.clips.length} clips` });
defineEditor({ id: 'motion_browser', name: 'Library', icon: LibraryBig, group: 'Data', main: MotionsView, header: MotionBrowserHeader, footer: SelectionBar,
  toolbar: { size: 190 }, sidebar: { size: 300 }, single: true, keymaps: ['Motion Browser', 'File Select'], menus: ['MOTIONS_MT_select'] });
definePanel({ id: 'MOTIONS_PT_catalogs', editor: 'motion_browser', region: 'toolbar', label: 'Catalogs', component: CatalogsPanel });
// (shown while a thread is open, after the editor's own panels)
const review = { region: 'sidebar', category: 'Review', label: 'Comment Threads', order: 1, poll: () => threads.value.some((t) => !t.resolved), component: ReviewPanel };
definePanel({ id: 'MOTIONS_PT_review', editor: 'motion_browser', ...review });
// (and in the 3D Viewport's sidebar, beside the Timeline a Recording's thread opens in)
definePanel({ id: 'VIEW3D_PT_review', editor: 'view3d', ...review });
