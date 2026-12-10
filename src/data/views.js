// Views of the clip table that come ready: each a view (table.js) as plain data, kept beside the project's own (DataView).
import { z } from 'zod';
import { defineType } from '@/core/doc.js';
import { emptyFilters } from './table.js';

const view = (id, name, filters, sort) => ({ id, name, filters: { ...emptyFilters(), ...filters }, sort });
export const PRESET_VIEWS = [
  view('head-flips', 'Head flips over 40°/frame', { thresholds: [{ check: 'flip', joint: 'Head', min: 40 }] }, { by: 'flip', desc: true }),
  view('far-poses', 'Poses far from the corpus', { thresholds: [{ check: 'covariance', min: 7 }] }, { by: 'covariance', desc: true }),
  view('knees-past-range', 'Knees past their range', { thresholds: [{ check: 'rom', joint: 'LeftKnee', min: 1 }] }, { by: 'rom', desc: true }),
  view('flagged-unrated', 'Flagged, not yet rated', { grades: ['flagged'], review: 'unrated' }, { by: 'covariance', desc: true }),
  view('rated-bad', 'Rated bad', { review: 'bad' }, { by: 'rating', desc: false }),
];

const Threshold = z.object({ check: z.string(), joint: z.string().optional(), min: z.number() });
export const DataView = defineType({
  name: 'DataView', collection: 'dataviews',
  describe: 'A saved view of the Data workspace\'s clip table: its filters and sorting',
  schema: z.object({
    filters: z.object({ q: z.string().default(''), sets: z.array(z.string()).default([]), types: z.array(z.string()).default([]), grades: z.array(z.string()).default([]),
      thresholds: z.array(Threshold).default([]), review: z.enum(['any', 'bad', 'rated', 'unrated', 'decided']).default('any') }).prefault({}),
    sort: z.object({ by: z.string().default('covariance'), desc: z.boolean().default(true) }).prefault({}),
  }),
});
