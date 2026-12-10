// Projects as a user sees them, one open in a window as a .blend is in Blender: its name, where it is kept, and the
// others to open, as the backend keeps them (backend.js): the dev server's or this browser's, `project` the one Aya
// opens by default, and the examples, read only.
import { reactive } from 'vue';
import { PROJECT } from '../core/global.js';
import { storage } from './storage.js';
import { backend } from './backend.js';
import { state } from '../aya.js';

// the open project's folder name, and its title (settings["project"].title, else that name)
export const projectName = () => PROJECT ?? 'project';
export const projectTitle = () => state.value.settings?.project?.title || projectName();
export const projects = reactive({ list: [], path: '' });

// your projects and the examples, with where the open one is on disk
export const refreshProjects = () => backend().list(PROJECT).then(({ current, projects: list }) => Object.assign(projects, { list, path: current.path }), () => {});

// where the open project is kept, in words: its folder on disk, this browser, or the folder picked
export const keptAt = () => {
  const store = storage.stores.find((s) => s.role === 'project');
  return store?.kind === 'server' ? projects.path.replace(/[\\/]+$/, '') || 'the dev server' : store?.label ?? '';
};


// a project opened in this window; template: the Character preset a new, empty one starts from
export function openProject(name, template) {
  const url = new URL(location.href);
  url.search = '';
  if (name !== 'project') url.searchParams.set('project', name);
  if (template) url.searchParams.set('template', template);
  location.assign(url);
}
export const newProject = (template) => backend().create('untitled').then((name) => openProject(name, template));
// a new project from a template project (one whose settings mark it a template): extending it, its datablocks linked to
// the template's, or a clone, a full copy
export const newFromProject = (from, example = false, clone = false) => backend().copy({ from, name: from, example, clone }).then(openProject);
// the dev server's data folder, from where the open project is kept
export const dataFolder = () => projects.path.replace(/[\\/]+projects?([\\/][^\\/]+)?[\\/]*$/, '');
