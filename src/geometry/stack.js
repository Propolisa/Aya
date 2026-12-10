// A Character's geometry stack, as stored: each entry a geometry kind (kinds.js) with its settings, applied over its loaded
// model in order (geometry.js)
import { z } from 'zod';

export const GeometryEdit = z.object({
  kind: z.string().meta({ description: 'The geometry kind' }),
  name: z.string().default('').meta({ description: 'Its name in the stack' }),
  enabled: z.boolean().default(true).meta({ description: 'Whether it applies' }),
  settings: z.record(z.string(), z.unknown()).default({}).meta({ description: "Its kind's own settings" }),
});
