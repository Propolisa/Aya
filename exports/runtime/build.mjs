// The runtime bundle (index.js) as one ES module a host loads: node exports/runtime/build.mjs [outDir]
import { build } from 'vite';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export const OUT = at('../../data/exports/runtime/');
// a game's runtime compiles scripts without the app's parser (src/scripts/evaluate.js): their lines are reported at export
const slashed = (p) => p.replaceAll('\\', '/'), COMPILE = slashed(at('../../src/scripts/compile.js'));
export const gameModules = { name: 'aya-game-modules', enforce: 'pre', async resolveId(spec, importer, options) {
  const found = await this.resolve(spec, importer, { ...options, skipSelf: true });
  return found && slashed(found.id) === COMPILE ? slashed(at('../../src/scripts/evaluate.js')) : null;
} };
export async function buildRuntime(outDir = OUT, minify = false) {
  await build({
    configFile: false, logLevel: 'warn', publicDir: false, plugins: [gameModules], resolve: { alias: [{ find: '@', replacement: at('../../src') }, { find: /^vue$/, replacement: at('./shims/vue.js') }, { find: /^zod$/, replacement: at('./shims/zod.js') }] },
    build: { outDir, emptyOutDir: true, minify, target: 'es2022', lib: { entry: at('./index.js'), formats: ['es'], fileName: 'aya' } },
  });
}
// the game-side runtime (src/motion/game/index.js) as one ES module, Babylon left to the game: its code
export async function bundleGameRuntime(minify = false) {
  const [out] = await build({
    configFile: false, logLevel: 'warn', publicDir: false, plugins: [gameModules], resolve: { alias: [{ find: '@', replacement: at('../../src') }] },
    build: { write: false, minify, lib: { entry: at('../../src/motion/game/index.js'), formats: ['es'], fileName: 'aya-runtime' }, rollupOptions: { external: ['babylonjs', 'babylonjs-loaders'] } },
  });
  return out.output[0].code;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await buildRuntime(process.argv[2] ?? OUT, process.argv.includes('--minify'));
