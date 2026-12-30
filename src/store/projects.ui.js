// The project as File > New, Open, Save As, the top bar's title and Properties > Project show it; Properties > Simulation
// sets what its cloth and hair run on.
import { h, watch } from 'vue';
import { FileText } from '@lucide/vue';
import { run, state } from '@/aya.js';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import ObjectField from '@/ui/props/ObjectField.vue';
import { useSimulationDevice } from '@/geometry/cloth/solver.js';
import ProjectPanel from './ProjectPanel.vue';
import { Simulation } from './projects.commands.js';

// (one per project: its tab has no datablock header to browse, rename or delete)
defineTypeUI('settings', { context: 'scene', icon: FileText, label: 'Project', single: true });
const simulation = () => Simulation.parse(state.value.settings?.project ?? {});
watch(() => simulation().device, useSimulationDevice, { immediate: true });
definePanel({ id: 'SCENE_PT_project', editor: 'properties', region: 'main', category: 'settings', label: 'Project', component: ProjectPanel });
definePanel({ id: 'SCENE_PT_simulation', editor: 'properties', region: 'main', category: 'settings', label: 'Simulation',
  component: { render: () => h(ObjectField, { schema: Simulation, modelValue: simulation(), onCommit: (value, [key]) => run('scene.simulation_set', { values: { [key]: value } }).catch(() => {}) }) } });
