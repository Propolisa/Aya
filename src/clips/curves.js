// The Graph Editor's Clip mode: the channels of the Clip editor's Clip's data of one kind, in any format (formats.js).
// A keys body shows its F-curves with their keys; components and samples show their curves as captured, reshaped by a
// few Bezier keys fitted to their broad shape, so their detail rides along and what was captured stays as it was.
import { computed, reactive, watch } from 'vue';
import { state } from '@/aya.js';
import { clipAt } from './library.js';
import { clipEditor } from './editor.js';
import { formatOf, withEdits } from './formats.js';

// kind: the channel kind shown; selected: { id, t } of the key chosen; moving: the shown kind's edits as a drag would
// leave them, in its format's own form; all: every channel given a lane, not only the leading ones
export const curves = reactive({ kind: 'body', selected: null, moving: null, all: false });

// (a drag's edits played on the Character and drawn in the 3D Viewport as they would be)
watch(() => curves.moving, (m) => { clipEditor.draft = m && kindShown.value ? { kind: kindShown.value, edits: m } : null; });

// the Clip editor's Clip's kinds with data, the one shown (the kind chosen, else its first), and its data
const shownClip = computed(() => (clipEditor.path ? clipAt(state.value, clipEditor.path) : null));
export const kindsShown = computed(() => Object.entries(shownClip.value?.data ?? {}).filter(([, d]) => formatOf(d)).map(([k]) => k));
export const kindShown = computed(() => (kindsShown.value.includes(curves.kind) ? curves.kind : kindsShown.value[0] ?? null));
// the stored data of a kind of the Clip editor's Clip, without a drag's draft
export const storedData = (kind) => { const d = shownClip.value?.data?.[kind]; return d && formatOf(d) ? d : null; };
// the shown kind's data as stored, and as a drag would leave it
export const shownData = computed(() => (kindShown.value ? storedData(kindShown.value) : null));
export const draftedData = computed(() => shownData.value && (curves.moving ? withEdits(shownData.value, curves.moving) : shownData.value));

// a channel's keys as shown, each { t, v, l, r, edited }
export const shownKeys = (data, id, kind = 'body') => formatOf(data).keysOf(data, id, kind);

// a curve's value and slope (per s) at time t, by its frames
export function sampleAt(curve, fps, t) {
  const x = Math.max(0, Math.min(curve.length - 1, t * fps)), f = Math.min(curve.length - 2, Math.floor(x)), u = x - f;
  return { v: curve[f] * (1 - u) + curve[f + 1] * u, slope: (curve[f + 1] - curve[f]) * fps };
}
