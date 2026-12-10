// Where the generator runs: the one seam between Node and the browser. The generator's modules read sources, resolve
// paths and hash only through the host an entry point installs: host.node.mjs (the files on disk) or host.browser.js
// (the sources bundled with the app, exports/codegen/bundle.node.mjs). No other generator module touches either side.
/** @typedef {{ root: string, path: { dirname(p: string): string, resolve(...p: string[]): string, relative(from: string, to: string): string },
 *   read(file: string): string, exists(file: string): boolean, hash(text: string): string }} Host */
let current = null;

/** @param {Host} host */
export const useHost = (host) => { current = host; };
/** @returns {Host} */
export function host() {
  if (!current) throw new Error('no generator host: import exports/codegen/host.node.mjs or host.browser.js first');
  return current;
}
