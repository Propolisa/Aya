// Preferences > Input: the players and their devices, and each action's bindings on each kind of device. The Input Maps
// show in the Outliner and Properties as any datablock.
import { Gamepad2 } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import PlayersPanel from './PlayersPanel.vue';
import BindingsPanel from './BindingsPanel.vue';

definePanel({ id: 'USERPREF_PT_input_players', editor: 'preferences', region: 'main', category: 'input', label: 'Players', component: PlayersPanel });
definePanel({ id: 'USERPREF_PT_input_bindings', editor: 'preferences', region: 'main', category: 'input', label: 'Bindings', component: BindingsPanel });
defineTypeUI('inputmaps', { context: 'view_layer', icon: Gamepad2, detail: (m) => `${m.device}, ${m.bindings.length} bindings` });
