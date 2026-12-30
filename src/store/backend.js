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
// whether `backend` holds the project `name` (the working one, one saved, or an example by example:<name>), read from
// its list so nothing is made by asking; one it cannot list counts as held
export async function holds(backend, name) {
  if (!name || name === 'project') return true;
  const projects = await backend.list(name).then((l) => l.projects, () => null), example = name.startsWith('example:');
  return !projects || projects.some((p) => p.name === (example ? name.slice(8) : name) && !!p.example === example);
}
export const backend = () => (chosen ??= DEV_SERVER ? devServerBackend({ hot: import.meta.hot }) : localBackend());
