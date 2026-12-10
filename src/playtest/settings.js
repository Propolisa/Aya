// The playtest preferences: how a controller writes text (spoken or typed), the speech model and the seconds a report
// opens on, kept on this device.
import { reactive, watch } from 'vue';
import { z } from 'zod';
import { prefJson, setPref } from '@/store/device.js';
import { MODELS } from '@/speech/stt.js';

export const PadText = z.enum(['speech', 'typing']).default('speech').meta({ title: 'Controller Text', description: 'How a text field is written from a controller',
  descriptions: { speech: 'Hold RB in a text field to talk: the words come in as you speak', typing: 'Type on the keyboard, as without a controller' } });
export const Model = z.enum(Object.keys(MODELS)).default('parakeet').meta({ title: 'Speech Model', description: 'The speech to text model, loaded on first use and kept by the browser',
  descriptions: Object.fromEntries(Object.entries(MODELS).map(([k, m]) => [k, m.describe])) });
export const Seconds = z.number().min(2).max(60).default(10).meta({ title: 'Seconds Before', description: 'How much play before the moment a report opens on, s', step: 1, precision: 0 });
const Settings = z.object({ padText: PadText, model: Model, seconds: Seconds });
const STORE = 'aya:playtest';
// (each field as kept, or its default when it no longer reads: a model since retired gives way to the default)
const kept = prefJson(STORE);
export const playtest = reactive(Object.fromEntries(Object.entries(Settings.shape).map(([k, s]) => [k, s.safeParse(kept[k]).data ?? s.parse(undefined)])));
watch(playtest, () => setPref(STORE, playtest), { deep: true });
