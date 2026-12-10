// The Gym editor's state: the gym shown (the active one), the two runtimes compared, what plays the scenarios watched,
// the scenarios selected (any gyms', as gym/scenario keys), and the contact sheet's poses as the last run wrote them.
// (Read by the Gym's commands as the project loads: nothing here reads the project before it is asked.)
import { computed, reactive, shallowRef, watch } from 'vue';
import { state, run } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { startJob } from '@/ui/screen/jobs.js';
import { compare, kindsOf, tagsOf } from './gym.js';
import { playing, defaultCharacter } from '@/playground/character.js';

// playOn: what plays the scenarios watched: what the 3D Viewport plays ('viewport'), a runtime, or both runtimes ('both');
// touch: selecting by touch, after a long press, where a tap adds or removes a scenario
export const view = reactive({ runtimes: [], playOn: 'viewport', running: false, touch: false });
// the runtimes the Gym runs and shows: the Character playing (else the project's first, else the rig) until another is
// chosen, and a second to compare with when one is
export function pair() {
  if (!view.runtimes.length) { const c = playing.character ?? defaultCharacter(); if (c) view.runtimes.push(`character:${c}`); }
  return view.runtimes;
}
export const compareWith = computed({ get: () => view.runtimes[1] ?? 'none', set: (r) => { if (r === 'none') view.runtimes.splice(1); else view.runtimes[1] = r; } });
export const gyms = computed(() => Object.values(state.value.gyms ?? {}));
export const gym = computed(() => state.value.gyms?.[ui.active.gyms] ?? gyms.value[0] ?? null);
export const runtimeChoices = computed(() => [...['pipelines', 'characters'].flatMap((c) => Object.keys(state.value[c] ?? {}).map((id) => `${c.slice(0, -1)}:${id}`))]);
export const comparison = computed(() => gym.value && compare(gym.value, view.runtimes));

export const selected = shallowRef(new Set());
export const keyOf = (gymId, scenario) => `${gymId}/${scenario}`;
export const splitKey = (key) => { const i = key.indexOf('/'); return { gym: key.slice(0, i), scenario: key.slice(i + 1) }; };
// the scenarios selected in the list's order: the gyms' order, then each gym's own
export const inListOrder = () => gyms.value.flatMap((g) => g.scenarios.filter((s) => selected.value.has(keyOf(g.id, s.id))).map((s) => ({ gym: g.id, scenario: s.id })));
// the gym shown's scenarios selected, by id
export const picked = computed(() => (gym.value ? gym.value.scenarios.filter((s) => selected.value.has(keyOf(gym.value.id, s.id))).map((s) => s.id) : []));
watch(() => selected.value.size, (n) => { if (!n) view.touch = false; });

// the kinds and tags of the gym shown, for the Select menus
export const kinds = () => [...new Set(gym.value?.scenarios.flatMap(kindsOf) ?? [])].sort();
export const tags = () => [...new Set(gym.value?.scenarios.flatMap(tagsOf) ?? [])].sort();

// the poses of the contact sheet, fetched again whenever a run's results change, while the Gym editor shows
export function usePoses() {
  const poses = shallowRef({});
  watch(() => gym.value && [gym.value.id, ...view.runtimes.map((r) => gym.value.results[r]?.at)].join(), async (key) => {
    if (!key) return;
    if (!view.runtimes.some((r) => gym.value.results[r]?.at)) { poses.value = {}; return; }
    const r = await fetch(`/api/gym/out/${gym.value.id}/poses.json`).catch(() => null);
    poses.value = r?.ok ? await r.json() : {};
  }, { immediate: true });
  return poses;
}

export async function runGym() {
  const done = startJob(`Gym: ${gym.value.name}`); view.running = true;
  try { await run('gym.run', { gym: gym.value.id, runtimes: pair() }); } finally { view.running = false; done(); }
}
