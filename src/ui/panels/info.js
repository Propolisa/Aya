// The Info editor's view of the command log (reports, kept by run() in aya.js): which entries show and are selected.
import { computed, reactive, shallowRef } from 'vue';
import { reports } from '@/aya.js';

export const filters = reactive({ edit: true, view: false, read: false });
const GROUP = { edit: 'edit', destructive: 'edit', view: 'view', read: 'read' };
export const shown = computed(() => reports.value.filter((r) => !r.ok || filters[GROUP[r.effect] ?? 'edit']));
export const selected = shallowRef(new Set());
export const selectedReports = () => shown.value.filter((r) => selected.value.has(r.id));
