// Parkour datablocks in the Outliner and the Properties editor: the method and its settings, as a pipeline's stage.
import { h } from 'vue';
import { Footprints } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import StagePanel from '../StagePanel.vue';
import './parkour.js';

defineTypeUI('parkour', { context: 'physics', icon: Footprints, detail: (p) => p.method });
definePanel({ id: 'PARKOUR_PT_method', label: 'Method', editor: 'properties', region: 'main', category: 'parkour', poll: () => !!activePath('parkour'), component: { render: () => h(StagePanel, { stage: 'parkour' }) } });
