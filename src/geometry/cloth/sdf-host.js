// What runs a Body's collider program on each backend of the store: the SDF core's evaluator, and its shaders in WGSL
// and GLSL, specialised per structure (avbd/sdf.js joins them to the store).
import { pointEvaluator, specialisedEvaluator } from '@propolisa/sdf/evaluate.js';
import { interpreter, specialised } from '@propolisa/sdf/shader.js';
import { wgsl } from '@propolisa/sdf/dialect/wgsl.js';
import { glsl } from '@propolisa/sdf/dialect/glsl.js';
import { LIBRARY as wgslLibrary } from '@propolisa/sdf/gen/library.wgsl.js';
import { LIBRARY as glslLibrary } from '@propolisa/sdf/gen/library.glsl.js';
import { sdfColliders } from './avbd/sdf.js';

export const SDF_HOST = sdfColliders({ pointEvaluator, specialisedEvaluator, interpreter, specialised, wgsl, glsl, wgslLibrary, glslLibrary });
