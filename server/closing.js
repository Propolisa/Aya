// A plugin's watcher, timer or stop function ended with its dev server, so a config reload, which makes a new server,
// leaves none behind
export const closing = (server, handle) => {
  server.httpServer?.once('close', () => (typeof handle === 'function' ? handle() : handle.close ? handle.close() : clearInterval(handle)));
  return handle;
};
