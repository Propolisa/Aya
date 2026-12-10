// Reviews in the Outliner and the Properties editor: a review's rating and note as fields, and the comment threads on
// its clip.
import { h, watch } from 'vue';
import { MessageSquare } from '@lucide/vue';
import { definePanel, defineTypeUI } from '@/ui/registry.js';
import { run } from '@/aya.js';
import { showEditor } from '@/ui/screen/screen.js';
import Prop from '@/ui/props/Prop.vue';
import { activeId, activePath } from '@/ui/props/active.js';
import ReviewThread from '@/components/ReviewThread.vue';
import { threads } from './review.js';
import { scrubTo, shownTreeNow, timeline } from '@/timeline/live.js';

const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const open = (r) => r.threads.filter((t) => !t.resolved).length;
const openReview = (key) => (key.startsWith('recordings/') ? [showEditor('timeline'), run('recording.open', { recording: key.slice('recordings/'.length) })]
  : [showEditor('motion_browser'), run('motions.open', { clip: key })])[1].catch(() => {});
// ?review=<thread> opens the thread's clip, and ?recording=<id> a Recording: on the Play screen, its branches compared (as
// kept, and each fix replayed from the same start: scripts/replay.mjs --branch), the newest shown, so a move takes it
// over from there
const params = new URLSearchParams(globalThis.location?.search), askedThread = params.get('review'), askedRecording = params.get('recording');
const askedKey = () => (askedRecording ? `recordings/${askedRecording}` : threads.value.find((t) => t.id === askedThread)?.clips[0]);
if (askedThread || askedRecording) {
  let done = false;
  watch(() => timeline.ready && askedKey(), async (key) => {
    if (!key || done) return;
    done = true;
    if (!key.startsWith('recordings/')) return openReview(key);
    await run('screen.workspace_set', { workspace: 'play' }).catch(() => {});
    await openReview(key);
    await run('timeline.compare', {}).catch(() => {});
    const newest = shownTreeNow()?.branches().at(-1)?.id;
    if (newest != null) scrubTo(timeline.time, newest);
  }, { immediate: true });
}
defineTypeUI('reviews', { icon: MessageSquare, open: openReview, detail: (r) => [r.rating && signed(r.rating), open(r) && `${open(r)} open`].filter(Boolean).join(', ') });

const panel = (id, label, render) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'reviews', poll: () => !!activePath('reviews'), component: { render } });
const BUTTON = 'ui-button';
panel('REVIEW_PT_review', 'Review', () => [h(Prop, { path: `${activePath('reviews')}.rating` }), h(Prop, { path: `${activePath('reviews')}.note` }),
  h('button', { type: 'button', class: BUTTON, onClick: () => run('motions.open', { clip: activeId('reviews') }).catch(() => {}) }, 'Open Clip')]);
panel('REVIEW_PT_threads', 'Comment Threads', () => {
  const on = threads.value.filter((t) => t.clips.includes(activeId('reviews')));
  return on.length ? on.map((t) => h(ReviewThread, { thread: t, key: t.id })) : h('p', { class: 'm-0 text-label' }, 'No threads on this clip.');
});
