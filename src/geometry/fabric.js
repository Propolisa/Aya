// Fabrics: what a Cloth or Braid entry is made of, its physical values (cloth/fabrics.js). The common ones are built in,
// so an entry names cotton or leather without authoring; one edited is kept as the project's link to it.
import { defineType } from '../core/doc.js';
import { defineBuiltIn } from '../core/library.js';
import { FABRICS, FABRIC_NAMES, FabricValues, migrateFabric } from './cloth/fabrics.js';

export const Fabric = defineType({
  name: 'Fabric', collection: 'fabrics',
  describe: 'What cloth or hair is made of, in SI units: how it stretches, bends, weighs, grips, settles and how thick it is',
  doc: 'Cotton, Wool, Leather, Silk, Denim, Strap and Hair are built in. A geometry entry of a Body names its Fabric by id.',
  schema: FabricValues, migrate: migrateFabric,
});

defineBuiltIn('fabrics', Object.fromEntries(Object.entries(FABRICS).map(([id, values]) => [id, { name: FABRIC_NAMES[id], ...values }])));
