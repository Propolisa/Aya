// Links this folder into VS Code's extensions (a junction on Windows), so the extension follows the repo: node install.mjs
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url)), { publisher, name, version } = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const extensions = join(homedir(), '.vscode', 'extensions'), at = join(extensions, `${publisher}.${name}-${version}`);
mkdirSync(extensions, { recursive: true });
if (!existsSync(at)) symlinkSync(here, at, 'junction');
console.log(`Ayascript for VS Code: ${at}. Reload VS Code (Developer: Reload Window) to start it.`);
