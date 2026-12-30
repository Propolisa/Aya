// A fabric: the physical values of what a Cloth entry is made of, in SI units, as plain data (a Fabric datablock holds the
// same values, and reads its built-ins from FABRICS here). The entry keeps only what is about its mesh. Measured presets
// carry the measurements they come from (fabric-sources.js) and where those were published. A new Fabric is Cotton's.
import { z } from 'zod';
import { kes } from './fabric-sources.js';

const positive = (min, max, def, meta) => z.number().min(min).max(max).default(def).meta({ scale: 'log', ...meta });
export const FabricSource = z.object({
  format: z.string().meta({ title: 'Format', description: 'What the values were measured or authored in: kes, blender, or aya for values set by hand' }),
  reference: z.string().default('').meta({ title: 'Reference', description: 'Where they were published' }),
  values: z.record(z.string(), z.unknown()).default({}).meta({ title: 'Values', description: 'The values as measured, every direction kept, so nothing is lost to the isotropic model' }),
});
export const FabricValues = z.object({
  stretchModulus: positive(1, 1e7, 72857, { title: 'Stretch', description: 'How hard it is to stretch: force per width for a full strain (Young\'s modulus times thickness)', unit: 'N/m', precision: 3 }),
  bendRigidity: positive(1e-9, 1e-1, 6.015e-4, { title: 'Bending', description: 'How hard it is to fold: bending moment per width for a unit curvature', unit: 'N·m', precision: 3 }),
  density: z.number().min(0.005).max(5).default(0.25).meta({ title: 'Density', description: 'Its mass per area', step: 0.01, precision: 3, unit: 'kg/m²' }),
  friction: z.number().min(0).max(2).default(0.4).meta({ title: 'Friction', description: 'Its friction coefficient against what it lies on', step: 0.01, precision: 3 }),
  fabricThickness: positive(1e-5, 0.02, 0.0005, { title: 'Fabric Thickness', description: 'How thick the fabric is, as measured', unit: 'm' }),
  damping: z.number().min(0).max(100).default(2).meta({ title: 'Damping', description: 'How quickly its motion on the body dies away, as its yarns rub: the share of its velocity against the body lost a second', step: 0.1, precision: 2, unit: '1/s' }),
  drag: z.number().min(0).max(100).default(1.5).meta({ title: 'Air Drag', description: 'How quickly the air stops it moving across its face, and how much wind pushes it', step: 0.1, precision: 2, unit: '1/s' }),
  gravity: z.number().min(0).max(2).default(1).meta({ title: 'Gravity', description: "How much of the world's gravity pulls it (its weight against the air)", step: 0.05, precision: 2 }),
  absorbs: z.number().min(0).max(10).default(2).meta({ title: 'Water Held', description: 'How much water it holds once soaked, as a share of its own weight: what is under water soaks, and comes out that much heavier until it dries', step: 0.1, precision: 2 }),
  dries: z.number().min(1).max(3600).default(240).meta({ title: 'Drying Time', description: 'How long the water it holds takes to dry to a third, once it has dripped', step: 10, precision: 0, unit: 's' }),
  thickness: z.number().min(0).max(0.1).default(0.01).meta({ title: 'Collision Distance', description: 'How far it keeps off what it collides with', step: 0.001, precision: 3, unit: 'm' }),
  stitch: z.number().min(0).max(0.05).default(0).meta({ title: 'Stitch', description: 'How wide a stitch of a knit is, m, drawn with the fine creases it takes where it is squeezed: 0 for what is woven', step: 0.0005, precision: 4, unit: 'm' }),
  source: FabricSource.optional(),
});

