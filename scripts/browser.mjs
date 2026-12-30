// The real browser the checks drive (course.mjs, stress.mjs): the owner's Chrome, headed, on a virtual desktop of
// its own (Desktop 2, or WAVES_DESKTOP), out of the way of the work on the desktop in view but there to watch when
// switched to. Windows opens a new window on the desktop in view, so it opens far off the screen (AWAY), is moved to its
// desktop, and only then comes onto the screen there; Chromium is told not to slow a window it cannot see. The move
// uses VirtualDesktop.exe (MScholtes' VirtualDesktop, built from its source into the bylonder checkout's
// .tools/virtualdesktop); without it, or should the move fail, the window stays off the screen and still runs.
// headless: a fallback with no window at all, given the GPU (else it would draw in software and stall).
import { createRequire } from 'module';
import { execFile } from 'child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir, uptime } from 'os';
import { fileURLToPath } from 'url';
import { basename, join } from 'path';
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

// (the window drawn by the integrated GPU: a discrete one behind it holds a window off the desktop in view for up to
// 30 s a frame; the adapter is pinned for this launch only, found once a boot as Chrome lists it)
const ADAPTER = join(tmpdir(), 'aya-check-adapter.json'), BOOT = Math.round((Date.now() / 1000 - uptime()) / 60);
async function onIntel() {
  if (process.platform !== 'win32') return [];
  let known = existsSync(ADAPTER) && JSON.parse(readFileSync(ADAPTER, 'utf8'));
  if (known?.boot !== BOOT) {
    const browser = await chromium.launch({ ...CHROME, headless: true }), page = await browser.newPage();
    await page.goto('chrome://gpu'); await page.waitForTimeout(1000);
    const text = await page.evaluate(() => { const all = (n) => (n.shadowRoot ? all(n.shadowRoot) : '') + [...n.childNodes].map((c) => (c.nodeType === 3 ? c.textContent : all(c))).join(' '); return all(document.body); });
    await browser.close();
    const [, high, low] = text.match(/VENDOR= 0x8086[^\n]*?LUID=\{(\d+),(\d+)\}/) ?? [];
    known = { boot: BOOT, luid: low && `${high},${low}` };
    writeFileSync(ADAPTER, JSON.stringify(known));
  }
  return known.luid ? [`--use-adapter-luid=${known.luid}`] : [];
}

// a browser, a context (Playwright's newContext options) and its page, the window on its desktop (Aya's
// self-signed HTTPS accepted; `args`: more of Chromium's switches (a fake camera); `intel` false leaves the GPU to Chrome)
// (headed, the owner's own Chrome where it is installed, with a fresh profile: what they play on; AYA_BROWSER=chromium
// for Playwright's; headless: Playwright's unless `chrome`)
const CHROME = process.env.AYA_BROWSER !== 'chromium' && existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? { channel: 'chrome' } : {};
// (`shaders`: a profile kept for its compiled shaders alone, all else cleared, as a first draw of the cloth's programs
// compiles for 30 s on a fresh one; a check started while another holds it takes the next free one)
// (WebGL's programs and WebGPU's pipelines are kept in the profile's own GPUCache and Dawn caches)
const SHADERS = join(tmpdir(), 'aya-check-profile'), COMPILED = new Set(['ShaderCache', 'GrShaderCache', 'GPUPersistentCache', 'GPUCache', 'DawnWebGPUCache', 'DawnGraphiteCache']);
const clearAllBut = (dir) => {
  for (const name of readdirSync(dir)) {
    if (name === 'Default') clearAllBut(join(dir, name));
    else if (!COMPILED.has(name)) rmSync(join(dir, name), { recursive: true, force: true });
  }
};
function shaderProfile(n = 0) {
  const dir = n ? `${SHADERS}-${n}` : SHADERS;
  mkdirSync(dir, { recursive: true });
  try {
    clearAllBut(dir);
  } catch (e) {
    if (e.code !== 'EBUSY' && e.code !== 'EPERM') throw e;
    return shaderProfile(n + 1);
  }
  return dir;
}
// (no check takes the mouse: pointer lock is for a person at play, and holds the owner's pointer from their other windows)
async function mouseFree(context) { await context.addInitScript(() => { Element.prototype.requestPointerLock = undefined; }); return context; }
// (one browser kept open between checks, `node scripts/kept-browser.mjs`: a check opens a tab of its own in it and closes that
// alone, so the page's files, compiled shaders and pipelines are there already; AYA_FRESH=1 for a browser of its own)
export const KEPT = 'http://127.0.0.1:9377';
async function keptTab({ viewport, ...options }) {
  if (process.env.AYA_FRESH || Object.keys(options).length) return null;
  const browser = await chromium.connectOverCDP(KEPT, { timeout: 1500 }).catch(() => null); if (!browser) return null;
  // (a tab bears the check's process in its name; one whose check was cut off is closed)
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } }, context = browser.contexts()[0];
  for (const p of context.pages()) { const [, pid] = String(await Promise.race([p.evaluate(() => window.name).catch(() => ''), new Promise((r) => setTimeout(r, 800, ''))])).match(/^check (\d+)$/) ?? []; if (pid && !alive(+pid)) await p.close().catch(() => {}); }
  const page = await context.newPage(); await page.addInitScript((pid) => { Element.prototype.requestPointerLock = undefined; window.name = `check ${pid}`; }, process.pid); await page.bringToFront(); if (viewport) await page.setViewportSize(viewport);
  const done = async () => { await page.close().catch(() => {}); await browser.close(); }; return { browser: { close: done }, context, page };
}
export async function realBrowser({ headless = false, size = [920, 680], args = [], chrome = false, shaders = false, intel = true, ...options } = {}) {
  const tab = !headless && !args.length && !intel ? await keptTab(options) : null; if (tab) return tab;
  const headed = { ...CHROME, headless: false, args: [`--window-size=${size[0]},${size[1]}`, `--window-position=${AWAY},${AWAY}`, ...AWAKE, ...(intel ? await onIntel() : []), ...args] };
  if (shaders) {
    const context = await mouseFree(await chromium.launchPersistentContext(shaderProfile(), { ...headed, ignoreHTTPSErrors: true, ...options })), page = context.pages()[0] ?? await context.newPage();
    if (await toDesktop(page)) await onScreen(page, size);
    return { browser: context, context, page };
  }
  const browser = await chromium.launch(headless ? { ...(chrome && CHROME), args: [...GPU, ...args] } : headed);
  const context = await mouseFree(await browser.newContext({ ignoreHTTPSErrors: true, ...options })), page = await context.newPage();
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
