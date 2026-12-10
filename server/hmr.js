// Hot updates on request: an edited file's update is held, and the page is told (aya:changes, each file with when it
// changed); a page's aya:accept sends every held update as Vite would have, a full reload for a file not in the graph.
export const heldHmr = () => {
  const held = new Map();
  let client = null;
  const changes = () => ({ files: [...held].map(([file, at]) => ({ file, at })) });
  return {
    name: 'aya-held-hmr',
    configureServer(server) {
      client = server.environments.client;
      client.hot.on('aya:accept', () => {
        for (const file of held.keys()) {
          const modules = [...client.moduleGraph.getModulesByFile(file) ?? []];
          if (!modules.length) { held.clear(); return client.hot.send({ type: 'full-reload' }); }
          modules.forEach((m) => client.reloadModule(m));
        }
        held.clear();
        client.hot.send('aya:changes', changes());
      });
      client.hot.on('aya:changes', (_, from) => from.send('aya:changes', changes()));
    },
    hotUpdate({ type, file, timestamp, modules }) {
      if (this.environment.name !== 'client' || type !== 'update') return;
      // (a page loaded meanwhile gets the new code; only the pages open wait)
      modules.forEach((m) => this.environment.moduleGraph.invalidateModule(m));
      held.set(file, timestamp);
      client.hot.send('aya:changes', changes());
      return [];
    },
  };
};