// ---- the earlier 0 to 1 shares, as the solver read them: Stretch as an edge spring of 10^(1+4s) N/m, Bend as a bend
// pair's of 10^(6b-1) N/m, Damping and Drag as tenths of 1/s
const EDGE = Math.sqrt(3) / 2;
// the edge length a bend pair's spring stands for a hinge at, m (a strand's bend pairs still do)
export const BEND_LENGTH = 0.02, BEND_PAIR = 66.5;
const nominal = (b) => (10 ** (6 * b - 1) * BEND_LENGTH ** 2) / BEND_PAIR;
// the share of that Bending whose hinges droop as a share's bend pairs did on the sweater's 1.45 cm mesh: each built-in's
// Bend measured by cantilevers of 6 and 12 cm (their geometric mean), log-linear between them
const PAIRS = [[0.1, 3.25], [0.5, 0.348], [0.55, 0.204], [0.6, 0.121], [0.75, 0.0241], [0.8, 0.0121]];
export function pairsShare(b) {
  let k = 1;
  while (k < PAIRS.length - 1 && b > PAIRS[k][0]) k++;
  const [b0, f0] = PAIRS[k - 1], [b1, f1] = PAIRS[k], t = Math.min(1, Math.max(0, (b - b0) / (b1 - b0)));
  return f0 * (f1 / f0) ** t;
}
export const shares = {
  stretch: (s) => 10 ** (1 + 4 * s) / EDGE,
  bend: (b) => nominal(b) * pairsShare(b),
};
const OLD = { stretch: 0.9, bend: 0.4, damping: 0.2, drag: 0.15 };
const isOld = (v) => v && ('stretch' in v || 'bend' in v);
// a Fabric's values as now, from any earlier form: shares become SI values, everything else is kept. Old values over
// new ones (a game's live edit of a share) replace only what they name.
export function physical(v) {
  if (!isOld(v)) return v;
  const { stretch, bend, ...rest } = v, mixed = 'stretchModulus' in v, was = (key) => (key in v ? v[key] : OLD[key]);
  const out = { ...rest, density: rest.density ?? 0.25 };
  if (stretch !== undefined || !mixed) out.stretchModulus = shares.stretch(stretch ?? OLD.stretch);
  if (bend !== undefined || !mixed) out.bendRigidity = shares.bend(bend ?? OLD.bend);
  if (!mixed) { out.damping = 10 * was('damping'); out.drag = 10 * was('drag'); }
  return out;
}
// (a linked Fabric's overrides of earlier fields, by path)
const OVERRIDES = { stretch: ['stretchModulus', shares.stretch], bend: ['bendRigidity', shares.bend], damping: ['damping', (v) => 10 * v], drag: ['drag', (v) => 10 * v] };
const overrideOf = (o) => (!isOld(o) ? o : Object.fromEntries(Object.entries(o).map(([k, v]) => (OVERRIDES[k] ? [OVERRIDES[k][0], OVERRIDES[k][1](v)] : [k, v]))));
export const migrateFabric = (stored) => (isOld(stored) || isOld(stored.override) ? { values: { ...physical(stored), ...(stored.override && { override: overrideOf(stored.override) }) } } : { values: stored });
// a Fabric's values ready for the solver, from whatever form a package or a live edit gives, worked out once each
const parsed = new WeakMap();
export const fabricOf = (v = {}) => parsed.get(v) ?? parsed.set(v, FabricValues.parse(physical(v))).get(v);
// what the solver reads of it, kept per Fabric
const solved = new WeakMap();
export function solverFabric(v) {
  if (solved.has(v)) return solved.get(v);
  const f = fabricOf(v), out = { stretchModulus: f.stretchModulus, bendRigidity: f.bendRigidity, damping: f.damping, drag: f.drag, gravity: f.gravity, friction: f.friction, thickness: f.thickness, fabricThickness: f.fabricThickness, density: f.density, absorbs: f.absorbs, dries: f.dries };
  solved.set(v, out);
  return out;
}

