// Work running in the background, shown in the status bar as Blender shows its jobs.
import { shallowReactive, reactive } from 'vue';

export const jobs = shallowReactive(new Set());
let ids = 0;
/** @returns {(() => void) & { label: (text: string) => void, progress: (part: number) => void }} call it when the job is done;
 * .label(text) retitles it; .progress(part) shows how far it is, 0 to 1, as a bar.
 * cancel: what the status bar's cancel button does, when the job can be cancelled */
export const startJob = (label, { cancel } = {}) => {
  const job = reactive({ id: ++ids, label, cancel, progress: null }); jobs.add(job);
  return Object.assign(() => jobs.delete(job), { label: (text) => { job.label = text; }, progress: (part) => { job.progress = part; } });
};
