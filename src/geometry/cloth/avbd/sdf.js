// The store's colliders as programs of an SDF core (@propolisa/sdf, given whole as `core`, so the store imports none
// of it): what a PointWorld's colliders option takes. On the CPU each program is the core's evaluator; on a device,
// the core's shader for each structure of the programs as laid where all are short (else its interpreter), its
// texels read from the store's table at the program's first texel (layout.js TEXEL), so a shape's id is its node's id
// and no SDF math is written here. colliderNear answers its lanes from one evaluation of the core's near form at the
// last points asked: distance, gradient and id at p, and distance at a second point q, in one walk of the program, exact
// within a reach (beyond it, a lower bound with no slope). A shader evaluates only when asked lane 0, so a kernel asks it
// first at each new pair of points: a driver copies the whole program into every other call that may evaluate. In C#
// (kernels.cs.js's StoreKernels) the interpreter is a struct reading the table from a pointer, as Burst takes no static
// state, so each lane evaluates again.
// core: { pointEvaluator, specialisedEvaluator, interpreter, specialised?, wgsl, glsl, cs, wgslLibrary, glslLibrary, csLibrary }; the
// specialised forms are made once per structure, a program's numbers read where they lie
// (the most texels a program specialised for its structure holds: a driver takes far longer to build longer straight-line
// code, minutes for a whole body, and runs it no faster than the interpreter)
const SPECIALISED = 64;
// (the same on the CPU, where V8 stops optimising a function of much longer source: past it the interpreter is faster)
const SPECIALISED_CPU = 512;

export function sdfColliders(core) {
  // programs: [first texel, program] as laid; near(call) the memo answering colliderNear's lanes from the near form;
  // subgroups: the interpreter walks a subgroup together (WGSL with the feature)
  const externals = (target, library, programs, base, texel, near, subgroups = false) => {
    const structures = [...new Map(programs.map(([, p]) => [p.structure, p])).values()];
    // (each structure's forms named by its index, the first one's declarations shared; else the interpreter)
    const specialise = core.specialised && structures.every((p) => p.length <= SPECIALISED);
    const t = { ...target, texels: () => [base, texel] };
    const forms = specialise
      ? structures.map((p, k) => core.specialised(t, library, p, { gradient: true, name: `${k}`, shared: k === 0 ? new Set(structures.flatMap((q) => [...q.ops])) : null }))
      : [core.interpreter(t, library, new Set(programs.flatMap(([, p]) => [...p.ops])), { gradient: true, subgroups })];
    const call = (k) => `sdfNear${k}(p, q, reach)`;
    const pick = specialise
      ? programs.map(([first, p], k) => `${k < programs.length - 1 ? `if (first == ${first}) ` : ""}{ s = ${call(structures.findIndex((q) => q.structure === p.structure))}; }`)
      : [`s = ${call("")};`];
    return [...forms, near(pick.join(" else "))].join("\n");
  };
  return {
    cpu(program) {
      const options = { colours: true, gradient: true };
      const at = program.length <= SPECIALISED_CPU ? core.specialisedEvaluator(program, options) : core.pointEvaluator(program, options);
      const lanes = new Float64Array(6);
      let lx = NaN, ly = NaN, lz = NaN, lr = NaN, other = false;
      return {
        near(x, y, z, qx, qy, qz, reach, lane) {
          if (x !== lx || y !== ly || z !== lz || reach !== lr) {
            lanes[0] = at(x, y, z, reach);
            lanes.set(at.gradient, 1);
            lanes[4] = at.colour[4];
            (lx = x), (ly = y), (lz = z), (lr = reach), (other = false);
          }
          // (the second point's distance only when asked: on the CPU it is a walk of its own)
          if (lane === 5 && !other) (lanes[5] = at(qx, qy, qz, reach)), (other = true);
          return lanes[lane];
        },
      };
    },
    wgsl: (programs, { subgroups = false } = {}) =>
      externals(
        core.wgsl,
        core.wgslLibrary,
        programs,
        "var<private> sdfBase: i32;",
        "fn sdfTexel(i: i32) -> vec4f { return colliderTexel(sdfBase + i); }",
        (pick) => `var<private> nearAt: array<vec4f, 2> = array<vec4f, 2>(vec4f(-1.0), vec4f(0.0));
var<private> nearLanes: array<f32, 6>;
fn colliderNear(first: i32, x: f32, y: f32, z: f32, qx: f32, qy: f32, qz: f32, reach: f32, lane: i32) -> f32 {
  let at = array<vec4f, 2>(vec4f(f32(first), x, y, z), vec4f(qx, qy, qz, reach));
  if (lane == 0 && (any(at[0] != nearAt[0]) || any(at[1] != nearAt[1]))) {
    nearAt = at;
    sdfBase = first;
    let p = vec3f(x, y, z);
    let q = vec3f(qx, qy, qz);
    var s: SdfNear;
    ${pick}
    nearLanes = array<f32, 6>(s.near.x, s.near.y, s.near.z, s.near.w, s.id, s.other);
  }
  return nearLanes[lane];
}`,
        subgroups,
      ),
    cs: (ops) => {
      const target = {
        ...core.cs,
        texels: (name, width) => [
          core.cs.texels(name, width)[0],
          "public float* sdfBase;",
          "Vec4 sdfTexel(int i) => new Vec4(sdfBase[4 * i], sdfBase[4 * i + 1], sdfBase[4 * i + 2], sdfBase[4 * i + 3]);",
        ],
        define: (...args) => core.cs.define(...args).replace(/^public static /, "public "),
      };
      return [
        "namespace Avbd\n{\npublic static unsafe partial class StoreKernels\n{\npublic unsafe struct SdfProgram\n{",
        core.interpreter(target, core.csLibrary, ops, { gradient: true }),
        "}",
        `public static float colliderNear(int first, double x, double y, double z, double qx, double qy, double qz, double reach, int lane, ref Store W) {\n  var s = new SdfProgram { sdfBase = W.program + 4 * first }.sdfNear((float)x, (float)y, (float)z, (float)qx, (float)qy, (float)qz, (float)reach);\n  return lane == 0 ? s.near.x : lane == 1 ? s.near.y : lane == 2 ? s.near.z : lane == 3 ? s.near.w : lane == 4 ? s.id : s.other;\n}`,
        "}\n}",
      ].join("\n");
    },
    glsl: (programs) =>
      externals(
        core.glsl,
        core.glslLibrary,
        programs,
        "int sdfBase;",
        "vec4 sdfTexel(int i) { return colliderTexel(sdfBase + i); }",
        (pick) => `vec4 nearAt[2] = vec4[2](vec4(-1.0), vec4(0.0));
float nearLanes[6];
float colliderNear(int first, float x, float y, float z, float qx, float qy, float qz, float reach, int lane) {
  vec4 at[2] = vec4[2](vec4(float(first), x, y, z), vec4(qx, qy, qz, reach));
  if (lane == 0 && (at[0] != nearAt[0] || at[1] != nearAt[1])) {
    nearAt = at;
    sdfBase = first;
    vec3 p = vec3(x, y, z);
    vec3 q = vec3(qx, qy, qz);
    SdfNear s;
    ${pick}
    nearLanes = float[6](s.near.x, s.near.y, s.near.z, s.near.w, s.id, s.other);
  }
  return nearLanes[lane];
}`,
      ),
  };
}
