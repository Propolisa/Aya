// The models the examples ship with (projects/<example>/models/<pipeline>.bin), so a static Aya plays them without a
// build: each example's pipelines' models as built on this machine (data/exports). Run after a model build to refresh.
// node scripts/example-models.mjs
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EXAMPLES } from '../server/blocks.js';
import { modelPath } from '../server/model.js';

for (const example of readdirSync(EXAMPLES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
  const pipelines = join(EXAMPLES, example, 'pipelines');
  for (const id of existsSync(pipelines) ? readdirSync(pipelines).map((f) => f.replace(/\.json$/, '')) : []) {
    if (!existsSync(modelPath(id))) continue;
    mkdirSync(join(EXAMPLES, example, 'models'), { recursive: true });
    copyFileSync(modelPath(id), join(EXAMPLES, example, 'models', `${id}.bin`));
    console.log(`${example}: ${id}`);
  }
}
