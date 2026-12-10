// The scripts as the interface shows them: every Script loaded as the project changes, each one's status, and the
// script the Text Editor shows (the active one).
import { computed, shallowRef } from 'vue';
import { doc, run, state } from '@/aya.js';
import { activeId } from '@/ui/props/active.js';
import { syncScripts, onScripts } from './run.js';
import { contracts } from './contracts.js';
import { contractOf } from './script.js';

export const statuses = shallowRef({});
onScripts((id, status) => {
  const { [id]: _gone, ...rest } = statuses.value;
  statuses.value = status ? { ...rest, [id]: status } : rest;
});
doc.subscribe((data) => syncScripts(data.scripts));

export const scriptId = computed(() => activeId('scripts'));

// text typed and not yet loaded, by script id: set as the source (a property edit, which loads it) after a pause in
// typing or at once by Run; Run with nothing typed loads the source again
const PAUSE = 600, drafts = new Map();
export const hasDraft = (id) => drafts.has(id);
export function applyDraft(id) {
  const draft = drafts.get(id); drafts.delete(id); clearTimeout(draft?.timer);
  return (draft ? run('data.set', { path: `scripts["${id}"].sources.js`, value: draft.text }) : run('script.run', { script: id })).catch(() => {});
}
export function setDraft(id, text) {
  clearTimeout(drafts.get(id)?.timer);
  drafts.set(id, { text, timer: setTimeout(() => applyDraft(id), PAUSE) });
}
export const script = computed(() => state.value.scripts?.[scriptId.value] ?? null);
export const status = computed(() => statuses.value[scriptId.value] ?? null);

// what a script registers as: Layer (pose), Stage Method (balance), Check, Rule Situation
export const registeredAs = (block) => { const c = contracts[contractOf(block)]; return `${c.label}${block.stage && c.stages ? ` (${block.stage})` : ''}`; };
const where = ({ line, when }) => `${when === 'run' ? 'While running, line' : 'Line'} ${line ?? '?'}`;
export const statusText = (block, s) => (!s ? 'Not loaded'
  : s.error ? `${where(s.error)}: ${s.error.message} (${s.running ? 'the last good version runs' : 'nothing runs until it loads'})`
  : `${registeredAs(block)} ${block.id}: loaded, this version runs`);
