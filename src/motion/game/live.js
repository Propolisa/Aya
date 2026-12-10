// The live loop between Aya and a game. In the same browser Aya posts every edit to a Character's data on a
// BroadcastChannel the moment it is made; beside it (another browser, a phone) the dev server tells each page served
// by it when a package's files were written (aya:package, with the manifest). A game follows both and swaps the
// Character as it plays (character.js swap).
import { readPackage } from './character.js';

export const CHANNEL = 'aya:package';
const now = () => performance.timeOrigin + performance.now();

// Aya's side: a Character's data as edited, stamped with when it was sent
let channel = null;
export function publish(project, data) {
  channel ??= new BroadcastChannel(CHANNEL);
  channel.postMessage({ project, id: data.id, data, sent: now() });
}
// Aya's side: answer games that join with what they follow now
export function onJoin(answer) {
  channel ??= new BroadcastChannel(CHANNEL);
  channel.addEventListener('message', ({ data: m }) => { if (m.join) answer(m.join); });
}

/** A game's side: `character` (a GameCharacter) kept to its package at `base` as Aya edits it; `hot` is the game's
 * import.meta.hot, for the dev server's file feed. Answers a stop function. */
export function follow(character, { project, id, base, hot = null }) {
  const live = new BroadcastChannel(CHANNEL), mine = (m) => m.id === id && (m.project ?? null) === (project ?? null);
  let reading = Promise.resolve();
  const same = (pkg) => pkg.model.hash === character.pkg.model.hash && JSON.stringify(pkg.data) === JSON.stringify(character.pkg.data);
  const reread = (sent) => (reading = reading.then(() => readPackage(base, character.pkg.model)).then((pkg) => {
    if (same(pkg)) character.pkg.manifest = pkg.manifest; else character.swap({ ...pkg, sent, via: 'files' });
  }, (e) => console.warn(`aya: ${e.message}`)));
  live.addEventListener('message', ({ data: m }) => {
    if (!m.data || !mine(m) || JSON.stringify(m.data) === JSON.stringify(character.pkg.data)) return;
    if (character.accepts(m.data)) character.swap({ ...character.pkg, data: m.data, sent: m.sent, via: 'channel' });
  });
  live.postMessage({ join: { project, id } });
  const onFiles = (m) => { if (mine(m) && m.manifest.version !== character.pkg.manifest?.version) reread(m.sent); };
  hot?.on('aya:package', onFiles);
  return () => { live.close(); hot?.off?.('aya:package', onFiles); };
}
