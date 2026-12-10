// Dictation for a Vue component: its state, load progress and live text as refs, the microphone and model let go of
// when the component goes.
import { onScopeDispose, reactive } from 'vue';
import { createDictation } from './stt.js';

export function useDictation({ onFinal = () => {}, ...options } = {}) {
  const live = reactive({ state: 'idle', progress: 0, error: '', text: '' });
  const dictation = createDictation({ ...options,
    onState: (state, { progress, error }) => Object.assign(live, { state, progress, error }),
    onPartial: (text) => { live.text = text; },
    onFinal: (text) => { live.text = text; onFinal(text); } });
  onScopeDispose(() => dictation.dispose());
  return { live, start: () => { live.text = ''; return dictation.start(); }, stop: () => dictation.stop(), warm: () => dictation.warm(), dictation };
}
