// Projects on the dev server (server/project.js), a Backend (backend.js): data/projects, the working one in data/project,
// Global in data/global and the examples in projects/, read only.
import { devServerStore } from './dev-server-store.js';

export function devServerBackend({ base = '', hot } = {}) {
  const json = async (res) => { const v = await res.json(); if (!res.ok) throw new Error(v.error ?? res.statusText); return v; };
  const post = (action, body) => fetch(`${base}/api/projects/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(json);
  return {
    kind: 'devServer', label: 'Dev Server',
    list: (current) => fetch(`${base}/api/projects`, { headers: current ? { 'x-aya-project': current } : {} }).then(json),
    create: async (name) => (await post('new', { name })).name,
    copy: async ({ from, name, example = false, clone = false }) => (await post('copy', { from, name, example, clone })).name,
    store: async (name, options) => devServerStore({ project: name ?? null, base, hot, ...options }),
  };
}
