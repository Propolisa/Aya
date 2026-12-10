// Preferences > Storage and the status bar's sync state.
import { definePanel } from '@/ui/registry.js';
import StoragePanel from './StoragePanel.vue';

definePanel({ id: 'USERPREF_PT_storage', editor: 'preferences', region: 'main', category: 'storage', label: 'Storage', component: StoragePanel });
