// What measured or authored fabric values mean in a Fabric's terms (fabrics.js), one source format each, both ways.
// Each formula is cited in docs/manual/bodies.md (Fabrics). Values with no term in the model stay only in `source`.
const G = 9.80665;
// KES-FB1 pulls to 500 gf/cm, N/m
export const KES_LOAD = (500 * G * 1e-3) / 1e-2;
// 1 gf·cm²/cm in N·m
export const GF_CM2_CM = (G * 1e-3 * 1e-4) / 1e-2;

// warp and weft (or wale and course) as one isotropic value: Huber's equivalent plate rigidity, sqrt(D1·D2)
export const geometricMean = (v) => (Array.isArray(v) ? Math.sqrt(v[0] * v[1]) : v);
export const mean = (v) => (Array.isArray(v) ? (v[0] + v[1]) / 2 : v);
const each = (v, f) => (Array.isArray(v) ? v.map(f) : f(v));
const some = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !Number.isNaN(v)));

// KES-F, each value a number or [warp, weft], under the names and units it is published in: EMT %, B gf·cm²/cm (or
// B_Nm in N·m, as some papers give it), MIU, T0 mm at 0.5 gf/cm² (or T mm by another gauge), W mg/cm² (or W_gm2 g/m²).
// Fm is the test's full load, gf/cm (500 unless given; knits are often pulled to 250). Where EMT is not given, it follows
// from LT and WT as KES defines them: WT = LT·Fm·EMT/2.
export const kes = {
  dropped: ['LT', 'WT', 'RT', 'G', '2HG', '2HG5', '2HB', 'LC', 'WC', 'RC', 'MMD', 'SMD'],
  // secant modulus at the test's full load
  modulus: (emt, fm = 500) => (fm * G * 1e-1) / (emt / 100),
  extension: (m) => m.EMT ?? (m.WT === undefined ? undefined : Array.isArray(m.WT) ? m.WT.map((wt, k) => (200 * wt) / (m.LT[k] * m.Fm)) : (200 * m.WT) / (m.LT * m.Fm)),
  toFabric: (m) => some({
    stretchModulus: kes.extension(m) === undefined ? undefined : geometricMean(each(kes.extension(m), (e) => kes.modulus(e, m.Fm))),
    bendRigidity: m.B_Nm !== undefined ? geometricMean(m.B_Nm) : m.B === undefined ? undefined : geometricMean(m.B) * GF_CM2_CM,
    friction: m.MIU === undefined ? undefined : mean(m.MIU),
    fabricThickness: (m.T0 ?? m.T) === undefined ? undefined : (m.T0 ?? m.T) * 1e-3,
    density: m.W !== undefined ? m.W * 0.01 : m.W_gm2 === undefined ? undefined : m.W_gm2 * 1e-3,
  }),
  fromFabric: (f) => ({ EMT: (100 * KES_LOAD) / f.stretchModulus, B: f.bendRigidity / GF_CM2_CM, MIU: f.friction, T0: f.fabricThickness * 1e3, W: f.density / 0.01 }),
};

// Blender cloth (Physics > Cloth), measured with Blender 4.2.3 by Aya's strip and cantilever tests. `mesh`: its mean edge
// length (m), vertex count and area (m²); distance_min is its collision distance. Blender's springs are k = tension/edge against gravity scaled by 0.001, so its
// statics stand for 1000 times that stiffness. Bending is measured on hinges, about 28·b·edge² (12.5 by its formula).
export const BLENDER_BEND = 28;
export const blender = {
  dropped: ['shear_stiffness', 'tension_damping', 'compression_damping', 'shear_damping', 'bending_damping', 'internal_tension_stiffness', 'uniform_pressure_force', 'air_damping', 'friction'],
  toFabric: (s, mesh) => some({
    stretchModulus: s.tension_stiffness === undefined ? undefined : (2 / Math.sqrt(3)) * 1000 * s.tension_stiffness / mesh.edge,
    bendRigidity: s.bending_stiffness === undefined ? undefined : BLENDER_BEND * s.bending_stiffness * mesh.edge ** 2,
    density: s.mass === undefined ? undefined : (s.mass * mesh.vertices) / mesh.area,
    thickness: s.distance_min,
  }),
  fromFabric: (f, mesh) => ({ tension_stiffness: (Math.sqrt(3) / 2) * f.stretchModulus * mesh.edge / 1000, bending_stiffness: f.bendRigidity / (BLENDER_BEND * mesh.edge ** 2), mass: (f.density * mesh.area) / mesh.vertices, distance_min: f.thickness }),
};
