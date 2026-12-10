// Takes from the Mocap workspace: a recording of the fake camera playing the test clip (clip.mjs) with the Clip editor's
// Record, then the clip's webm read frame by frame with Open Video; each kept as a Take judged by the clip checks and
// placed in the Clip shown. Prints
// each take's grade, foot slide, jitter and floating; writes a picture of the recorded take open in Data.
// Usage: AYA=https://localhost:<port> node scripts/mocap/take.mjs <project> <picture.png> [--headless]
import { fileURLToPath } from 'node:url';
import { realBrowser, ayaUrl } from '../browser.mjs';

const args = process.argv.slice(2), [project, picture] = args.filter((a) => !a.startsWith('--')), headless = args.includes('--headless');
const clip = (ext) => fileURLToPath(new URL(`../../data/cache/mocap/clips/wave-ok.${ext}`, import.meta.url));
const { browser, page } = await realBrowser({ headless, size: [1500, 860], viewport: { width: 1480, height: 760 }, permissions: ['camera'],
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${clip('y4m')}`] });
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(`${ayaUrl('https')}/?workspace=mocap&project=${project}`);
await page.waitForFunction(() => { try { return globalThis.aya.mocap.session.character; } catch { return false; } }, null, { timeout: 300000, polling: 500 });
// (the newest take kept once the Clip editor has placed it)
const kept = async (was) => {
  await page.waitForFunction((w) => { const c = globalThis.aya.clips.editor; return !c.recording && Object.keys(globalThis.aya.mocap.takes()).length > w; }, was, { timeout: 300000, polling: 500 });
  return page.evaluate(() => ({ id: Object.keys(globalThis.aya.mocap.takes()).at(-1), status: globalThis.aya.clips.editor.status }));
};
await page.getByRole('button', { name: 'Camera', exact: true }).click();
await page.waitForFunction(() => globalThis.aya.mocap.stats.fps > 0, null, { timeout: 120000, polling: 250 });
await page.click('[data-record]');
await page.waitForTimeout(6500);
await page.click('[data-record]');
const recorded = await kept(0);
console.log('clip shown:', await page.evaluate(() => JSON.stringify(globalThis.aya.clips.shown()?.tracks.map((t) => t.strips.map((s) => s.clip)))));
await page.getByRole('button', { name: 'Stop', exact: true }).click();
const chooser = page.waitForEvent('filechooser');
await page.getByRole('button', { name: 'Open Video' }).click();
await (await chooser).setFiles(clip('webm'));
const read = await kept(1);
for (const take of [recorded, read]) {
  const q = await page.evaluate((id) => { const t = globalThis.aya.mocap.takes()[id]; return t && { frames: t.frames.length, ...t.quality, spans: t.quality.spans.length, checks: undefined, decision: undefined }; }, take.id);
  console.log(`${take.id}: ${JSON.stringify(q)}`);
}
await page.getByText('Data', { exact: true }).first().click();
await page.getByText(recorded.id).first().click();
await page.waitForTimeout(2500);
await page.screenshot({ path: picture });
await browser.close();