const measured = (values, reference, rest) => FabricValues.parse({ ...rest, ...kes.toFabric(values), source: { format: 'kes', reference, values } });
const tuned = (old, rest, pairs = pairsShare(old.bend)) => FabricValues.parse({ ...physical(old), bendRigidity: nominal(old.bend) * pairs, ...rest, source: { format: 'aya', reference: 'Set by hand, no measurement; Bending as its bend pairs drooped (pairs)', values: { ...old, pairs } } });
// The built-ins, set by hand before Fabrics had units, kept as they looked: Bending at the share pairs gives (hair's
// strands still bend by pairs, so it keeps its whole Bending)
export const FABRICS = {
  cotton: tuned({ stretch: 0.95, bend: 0.5, damping: 0.2, drag: 0.15 }, { gravity: 1, friction: 0.4, thickness: 0.01 }),
  wool: tuned({ stretch: 0.92, bend: 0.6, damping: 0.3, drag: 0.15 }, { gravity: 1, friction: 0.5, thickness: 0.014 }),
  leather: tuned({ stretch: 0.97, bend: 0.75, damping: 0.25, drag: 0.15 }, { absorbs: 0.5, gravity: 1, friction: 0.5, thickness: 0.012 }),
  silk: tuned({ stretch: 0.8, bend: 0.1, damping: 0.1, drag: 0.15 }, { absorbs: 1.2, gravity: 0.9, friction: 0.15, thickness: 0.006 }),
  denim: tuned({ stretch: 0.95, bend: 0.55, damping: 0.25, drag: 0.15 }, { absorbs: 1.5, gravity: 1, friction: 0.45, thickness: 0.012 }),
  strap: tuned({ stretch: 1, bend: 0.8, damping: 0.35, drag: 0.15 }, { absorbs: 0.4, gravity: 1, friction: 0.6, thickness: 0.008 }),
  hair: tuned({ stretch: 1, bend: 0.55, damping: 0.35, drag: 0.15 }, { absorbs: 0.5, gravity: 1, friction: 0.2, thickness: 0.006 }, 1),
  // a heavy cotton sweater's knit: 0.55 kg/m², 3 mm thick, giving under a pull but folding only in big soft bends, as wide
  // round as thick felted jersey (it hangs over an edge 8 cm before it droops), and holding more water than a weave
  cotton_knit: FabricValues.parse({ stretchModulus: 7e3, bendRigidity: 0.1, density: 0.55, friction: 0.5, fabricThickness: 3e-3, damping: 24, drag: 1.5, gravity: 1, absorbs: 2.8, dries: 600, thickness: 0.014, stitch: 0.0055,
    source: { format: 'aya', reference: 'Set by hand: weight and thickness as heavy cotton sweater knits are sold (0.45 to 0.65 kg/m², 2.5 to 4 mm), Bending by how one folds, water held as cotton terry holds', values: { rho_kgm2: 0.55, t_m: 3e-3 } } }),
  // a heavy vinyl shower curtain: plasticised PVC film 0.3 mm thick at 1.3 g/cm³, E about 150 MPa and ν 0.4 (flexible
  // PVC film, from its published range of 10 to 300 MPa); stretch E t, bending E t³ / 12(1 - ν²); slick
  vinyl: FabricValues.parse({ stretchModulus: 4.5e4, bendRigidity: 4.0e-4, density: 0.39, friction: 0.2, fabricThickness: 3e-4, damping: 2.5, drag: 1.5, gravity: 1, absorbs: 0.05, thickness: 0.008,
    source: { format: 'aya', reference: 'Worked out from plasticised PVC film: thickness, density, Young\'s modulus and Poisson\'s ratio as typical of a heavy shower curtain', values: { E_Pa: 1.5e8, t_m: 3e-4, rho_kgm3: 1300, nu: 0.4 } } }),
};
export const FABRIC_NAMES = { cotton: 'Cotton', cotton_knit: 'Thick Cotton Knit', wool: 'Wool', leather: 'Leather', silk: 'Silk', denim: 'Denim', strap: 'Strap', hair: 'Hair', vinyl: 'Vinyl' };

