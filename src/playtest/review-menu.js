// The review menu: a playtester's quick verdict on a review thread from whatever they hold. C C C on the keyboard, Review
// in the pad's Start menu or a three-finger tap opens it on the newest open thread of the Recording open (else the newest
// open thread); then Comment (C, Y) writes a reply, the thread kept open unless its status is switched to Fixed (Tab,
// the D-pad), Fixed (S, A) resolves it as it is, and Close (X, B, Esc) leaves it. Play waits while it is open.
import { computed, reactive } from 'vue';
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { ctx, run } from '@/aya.js';
import { keepRange } from '@/timeline/timeline.commands.js';
import { threads } from '@/motions/review.js';
import { holdFor, releaseFrom, timeline } from '@/timeline/live.js';
import { addToMenu } from '@/input/app-menu.js';
import { layered } from '@/input/prompts.js';
import { isTextField } from '@/ui/input/events.js';
import { talk } from '@/speech/fields.js';
import { toast } from '@/ui/toast.js';
import { globalWritten } from '@/store/global.js';

// (SEQUENCE: s three presses or taps fall within to open it)
const SEQUENCE = 0.9;
export const menu = reactive({ open: false, mode: 'actions', text: '', fixed: false });
// the thread it acts on
export const target = computed(() => {
  const open = threads.value.filter((t) => !t.resolved), on = timeline.recording ? open.filter((t) => t.clips.includes(`recordings/${timeline.recording}`)) : [];
  return (on.length ? on : open).at(-1) ?? null;
});

export function openMenu() { Object.assign(menu, { open: true, mode: 'actions', text: '', fixed: false }); holdFor(menu); }
export function closeMenu() { talk(false); menu.open = false; releaseFrom(menu); }
const attempt = (name, input) => run(name, input).catch((e) => toast?.(e.message));
// A window opened on a review (?review=, as a trial opens one) closes once its verdict settles the thread, when it is
// written, so the reviewer is back where they were; a browser that keeps it open says it can go.
const REVIEW_WINDOW = new URLSearchParams(globalThis.location?.search).has('review');
async function settled() {
  closeMenu();
  if (!REVIEW_WINDOW) return;
  await globalWritten();
  window.close();
  setTimeout(() => toast('Review settled', 'This tab can close'), 300);
}
export async function markFixed() {
  const t = target.value; if (!t) return closeMenu();
  await attempt('review.resolve', { id: t.id, resolved: true });
  await settled();
}
export async function send() {
  const t = target.value, text = menu.text.trim();
  if (!t || !text) return;
  await attempt('review.reply', { id: t.id, text, recording: keepRange(ctx, text) });
  if (!menu.fixed) return closeMenu();
  await attempt('review.resolve', { id: t.id, resolved: true });
  await settled();
}

// the actions of each mode, as the menu shows them (hidden: a second control for the same thing)
export const actions = computed(() => (menu.mode === 'actions' ? [
  { id: 'comment', label: 'Comment', hint: 'Reply on the thread', key: 'C', pad: 'buttonNorth', run: () => { menu.mode = 'comment'; } },
  { id: 'fixed', label: 'Fixed', hint: 'Resolve it, no comment', key: 'S', pad: 'buttonSouth', lead: true, run: markFixed },
  { id: 'close', label: 'Close', hint: 'Leave it as it is', key: 'X', pad: 'buttonEast', back: true, run: closeMenu },
  { id: 'close-esc', key: 'ESC', typing: true, hidden: true, back: true, run: closeMenu },
] : [
  { id: 'send', label: 'Send', key: 'RET', pad: 'buttonSouth', typing: true, lead: true, run: send },
  { id: 'status', label: menu.fixed ? 'Status: Fixed' : 'Status: Keep Open', key: 'TAB', pad: 'dpadRight', typing: true, nav: false, run: () => { menu.fixed = !menu.fixed; } },
  { id: 'status-left', pad: 'dpadLeft', hidden: true, run: () => { menu.fixed = !menu.fixed; } },
  { id: 'back', label: 'Back', key: 'ESC', pad: 'buttonEast', typing: true, back: true, run: () => { talk(false); menu.mode = 'actions'; } },
]));

defineCommand({ name: 'review.menu', label: 'Review Menu', effect: 'view', describe: 'Open the review menu on the newest open thread: comment, mark it fixed, or close',
  doc: 'Opened in play by C C C, Review in the Start menu on a pad, or a three-finger tap.', input: z.object({}), run: openMenu });

// ---- the openers: three presses of C or a three-finger tap, and Review in the Start menu
// (TAP_TIME ms a tap lasts at most, TAP_MOVE px a finger may move in it)
const TAP_TIME = 350, TAP_MOVE = 24;
const sequence = () => { let times = []; return () => { const now = performance.now() / 1000; times = [...times.filter((t) => now - t < SEQUENCE), now]; if (times.length < 3) return false; times = []; return true; }; };
if (globalThis.document) {
  const keyed = sequence(), touches = new Map();
  addEventListener('keydown', (e) => {
    if (menu.open || e.code !== 'KeyC' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || isTextField(e.target)) return;
    if (keyed() && !layered()) { e.preventDefault(); e.stopImmediatePropagation(); e.opened = true; openMenu(); }
  }, { capture: true });
  // (a tap: three fingers down together and all lifted soon after, none moved far, so a drag or a pinch never opens it)
  let tap = null;
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 1) tap = { at: e.timeStamp, fingers: 0 };
    if (tap) tap.fingers = Math.max(tap.fingers, touches.size);
  }, { capture: true });
  addEventListener('pointermove', (e) => {
    const from = touches.get(e.pointerId);
    if (tap && from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > TAP_MOVE) tap = null;
  }, { capture: true });
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, (e) => {
    if (!touches.delete(e.pointerId) || touches.size) return;
    if (e.type === 'pointerup' && tap?.fingers === 3 && e.timeStamp - tap.at < TAP_TIME && !layered()) openMenu();
    tap = null;
  }, { capture: true });
}
addToMenu({ id: 'review', label: 'Review', hint: () => target.value?.text.slice(0, 48) ?? '', pad: 'buttonNorth', when: () => !!target.value, run: openMenu });
