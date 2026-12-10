// Recordings in the Outliner and the Properties editor: the note, what was kept (length, frames, checks), Open, Play
// Inputs Again and Submit for Review, and the review threads on it.
import { h } from 'vue';
import { Clapperboard } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { run } from '@/aya.js';
import { showEditor } from '@/ui/screen/screen.js';
import { invoke } from '@/ui/input/invoke.js';
import Prop from '@/ui/props/Prop.vue';
import { activeId, activePath } from '@/ui/props/active.js';
import ReviewThread from '@/components/ReviewThread.vue';
import { threads } from '@/motions/review.js';
import { state } from '@/aya.js';
import { clock } from './ruler.js';

defineTypeUI('recordings', { icon: Clapperboard, open: (id) => { showEditor('timeline'); run('recording.open', { recording: id }).catch(() => {}); }, detail: (r) => `${clock(r.duration)}${Object.keys(r.series).length ? `, ${Object.keys(r.series).length} checks` : ''}` });

const panel = (id, label, render) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'recordings', poll: () => !!activePath('recordings'), component: { render } });
const BUTTON = 'ui-button flex-1';
const button = (label, onClick) => h('button', { type: 'button', class: BUTTON, onClick }, label);
const recording = () => state.value.recordings?.[activeId('recordings')];
const fact = (label, value) => h('div', { class: 'flex gap-2' }, [h('span', { class: 'w-2/5 text-right text-label' }, label), h('span', { class: 'tabular-nums' }, value)]);

panel('RECORDING_PT_recording', 'Recording', () => {
  const r = recording(), id = activeId('recordings');
  return [h(Prop, { path: `${activePath('recordings')}.note` }),
    fact('Length', clock(r.duration)), fact('Frames', String(r.frames.count)), fact('Played by', r.runtime), fact('Kept', r.at && new Date(r.at).toLocaleString()),
    h('div', { class: 'flex gap-1' }, [button('Open', () => run('recording.open', { recording: id }).catch(() => {})),
      button('Play Inputs Again', () => run('recording.simulate', { recording: id }).catch(() => {})),
      button('Review', () => invoke('timeline.submit_review', { recording: id }))])];
});
panel('RECORDING_PT_series', 'Checks', () => {
  const series = Object.entries(recording().series);
  return series.length ? series.map(([id, s]) => fact(s.label, `${s.unit}${s.limit !== null ? `, limit ${s.limit}` : ''}`)) : h('p', { class: 'm-0 text-label' }, 'No checks were on when it was kept.');
});
panel('RECORDING_PT_threads', 'Review Threads', () => {
  const key = `recordings/${activeId('recordings')}`, on = threads.value.filter((t) => t.clips.includes(key));
  return on.length ? on.map((t) => h(ReviewThread, { thread: t, key: t.id })) : h('p', { class: 'm-0 text-label' }, 'No threads on this recording.');
});
