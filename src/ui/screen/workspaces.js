// Aya's workspaces, as Blender's tabs along the top bar: each a layout of areas for one kind of work.
import { Activity, GraduationCap, Library, Map as MapIcon, PersonStanding, Play } from '@lucide/vue';
import { defineWorkspace } from '@/ui/registry.js';

// (the Outliner over the Properties editor on the right, as in Blender's default workspaces)
const DATA = { dir: 'column', size: 45, children: [{ editor: 'outliner' }, { editor: 'properties' }] };
defineWorkspace({ id: 'browse', name: 'Library', icon: Library, layout: { dir: 'row', size: 80, children: [{ dir: 'row', size: 62, children: [{ editor: 'motion_browser' }, { editor: 'view3d', settings: { shows: 'clip' } }] }, DATA] } });
defineWorkspace({ id: 'play', name: 'Play', icon: Play, layout: { dir: 'column', size: 64, children: [{ editor: 'view3d', sidebar: true }, { dir: 'column', size: 45, children: [{ editor: 'timeline' }, { editor: 'graph' }] }] } });
// A Character played large, its layers, rules and styles edited beside it.
defineWorkspace({ id: 'character', name: 'Character', icon: PersonStanding, layout: { dir: 'row', size: 64, children: [{ editor: 'view3d' }, { dir: 'column', size: 30, children: [{ editor: 'outliner' }, { editor: 'properties' }] }] } });
// A Character's motion process: its graph large, the 3D Viewport playing it and Properties beside, the timeline under all.
defineWorkspace({ id: 'motion', name: 'Motion', icon: Activity, layout: { dir: 'column', size: 80, children: [
  { dir: 'row', size: 64, children: [{ editor: 'nodes' }, { dir: 'column', size: 55, children: [{ editor: 'view3d' }, { editor: 'properties' }] }] },
  { editor: 'timeline' },
] } });
// The Atlas large, the Library under it, the 3D Viewport and Properties beside them.
defineWorkspace({ id: 'atlas', name: 'Atlas', icon: MapIcon, devServer: true, layout: { dir: 'row', size: 62, children: [
  { dir: 'column', size: 68, children: [{ editor: 'atlas', sidebar: true }, { editor: 'motion_browser', toolbar: false }] },
  { dir: 'column', size: 55, children: [{ editor: 'view3d' }, { editor: 'properties' }] },
] } });

// A training run told as it happens, the whole window for it.
defineWorkspace({ id: 'training', name: 'Training', icon: GraduationCap, layout: { editor: 'training' } });

// Links from before workspaces named a view.
const params = new URLSearchParams(location.search), view = { motions: 'browse', playground: 'play' }[params.get('view')];
if (view) { params.delete('view'); params.set('workspace', view); history.replaceState(null, '', `?${params}`); }
