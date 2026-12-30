// The Colliders workspace: the followed Character playing in a 3D Viewport with its colliders shown as the solver has
// them, Properties beside it with the Body's Collider (fit, shapes, values), the Timeline under both.
import { h } from 'vue';
import { Shield } from '@lucide/vue';
import { definePanel, defineWorkspace } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import { parsePath } from '@/core/paths.js';
import ColliderPanel from './ColliderPanel.vue';
import './colliders.commands.js';
import './collider-rest.js';
import '@/ui/screen/workspaces.js';

defineWorkspace({ id: 'colliders', name: 'Colliders', icon: Shield, layout: { dir: 'column', size: 78, children: [
  { dir: 'row', size: 70, children: [{ editor: 'view3d', sidebar: true }, { dir: 'column', size: 40, children: [{ editor: 'outliner' }, { editor: 'properties' }] }] },
  { editor: 'timeline' },
] } });

definePanel({ id: 'BODY_PT_collider', label: 'Collider', editor: 'properties', region: 'main', category: 'bodies', poll: () => !!activePath('bodies'),
  component: { render: () => h(ColliderPanel, { body: parsePath(activePath('bodies'))[1] }) } });
