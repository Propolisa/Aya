// Aya's test server for browser checks: the dev server without hot updates, so a page keeps the code it loaded while
// files are saved, and the next page loads them (npm run dev:test on 5520, dev:test-https on 5521), with its own
// dependency cache so optimizing never breaks the dev server's pages
import config from '../vite.config.js';

export default async (env) => {
  const c = await config(env), port = env.mode === 'https' ? 5521 : 5520;
  return { ...c, cacheDir: `node_modules/.vite-${env.mode === 'https' ? 'test-https' : 'test'}`, server: { ...c.server, port, strictPort: true, hmr: false } };
};
