// Work running in the background, shown in the status bar as Blender shows its jobs.
import { shallowReactive, reactive } from 'vue';

export const jobs = shallowReactive(new Set());
let ids = 0;
/** @returns {(() => void) & { label: (text: string) => void }} call it when the job is done; .label(text) retitles it.
 * cancel: what the status bar's cancel button does, when the job can be cancelled */
export const startJob = (label, { cancel } = {}) => {
  const job = reactive({ id: ++ids, label, cancel }); jobs.add(job);
  return Object.assign(() => jobs.delete(job), { label: (text) => { job.label = text; } });
};
