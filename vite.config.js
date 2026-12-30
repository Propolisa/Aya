// The dev server: the app, and the server plugins that read and write the project, the corpus and the tools' results.
import { fileURLToPath } from 'node:url';
import { hostname } from 'node:os';
import { execSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { defineConfig, searchForWorkspaceRoot } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { chatServer } from './server/chat.js';
import { projectServer } from './server/project.js';
import { importServer } from './server/import.js';
import { mediaServer } from './server/media.js';
import { linksMigration } from './server/migrate-links.js';
import { viewModelMigration } from './server/migrate-view-model.js';
import { gymServer } from './server/gym.js';
import { modelServer } from './server/model.js';
import { trainServer } from './server/train.js';
import { runsServer } from './server/runs.js';
import { atlasServer } from './server/atlas.js';
import { configServer } from './server/config.js';
import { corpusServer } from './server/corpus.js';
import { taxonomyServer } from './server/taxonomy.js';
import { semanticServer } from './server/semantic.js';
import { dataServer } from './server/dataqa.js';
import { packageServer } from './server/package.js';
import { codegenBundle } from './exports/codegen/bundle.node.mjs';
import { enginesBundle } from './src/export/engines.node.mjs';
import { exportServer } from './server/export.js';
import { staticExamples } from './server/static-examples.js';
import { mocapServer } from './server/mocap.js';
import { httpsPlugins, phoneServer } from './server/phone.js';
import { heldHmr } from './server/hmr.js';
import { lookUpNames } from './server/certs.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
// GET /api/version: this checkout's git commit, with + when it has uncommitted changes (what a review was made on)
const gitVersion = () => { try { const git = (args) => execSync(`git ${args}`, { cwd: at('.') }).toString().trim(); return `${git('rev-parse --short HEAD')}${git('status --porcelain --untracked-files=no') ? '+' : ''}`; } catch { return ''; } };
// (the version: the dev server's as it runs, a build's as it was built)
const versionServer = () => ({ name: 'aya-version', configureServer(server) { server.middlewares.use('/api/version', (_, res) => res.end(gitVersion())); }, config: (_, { command }) => (command === 'build' ? { define: { 'import.meta.env.AYA_VERSION': JSON.stringify(gitVersion()) } } : {}) });
const ISOLATION = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' };
// (on every answer, the API's too: a worker script without them, as onnxruntime's threads, never starts in the isolated
// page, and the runtime waits for it forever)
const isolationServer = () => ({ name: 'aya-isolation', configureServer(server) { server.middlewares.use((_, res, next) => { for (const [k, v] of Object.entries(ISOLATION)) res.setHeader(k, v); next(); }); } });
const HOST = hostname().toLowerCase(), HOSTS = [HOST, `${HOST}.local`, ...await lookUpNames()];
// `npm run dev:https` (--mode https): a certificate from this checkout's local authority (.certs) for these names
// and the LAN addresses, which a phone trusts once it installs the authority (Help > Use on Phone)
const CERTS = at('./.certs');
const secure = async (https) => (https ? httpsPlugins(CERTS, ['localhost', ...HOSTS]) : []);

// (the server plugins read the app's modules, so Vite counts them as the config's: an edit to one restarted the server)
const appNotConfig = () => ({ name: 'app-not-config', configResolved(c) { const app = c.configFileDependencies.filter((f) => f.includes('/src/')); for (const f of app) c.configFileDependencies.splice(c.configFileDependencies.indexOf(f), 1); } });

export default defineConfig(async ({ command, mode }) => ({
  // (a build runs from any folder, as GitHub Pages serves a repository's site under /<repository>/)
  base: command === 'build' ? './' : '/',
  plugins: [isolationServer(), ...await secure(mode === 'https'), appNotConfig(), versionServer(), vue(), tailwindcss(), chatServer(), linksMigration(), viewModelMigration(), projectServer(), importServer(), mediaServer(), gymServer(), modelServer(), trainServer(), runsServer(), atlasServer(), configServer(), corpusServer(), taxonomyServer(), semanticServer(), dataServer(), packageServer(), exportServer(), codegenBundle(), enginesBundle(), staticExamples(), mocapServer(), phoneServer(CERTS), heldHmr()],
  resolve: { alias: [{ find: '@', replacement: at('./src') }] },
  // (each mode its own optimized dependencies: sharing them, the http and https servers each made them again on start)
  cacheDir: mode === 'https' ? 'node_modules/.vite-https' : 'node_modules/.vite',
  // (data/ is the server's to read and write, never the page's: watching it would reload the page on every save)
  // (cross-origin isolation, as public/isolation-sw.js gives a host that sends no headers)
  preview: { headers: ISOLATION },
  // (module workers that start workers of their own, as training's do)
  worker: { format: 'es' },
  server: { headers: ISOLATION, port: 5515, host: true, allowedHosts: HOSTS, strictPort: true,
    // (the SDF package linked from beside the repo, its workers included)
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), realpathSync('node_modules/@propolisa/sdf')] }, watch: { ignored: ['**/data/**', '**/.tools/**', '**/x/**', '**/.eq-old/**', '**/exports/**', '**/.venv-semantic/**', '**/dist/**', '**/tools/**', '**/.claude/**', '**/*.scratch.*', '**/scripts/gym-out/**'] } },
  // (the app, and the manual Help > Manual opens)
  build: { rollupOptions: { input: { main: at('./index.html'), docs: at('./docs.html') } } },
  optimizeDeps: { include: ['babylonjs', 'babylonjs-loaders', 'mediabunny', 'jsqr'] },
}));
