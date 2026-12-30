// One browser kept open for checks (browser.mjs KEPT): the owner's Chrome on Desktop 2 with a profile of its own, whose cached
// files, shaders and pipelines each check finds ready. It runs until stopped. node scripts/kept-browser.mjs
import { realBrowser, KEPT } from './browser.mjs';

process.env.AYA_FRESH = '1';
const { browser } = await realBrowser({ intel: false, shaders: true, size: [1300, 1050], args: [`--remote-debugging-port=${new URL(KEPT).port}`, '--remote-debugging-address=127.0.0.1'], viewport: null });
console.log(`kept open at ${KEPT}`);
await new Promise((done) => { browser.on('close', done); process.on('SIGINT', done); });
