// Training from the app: the training pipeline run where Aya runs (trainer.js: the dev server, or this browser over the
// Aya folder) as a background job, shown in the status bar with its progress and a cancel button.
import { z } from 'zod';
import { defineCommand, CommandError } from '../core/commands.js';
import { startJob } from '../ui/screen/jobs.js';
import { trainer } from './trainer.js';

const ExportName = z.string().regex(/^[\w-]+$/).refine((n) => !['low', 'medium', 'high'].includes(n), 'low, medium and high are the trained exports the runtime reads')
  .default('fast').meta({ description: 'The export written: data/exports/<name>-<low|medium|high>.bin and its model, model-<name>.bin' });
const STAGE_LABEL = { compile: 'reading clips', rotations: 'the corpus mean', analyse: 'analysing clips', fit: 'fitting', export: 'writing exports', model: 'building the model' };

const progress = (e, stage) => (e.kind === 'clip' && e.of ? `${STAGE_LABEL[e.stage]} ${e.index}/${e.of}` : STAGE_LABEL[stage] ?? stage);

defineCommand({
  name: 'training.run', label: 'Train Motion', effect: 'edit',
  describe: 'Train the motion exports from the clip sets, on the dev server or in this browser over the Aya folder\'s data/mocap, then build their model; only what changed is computed again',
  doc: 'Runs src/training/pipeline in the background: clips compiled once, analysed on every core, the corpus fit, the exports and the model written (data/exports). Progress shows in the status bar; training.cancel stops it.',
  input: z.object({ export: ExportName, sets: z.array(z.string()).optional().meta({ description: 'Clip sets to train on (all by default)' }), model: z.boolean().default(true) }),
  run: async (_, input) => {
    await trainer().start(input).catch((e) => { throw new CommandError(`training did not start: ${e.message}`); });
    const job = startJob(`Training ${input.export}`, { cancel: () => trainer().cancel() });
    let stage = 'compile';
    try {
      const done = await trainer().follow((e) => { if (e.kind === 'stage') stage = e.stage; if (e.kind === 'stage' || e.kind === 'clip') job.label(`Training ${input.export}: ${progress(e, stage)}`); });
      if (!done.ok) throw new CommandError(done.cancelled ? 'training cancelled' : `training failed: ${done.error}`);
      return { export: input.export, seconds: Math.round(done.ms / 1000), unchanged: !!done.unchanged, model: done.model };
    } finally { job(); }
  },
});
defineCommand({
  name: 'training.cancel', label: 'Cancel Training', effect: 'edit',
  describe: 'Stop the training run; results it finished are kept for the next run',
  input: z.object({}),
  run: () => trainer().cancel(),
});
defineCommand({
  name: 'training.drift', label: 'Training Drift', effect: 'read',
  describe: 'What changed in the training stages since an export was trained: each stage\'s versions since, their reasons and level (required, recommended, silent), and an estimated rebuild time',
  input: z.object({ export: ExportName }),
  run: (_, input) => trainer().drift(input.export),
});
