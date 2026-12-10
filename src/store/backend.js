// Where projects live, a Backend: the dev server's folders (dev-server-backend.js) while Aya runs on its dev server,
// this browser (local-backend.js) when Aya is a static site, as on GitHub Pages (core/global.js DEV_SERVER). A Backend:
//   kind, label                 'devServer' or 'local', and in words
//   list(current)               { current: { name, path }, projects: [{ name, title, example, template }] }
//   create(name)                a free name for a new project (its folder made when it is first saved)
//   copy({ from, name, example, clone })  a new project copied from another (copies.js), its name
//   store(name, options)        a project's ProjectStore (store.js): null the working one, global Global, example:<name>
import { devServerBackend } from './dev-server-backend.js';
import { localBackend } from './local-backend.js';
import { DEV_SERVER } from '../core/dev-server.js';

let chosen = null;
export const backend = () => (chosen ??= DEV_SERVER ? devServerBackend({ hot: import.meta.hot }) : localBackend());
