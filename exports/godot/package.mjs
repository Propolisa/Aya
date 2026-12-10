// node exports/godot/package.mjs <project> [character]: has Aya's test server write a project's packages (the app hands
// on each Character's data as it opens the project) and waits for the Character's manifest
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { realBrowser, playground } from '../../scripts/browser.mjs';

const [project, id = 'mannequin'] = process.argv.slice(2);
// (an example, example:<name>, is written as example-<name>)
const manifest = fileURLToPath(new URL(`../../data/exports/packages/${project.replace(':', '-')}/${id}/manifest.json`, import.meta.url));
const before = existsSync(manifest) ? statSync(manifest).mtimeMs : 0, { browser, page } = await realBrowser({ headless: true });
await page.goto(playground(`project=${project}`));
const until = Date.now() + 60000;
while (Date.now() < until && !(existsSync(manifest) && statSync(manifest).mtimeMs > before)) await new Promise((r) => setTimeout(r, 250));
await browser.close();
console.log(existsSync(manifest) && statSync(manifest).mtimeMs > before ? `written: ${manifest}` : 'no package written in 60 s');
