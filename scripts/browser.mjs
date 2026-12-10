// The real browser the checks drive (course.mjs, stress.mjs): the owner's Chrome, headed, on a virtual desktop of
// its own (Desktop 2, or WAVES_DESKTOP), out of the way of the work on the desktop in view but there to watch when
// switched to. Windows opens a new window on the desktop in view, so it opens far off the screen (AWAY), is moved to its
// desktop, and only then comes onto the screen there; Chromium is told not to slow a window it cannot see. The move
// uses VirtualDesktop.exe (MScholtes' VirtualDesktop, built from its source into the bylonder checkout's
// .tools/virtualdesktop); without it, or should the move fail, the window stays off the screen and still runs.
// headless: a fallback with no window at all, given the GPU (else it would draw in software and stall).
import { createRequire } from 'module';
import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { basename } from 'path';
const require = createRequire(import.meta.url), tool = (p) => fileURLToPath(new URL(`../.tools/${p}`, import.meta.url));
process.env.PLAYWRIGHT_BROWSERS_PATH = tool('playwright');
const { chromium } = require('playwright');
const MOVER = tool('virtualdesktop/VirtualDesktop.exe'), DESKTOP = +(process.env.WAVES_DESKTOP ?? 2);
const AWAY = -32000, SHOWN = [40, 40], TRIES = 25, WAIT = 40; // (px; px; the window looked for TRIES times WAIT ms apart)
const AWAKE = ['--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];

// Aya's test server (npm run dev:test, no hot updates): AYA, else the live checkout's, as a worktree must name its own
export function ayaUrl(scheme = 'http') {
  if (process.env.AYA) return process.env.AYA;
  if (basename(fileURLToPath(new URL('..', import.meta.url))) !== 'Aya') throw new Error('set AYA to your own Aya dev server (worktrees never default to the live one)');
  return `${scheme}://localhost:${scheme === 'https' ? 5521 : 5520}`;
}

// Aya's Playground with these query parameters (Aya's dev server proxies the corpus server)
export const playground = (query) => `${ayaUrl()}/?view=playground&${query}`;

// SVG markup as a picture: over an Aya page, so the theme's colours (its CSS variables) apply
export async function svgPicture(browser, markup, file) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, ignoreHTTPSErrors: true });
  await page.goto(`${ayaUrl()}/?workspace=gym`); await page.waitForLoadState('networkidle');
  await page.evaluate((m) => { const d = Object.assign(document.createElement('div'), { id: 'svg-picture', innerHTML: m }); Object.assign(d.style, { position: 'fixed', inset: '0 auto auto 0', zIndex: 99999, background: 'var(--background)', padding: '8px', width: 'max-content' }); document.body.append(d); }, markup);
  await page.locator('#svg-picture').screenshot({ path: file }); await page.close();
}

// a browser, a context (Playwright's newContext options) and its page, the window on its desktop (Aya's
// self-signed HTTPS accepted; `args`: more of Chromium's switches (a fake camera))
// (headed, the owner's own Chrome where it is installed, with a fresh profile: what they play on; AYA_BROWSER=chromium
// for Playwright's)
const CHROME = process.env.AYA_BROWSER !== 'chromium' && existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? { channel: 'chrome' } : {};
export async function realBrowser({ headless = false, size = [920, 680], args = [], ...options } = {}) {
  const browser = await chromium.launch(headless ? { args: [...GPU, ...args] } : { ...CHROME, headless: false, args: [`--window-size=${size[0]},${size[1]}`, `--window-position=${AWAY},${AWAY}`, ...AWAKE, ...args] });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, ...options }), page = await context.newPage();
  if (process.env.AYA_SHOW_INPUT) await context.addInitScript(showInput);
  if (!headless && await toDesktop(page)) await onScreen(page, size);
  return { browser, context, page };
}
// (AYA_SHOW_INPUT: the input a check sends, drawn over the page for whoever watches: a ring at the pointer, filled
// while a button is down, and the keys pressed, held and let go, in a caption; drawn over everything and taking no input)
function showInput() {
  addEventListener('DOMContentLoaded', () => {
    const el = (css) => Object.assign(document.body.appendChild(document.createElement('div')), { style: `position:fixed;pointer-events:none;z-index:2147483647;${css}` });
    const ring = el('width:28px;height:28px;margin:-14px 0 0 -14px;border:3px solid #ff3b30;border-radius:50%;left:-50px;top:-50px;transition:background .05s');
    const caption = el('left:50%;bottom:48px;transform:translateX(-50%);padding:6px 14px;border-radius:8px;background:#000c;color:#fff;font:600 20px system-ui;display:none');
    let fade = 0;
    const say = (text) => { caption.textContent = text; caption.style.display = ''; clearTimeout(fade); fade = setTimeout(() => { caption.style.display = 'none'; }, 1500); };
    const name = (e) => [e.ctrlKey && e.key !== 'Control' && 'Ctrl', e.shiftKey && e.key !== 'Shift' && 'Shift', e.altKey && e.key !== 'Alt' && 'Alt', e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+');
    const on = { capture: true, passive: true };
    addEventListener('pointermove', (e) => { ring.style.left = `${e.clientX}px`; ring.style.top = `${e.clientY}px`; }, on);
    addEventListener('pointerdown', (e) => { ring.style.background = '#ff3b3088'; say(['Click', 'Middle drag', 'Right click'][e.button] ?? 'Button'); }, on);
    addEventListener('pointerup', () => { ring.style.background = ''; }, on);
    addEventListener('wheel', (e) => say(e.deltaY < 0 ? 'Wheel up' : 'Wheel down'), on);
    addEventListener('keydown', (e) => { if (!e.repeat) say(name(e)); }, on);
  });
}
const run = (file, args) => new Promise((done) => execFile(file, args, { windowsHide: true }, (err, out) => done(String(out ?? '').trim())));
// (found by a title of its own for the moment: its handle, as Windows lists it once the caption has caught up with the
// page, is handed to the mover; true once it is on its desktop)
async function toDesktop(page) {
  if (!existsSync(MOVER)) { console.log(`(${MOVER} missing: the window stays off the screen)`); return false; }
  const mark = `aya-check-${process.pid}-${Date.now()}`; await page.setContent(`<title>${mark}</title>`);
  for (let k = 0; k < TRIES; k++) {
    const handle = await run('powershell', ['-NoProfile', '-Command', `(Get-Process chrome | Where-Object { $_.MainWindowTitle -like '${mark}*' } | Select-Object -First 1).MainWindowHandle`]);
    if (/^\d+$/.test(handle)) {
      const said = await run(MOVER, [`/GetDesktop:${DESKTOP - 1}`, `/MoveWindowHandle:${handle}`]);
      if (/moved to desktop/i.test(said)) return true;
      console.log(`(the window could not move to Desktop ${DESKTOP}, so it stays off the screen: ${said.split('\n').at(-1)})`); return false;
    }
    await new Promise((r) => setTimeout(r, WAIT));
  }
  console.log(`(the window was not found to move to Desktop ${DESKTOP}, so it stays off the screen)`); return false;
}
// (brought onto the screen of its desktop through Chromium's own window bounds)
async function onScreen(page, [width, height]) {
  const cdp = await page.context().newCDPSession(page), { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: SHOWN[0], top: SHOWN[1], width, height, windowState: 'normal' } }); await cdp.detach();
}
