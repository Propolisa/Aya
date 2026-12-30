// The drawing programs of Aya's own looks, built beside the frames on a WebGPU view. Babylon has the browser build each as it is
// first drawn with, and all that is told the card meanwhile waits: a skin's takes two seconds.
const patient = new WeakSet(), built = new WeakSet(), heirs = new WeakMap(), LATER = Symbol('its program is being built');

/** a material whose meshes are drawn once their program is there, and not before */
export const patiently = (material) => { material.onEffectCreatedObservable.add(({ effect, subMesh }) => { patient.add(effect); if (ahead && built.has(subMesh?.effect) && !built.has(effect)) follows(effect, subMesh.effect); }); return material; };
// (shaders that take over from others are not ready till their program is there, so Babylon draws with the others till then; it is built as those are drawn, in the very state it will be drawn in)
function follows(effect, was) {
  if (heirs.get(was) === effect) return; heirs.set(was, effect); const { isReady } = Object.getPrototypeOf(effect); effect.isReady = function () { return isReady.call(this) && (built.has(this) || !patient.has(this)); }; effect.isWritten = isReady;
}
/** whether a mesh can be drawn: its shaders are written and, where its material is patient, a program of them is built; one that waits for its program has it built by being visible */
export const drawable = (mesh) => mesh.isReady(true) && !waits(mesh);
export const waits = (mesh) => ahead && !!mesh.subMeshes?.some(({ effect }) => effect && patient.has(effect) && !built.has(effect));
let ahead = false, left = 0;
/** how many draws were left out so far for want of their program: the same before and after a picture is taken, it is whole */
export const leftOut = () => left;

/** a WebGPU engine that builds the programs of patient materials beside its frames */
export function buildsAhead(engine) {
  const cache = engine._cacheRenderPipeline, make = cache?._createRenderPipeline, get = cache?.getRenderPipeline, draw = engine._draw; if (!make || !get || !draw) return engine; ahead = true;
  cache._createRenderPipeline = function (effect, ...state) {
    if (!patient.has(effect)) return make.call(this, effect, ...state);
    const { token } = this._parameter, device = this._device; if (token.asked) throw LATER; let told = null;
    this._device = { createBindGroupLayout: (d) => device.createBindGroupLayout(d), createPipelineLayout: (d) => device.createPipelineLayout(d), createRenderPipeline: (d) => { told = d; } };
    try { make.call(this, effect, ...state); } finally { this._device = device; }
    token.asked = true; device.createRenderPipelineAsync(told).then((pipeline) => { token.pipeline = pipeline; built.add(effect); }, (e) => { console.error('a drawing program could not be built ahead:', e.message); patient.delete(effect); });
    throw LATER;
  };
  cache.getRenderPipeline = function (fill, effect, ...state) {
    const program = get.call(this, fill, effect, ...state), heir = heirs.get(effect); if (!heir || built.has(heir) || !heir.isWritten()) return program;
    try { get.call(this, fill, heir, ...state); } catch (e) { if (e !== LATER) throw e; } return get.call(this, fill, effect, ...state);
  };
  engine._draw = function (...all) { try { return draw.apply(this, all); } catch (e) { if (e !== LATER) throw e; left++; } };
  return engine;
}
