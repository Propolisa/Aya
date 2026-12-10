// Pipelines in the Outliner and the Properties editor: a sub-panel per stage under Build Stages and Frame Stages, each
// stage's method a dropdown of the methods registered for it, with that method's settings below it.
import { h } from 'vue';
import { Workflow } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { humanize } from '@/ui/props/schema.js';
import { activePath } from '@/ui/props/active.js';
import { pipelineStages } from './stages.js';
import StagePanel from './StagePanel.vue';

defineTypeUI('pipelines', { context: 'modifier', icon: Workflow });

const shown = () => !!activePath('pipelines');
const panel = (p) => definePanel({ editor: 'properties', region: 'main', category: 'pipelines', poll: shown, ...p });
const GROUPS = { build: ['Build Stages', 'Made once, when the model is built'], frame: ['Frame Stages', 'Run every frame by the runtime'] };
for (const [when, [label, about]] of Object.entries(GROUPS)) panel({ id: `PIPELINE_PT_${when}`, label, component: { render: () => h('p', { class: 'm-0 text-label' }, about) } });
for (const s of pipelineStages()) panel({ id: `PIPELINE_PT_${s.name}`, parent: `PIPELINE_PT_${s.when}`, label: humanize(s.name), component: { render: () => h(StagePanel, { stage: s.name }) } });
