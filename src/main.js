// The document and every command first: the app's modules read them, and a module the app reached before them could
// be read half loaded through the commands' import of it.
import { loadProject, saving } from './aya.js';
import { createApp } from 'vue';
import App from './App.vue';
import './style.css';
import { startInput } from './ui/input/index.js';

// Every feature's editors and panels register themselves, then the workspaces lay them out.
import.meta.glob('./**/*.ui.js', { eager: true });
import './ui/screen/workspaces.js';
import './motion/game/publish.js';

startInput();
saving.listen(window, document);
loadProject().finally(() => createApp(App).mount('#app'));
