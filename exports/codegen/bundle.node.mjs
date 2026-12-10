// The generator's sources bundled for the browser (host.browser.js): every module the runtime and a project's scripts
// can reach, by path from the repository's root, without the scripts of the packages on disk (an export lays its
// project's over them). The dev server answers it at BUNDLE and `vite build` writes it there beside the app.
import { ROOT } from './host.node.mjs';
import { host } from './host.js';
import { moduleOrder, rel } from './graph.mjs';
import { SCRIPTS } from './scripts.js';
import { BUNDLE } from './bundle.js';

export { BUNDLE };

export function sourceBundle() {
  const files = {};
  for (const entry of [undefined, 'src/scripts/api.js', 'exports/runtime/shims/compile.js'])
    for (const file of moduleOrder(entry).order) if (!rel(file).startsWith(`${SCRIPTS}/`)) files[rel(file)] = host().read(file);
  return files;
}

// the Vite plugin: the bundle answered in dev, written as an asset in a build
export const codegenBundle = () => ({
  name: 'aya-codegen-bundle',
  configureServer(server) {
    server.middlewares.use(`/${BUNDLE}`, (_, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(sourceBundle())); });
  },
  generateBundle() { this.emitFile({ type: 'asset', fileName: BUNDLE, source: JSON.stringify(sourceBundle()) }); },
});
