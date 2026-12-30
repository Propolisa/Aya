// Each engine's code an export writes, read from this checkout: Aya's glue for the engine, the generated runtime's support
// library for C#, and the game runtime bundled for JavaScript, by path below the export's code folder. The dev server
// answers them at ENGINES_BUNDLE and `vite build` writes them there, for an export in the browser (host.browser.js).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { bundleGameRuntime } from '../../exports/runtime/build.mjs';
import { kernels } from '../../exports/store/build.mjs';

export const ENGINES_BUNDLE = 'aya-export/engines.json';
const at = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));

// a folder's files below it, each kept when `keep(path)`: text, or bytes for a compiled kernel (none when not built)
const BINARY = /\.(spv|dll|so|dylib)$/;
const filesOf = (dir, keep) => (!existsSync(at(dir)) ? {} : Object.fromEntries(readdirSync(at(dir), { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => relative(at(dir), join(f.parentPath, f.name)).replaceAll('\\', '/')).filter(keep).map((p) => [p, BINARY.test(p) ? new Uint8Array(readFileSync(at(`${dir}/${p}`))) : readFileSync(at(`${dir}/${p}`), 'utf8')])));
// the sources as the bundle carries them: bytes as base64 (host.browser.js reads them back)
const bundled = (sources) => JSON.stringify(sources, (_, v) => (v instanceof Uint8Array ? { base64: Buffer.from(v).toString('base64') } : v));
const support = () => Object.fromEntries(Object.entries(filesOf('exports/codegen/support', (p) => !p.includes('/') && p.endsWith('.cs'))).map(([p, t]) => [`Runtime/support/${p}`, t]));

// (the GDExtension listing only the libraries shipped, by platform alone, so the editor and debug builds load the release one)
const shipped = (l, files) => !l.includes('res://addons/aya/bin/') || `bin/${l.split('res://addons/aya/bin/')[1].replace(/".*/, '')}` in files;
function releaseOnly(files) {
  const lines = files['aya_world.gdextension'].split(/\r?\n/).filter((l) => shipped(l, files)).map((l) => l.replace('.release.', '.'));
  if (Object.keys(files).some((p) => p.startsWith('bin/')) && !lines.some((l) => l.includes('res://addons/aya/bin/'))) throw new Error('the GDExtension lists none of the native libraries shipped (addons/aya/bin)');
  return { ...files, 'aya_world.gdextension': lines.join('\n') };
}

export async function engineSources() {
  // (built again when their WGSL or a compiler changed, so a game never carries kernels its runtime refuses)
  kernels();
  return {
    // (with the native scene queries' release library for each platform it was built for: elsewhere C# makes them)
    // (the cloth's GPU kernels as built by exports/store/build.mjs: without them it runs on the CPU)
    godot: { ...releaseOnly(filesOf('exports/godot/addons/aya', (p) => (/\.(cs|gdshaderinc|gdshader|gdextension)$/.test(p) || p.startsWith('store/kernels/') || /^bin\/.*template_release.*\.(dll|so|dylib)$/.test(p)) && !p.startsWith('store/kernels/source/'))), ...support() },
    unity: { ...filesOf('exports/unity/Assets/Aya', (p) => (/\.(cs|shader|asmdef)$/.test(p) || (p.startsWith('Store/Resources/') && !p.endsWith('.meta'))) && !/^(Editor|Runtime)\/|^(Playtest|Equivalence)\.|^Store\/StoreBench\./.test(p)), ...support() },
    babylon: { 'aya-runtime.js': await bundleGameRuntime(), 'aya-runtime.d.ts': readFileSync(at('exports/api/aya-runtime.d.ts'), 'utf8') },
  };
}

// the Vite plugin: the sources answered in dev, made again after a change to src or exports, and written in a build
export const enginesBundle = () => {
  let made = null;
  return {
    name: 'aya-engines-bundle',
    configureServer(server) {
      server.watcher.on('change', (file) => { if (/[\\/](src|exports)[\\/]/.test(file)) made = null; });
      server.middlewares.use(`/${ENGINES_BUNDLE}`, async (_, res) => {
        try { res.setHeader('content-type', 'application/json'); res.end(await (made ??= engineSources().then(bundled))); }
        catch (e) { made = null; res.writeHead(500); res.end(e.message); }
      });
    },
    async generateBundle() { this.emitFile({ type: 'asset', fileName: ENGINES_BUNDLE, source: bundled(await engineSources()) }); },
  };
};
