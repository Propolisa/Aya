// Exports built on the dev server: POST /api/export { project, out, settings } runs scripts/export.mjs, the module an
// export in the browser runs, into a folder on this machine (out, absolute or from the checkout), from the packages the
// server keeps written, and answers its progress and result as JSON lines as they come.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), SCRIPT = fileURLToPath(new URL('../scripts/export.mjs', import.meta.url));
const body = (req) => new Promise((done) => { let s = ''; req.on('data', (d) => { s += d; }); req.on('end', () => done(s)); });

export const exportServer = () => ({
  name: 'aya-export',
  configureServer(server) {
    server.middlewares.use('/api/export', async (req, res) => {
      if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
      const { project, out, settings: s } = JSON.parse(await body(req));
      const args = [SCRIPT, project, `--engine=${s.engine}`, `--out=${resolve(ROOT, out)}`, `--code=${s.code ?? ''}`, `--packages=${s.packages ?? ''}`,
        ...(s.characters?.length ? [`--characters=${s.characters.join(',')}`] : []), ...(s.runtime === false ? ['--no-runtime'] : []), `--ready=${s.ready ?? 'import'}`, '--json'];
      res.setHeader('content-type', 'application/x-ndjson');
      const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.pipe(res);
      child.stderr.on('data', (d) => console.warn(`aya export: ${d}`));
      req.on('close', () => child.exitCode === null && child.kill());
    });
  },
});
