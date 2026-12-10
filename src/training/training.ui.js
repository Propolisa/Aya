// The Training editor: a training run told as it happens (TrainingView.vue), navigated as the Atlas is.
import { BrainCircuit } from '@lucide/vue';
import { defineEditor } from '@/ui/registry.js';
import TrainingView from './TrainingView.vue';
import TrainingHeader from './TrainingHeader.vue';

defineEditor({ id: 'training', name: 'Training', icon: BrainCircuit, group: 'Data', main: TrainingView, header: TrainingHeader, single: true, keymaps: ['Atlas View'] });
