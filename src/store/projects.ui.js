// The project as File > New, Open, Save As, the top bar's title and Properties > Project show it.
import { FileText } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import ProjectPanel from './ProjectPanel.vue';
import './projects.commands.js';

// (one per project: its tab has no datablock header to browse, rename or delete)
defineTypeUI('settings', { context: 'scene', icon: FileText, label: 'Project', single: true });
definePanel({ id: 'SCENE_PT_project', editor: 'properties', region: 'main', category: 'settings', label: 'Project', component: ProjectPanel });
