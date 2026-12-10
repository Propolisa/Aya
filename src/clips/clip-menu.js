// A menu of Clips: when they come from both the project and Global, one tab for each, each with the same rows around them.
import { state } from '@/aya.js';
import { openMenu, showTab } from '@/ui/menu.js';

export const inProject = (key) => !!state.value.clips?.[key];
export function openClipMenu(anchor, keys, row, { head = [], tail = [], title } = {}) {
  const list = (ks) => [...head, ...ks.map(row), ...tail];
  const project = keys.filter(inProject), global = keys.filter((k) => !inProject(k));
  const tabs = project.length && global.length ? [{ label: `Project (${project.length})`, items: list(project) }, { label: `Global (${global.length})`, items: list(global) }] : undefined;
  // (opens on the tab holding a checked row, else the project's)
  const menu = openMenu(list(keys), anchor, { title, tabs });
  if (tabs) { const at = tabs.findIndex((t) => t.items.some((r) => r?.checked)); if (at > 0) showTab(menu, at); }
  return menu;
}
