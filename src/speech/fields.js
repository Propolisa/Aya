// Dictation into whatever free-text field has the focus (a textarea, or an input marked data-dictate; data-no-dictation
// leaves one out): held RB on the pad, or the talk button, speaks into it, the words joining those there before. It is
// made easy for a player on the pad alone: the model warms as such a field takes the focus, and a prompt shows by it
// (DictationPrompt.vue); a keyboard player sees none of it.
import { effectScope, reactive, watch } from 'vue';
import { useDictation } from './useDictation.js';
import { padListeners, used } from '@/input/devices.js';
import { playtest } from '@/playtest/settings.js';

export const TALK = 'rightShoulder';
const FREE_TEXT = 'textarea:not([data-no-dictation]), input[data-dictate]';
export const freeText = (el) => (el?.matches?.(FREE_TEXT) ? el : null);

// field: the free-text field focused; live: the dictation's state, progress and text (null before its first use)
export const dictation = reactive({ field: null, live: null });

let scope = null, d = null, into = null, typed = '';
function dictator() {
  if (d?.size === playtest.model) return d;
  scope?.stop(); scope = effectScope();
  d = scope.run(() => {
    const made = useDictation({ size: playtest.model });
    watch(() => made.live.text, (said) => {
      if (!into || !said) return;
      into.value = [typed, said].filter(Boolean).join(' ');
      into.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return { ...made, size: playtest.model };
  });
  dictation.live = d.live;
  return d;
}
// speak into the field focused (on), or stop
export function talk(on) {
  const field = freeText(document.activeElement);
  if (on && field) { into = field; typed = field.value.trim(); return dictator().start(); }
  if (!on && d) return d.stop();
}

const pads = () => used.kind === 'gamepad' && playtest.padText === 'speech';
if (globalThis.document) {
  document.addEventListener('focusin', (e) => { dictation.field = freeText(e.target); if (dictation.field && pads()) dictator().warm().catch(() => {}); });
  document.addEventListener('focusout', () => setTimeout(() => { dictation.field = freeText(document.activeElement); }));
  padListeners.add((button, down) => { if (button === TALK && dictation.field && pads()) talk(down); });
}
