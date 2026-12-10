// Use on Phone: where this dev server answers, whether this device trusts its local certificate authority, and the
// prompt a phone on the network gets until it does. A clicked-through certificate still counts as a secure context,
// so trust is tested: a service worker won't register over an untrusted certificate, and an http page reaches the
// https server only when the device trusts it.
import { reactive, ref } from 'vue';
import { pref, setPref } from '@/store/device.js';
import { DEV_SERVER } from '@/core/dev-server.js';

const DAY = 864e5;
export const phoneOpen = ref(false);
export const phone = reactive({ info: null, trusted: null, webgpu: null, installable: null, prompt: false, downloaded: false });

const onThisPc = (host) => /^(localhost|127(\.\d+){3}|\[::1\])$/.test(host);
export const secure = () => location.protocol === 'https:' && isSecureContext;
export const urlOf = (scheme, host, port) => `${scheme}://${host}:${port}/`;
export const httpsHere = () => phone.info && urlOf('https', location.hostname, phone.info.httpsPort);

async function trustsAuthority() {
  if (location.protocol === 'http:') return fetch(`${httpsHere()}api/phone`).then((r) => r.ok, () => false);
  if (!isSecureContext) return false;
  if (!navigator.serviceWorker) return true;
  try {
    await (await navigator.serviceWorker.register('/api/phone/probe-sw.js', { scope: '/api/phone/probe/' })).unregister();
    return true;
  } catch (e) { return !/ssl|certificate/i.test(e.message); }
}

export async function checkDevice() {
  phone.trusted = phone.webgpu = null;
  if (!DEV_SERVER) return;
  phone.info ??= await fetch('/api/phone').then((r) => (r.ok ? r.json() : null), () => null);
  if (!phone.info) return;
  [phone.trusted, phone.webgpu] = await Promise.all([trustsAuthority(), navigator.gpu?.requestAdapter().then(Boolean, () => false) ?? false]);
}

// this device's platform, and the one step it needs next to run Aya trusted and installed: null when done
export const platform = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : /Windows/.test(navigator.userAgent) ? 'windows' : /Mac/.test(navigator.userAgent) ? 'mac' : 'other';
export const standalone = matchMedia('(display-mode: standalone)').matches;
export const downloaded = () => +pref('aya:phone:downloaded', 0) > 0;
export const markDownloaded = () => { setPref('aya:phone:downloaded', Date.now()); phone.downloaded = true; };
phone.downloaded = downloaded();
const AFTER_DOWNLOAD = {
  android: 'Install it: Settings > Security > Install a certificate > CA certificate (Samsung: Security and privacy > More security settings > Install from device storage > CA certificate). Then close Chrome completely, swiping it away in recent apps, and open this page again: Chrome keeps distrusting the page until it restarts.',
  ios: 'Install it: Settings > General > VPN & Device Management > the Aya profile, then Settings > General > About > Certificate Trust Settings > full trust for the Aya local CA. Then reload this page.',
  windows: 'Open it: Install Certificate > Current User > Place all certificates in the following store > Browse > Trusted Root Certification Authorities, then Yes. Left to choose its store, Windows files it where browsers ignore it. Then close every Chrome window and open this page again.',
  mac: 'Open it in Keychain Access, double-click the Aya local CA, and under Trust set When using this certificate to Always Trust. Then quit the browser and open this page again.',
  other: "Add it to this device's trusted certificate authorities, then restart the browser and open this page again.",
};
export function nextStep() {
  if (!phone.info || phone.trusted == null) return null;
  if (secure() && phone.trusted) return standalone ? null : { title: 'Install Aya as an app', text: platform === 'ios' ? 'Safari: Share > Add to Home Screen.' : platform === 'android' ? 'Chrome menu > Add to Home screen > Install.' : 'Chrome menu > Cast, save and share > Install page as app.' };
  if (phone.trusted) return { title: 'Switch to HTTPS', text: 'This device trusts Aya: open the HTTPS address.', open: true };
  if (phone.downloaded) return { title: 'Install the certificate and restart the browser', text: AFTER_DOWNLOAD[platform] };
  return { title: "Download Aya's certificate", text: 'Once per device: over trusted HTTPS Aya gets WebGPU, project storage, the camera and Install as an app.', download: true };
}

const snoozed = () => pref('aya:phone:never') || +pref('aya:phone:snooze', 0) > Date.now();
export const snooze = () => { setPref('aya:phone:snooze', Date.now() + DAY); phone.prompt = false; };
export const neverAsk = () => { setPref('aya:phone:never', 1); phone.prompt = false; };

// the prompt shows on any address but this PC's own (an IP, its name, a name the router gives it) until the page is
// https with the authority trusted
export async function offerSetup() {
  if (onThisPc(location.hostname) || snoozed()) return;
  await checkDevice();
  phone.prompt = !!phone.info && !(secure() && phone.trusted);
}

globalThis.addEventListener?.('beforeinstallprompt', (e) => { e.preventDefault(); phone.installable = e; });
globalThis.addEventListener?.('appinstalled', () => { phone.installable = null; });