// Measured fabrics, offered as presets. Damping, drag, gravity and collision distance have no KES term, so they keep the
// built-in's values set by hand.
export const KES_FABRICS = {
  cotton: measured({ EMT: [4.1, 3.83], B_Nm: [12.26e-6, 9.56e-6], MIU: [0.1815, 0.1838], T: 0.58, W_gm2: 155 },
    'Ancutienė, Sinkevičiūtė. The Influence of Textile Materials Mechanical Properties upon Virtual Garment Fit. Materials Science (Medžiagotyra) 17(2), 2011, Tables 1 and 2, Cotton11. https://epubl.ktu.edu/object/elaba:3137660/3137660.pdf',
    { damping: 2, drag: 1.5, thickness: 0.01 }),
  wool: measured({ EMT: [4.98, 8.91], B: [0.0774, 0.0476], MIU: [0.171, 0.164], T0: 0.657, W: 16.9 },
    'Chinen, Oyagi, Oda. Relation between physical properties of suit fabrics and sensory evaluation. Kyoto Koka Women\'s University Bulletin 55, 2017, Tables 1 and 2, No. 1. https://koka.repo.nii.ac.jp/record/883/files/dt55_03_chinen.pdf',
    { damping: 3, drag: 1.5, thickness: 0.014 }),
  silk: measured({ EMT: 3.17, B: 0.0419, MIU: 0.243, T0: 0.164, W: 5.825 },
    'Nakajima, Miura. Mechanical Behavior of Silk Fabric with Different Fiber Diameters Using a Non-contact Laser Sensor. JARQ 47(2), 2013, Table 6, Fabric E. https://www.jircas.go.jp/sites/default/files/publication/jarq/47-02-06_0.pdf',
    { damping: 1, drag: 1.5, gravity: 0.9, absorbs: 1.2, thickness: 0.006 }),
  denim: measured({ EMT: [11.38, 15.28], B_Nm: [6.59e-6, 2.12e-6], MIU: [0.161, 0.178], T: 0.69, W_gm2: 357 },
    'Mishra. The Analysis of Fabrics\' Virtual Drape Possibilities in 3D Modelling Systems. MSc thesis, Kaunas University of Technology, 2016, Tables 1 and 2, M1. https://epubl.ktu.edu/object/elaba:15072360/15072360.pdf',
    { damping: 2.5, drag: 1.5, absorbs: 1.5, thickness: 0.012 }),
  tricot: measured({ EMT: 1.535, B: 0.0695, MIU: 0.1785, T: 0.57, W_gm2: 200 },
    'Yim. Correlation between Fabric Specifications and Fabric Hand Characteristics for Warp Knitted Fabrics. MPhil thesis, Hong Kong Polytechnic University, 2016, Appendices 1 and 2, sample 54 (brushed tricot). https://theses.lib.polyu.edu.hk/bitstream/200/8535/1/b29012296.pdf',
    { damping: 2, drag: 1.5, thickness: 0.01 }),
  knit: measured({ LT: [0.815, 0.721], WT: [19.55, 29.88], Fm: 250, B: [0.246, 0.162], MIU: [0.216, 0.285], T: 1.602, W: 30.2 },
    'Niwa. Data File of the Mechanical Properties of Clothing Materials, Part 2: Knitted Fabrics Used for Outerwear in Japan. Journal of the Textile Machinery Society of Japan 29(4) P198, 1976, Table 3, means of 283 knits. https://www.jstage.jst.go.jp/article/transjtmsj1972/29/4/29_4_P198/_pdf',
    { damping: 3, drag: 1.5, thickness: 0.014 }),
};
export const KES_NAMES = { cotton: 'Cotton (KES)', wool: 'Wool Suiting (KES)', silk: 'Silk (KES)', denim: 'Stretch Denim (KES)', tricot: 'Brushed Tricot (KES)', knit: 'Outerwear Knit (KES)' };
