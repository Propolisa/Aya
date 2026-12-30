// Ayascript in the interface: the Console, beside the Text Editor in the Scripting workspace.
import { SquareTerminal } from '@lucide/vue';
import { defineEditor } from '@/ui/registry.js';
import AyascriptConsole from './AyascriptConsole.vue';
import './editor.css';

defineEditor({ id: 'console', name: 'Console', icon: SquareTerminal, group: 'Scripting', main: AyascriptConsole });
