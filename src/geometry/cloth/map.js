// A vertex weight map, as a Blender vertex group: a weight (0 to 1) for each vertex of one mesh of the model, stored
// compactly (a byte a vertex, base64). It names the mesh and how many vertices it has, so on another model it applies
// to nothing and says why. Plain data and functions: Node, a worker and the page read it alike.
import { z } from 'zod';

export const WeightMap = z.object({
  mesh: z.string().default('').meta({ description: 'The mesh of the model it was painted on' }),
  vertices: z.number().int().min(0).default(0).meta({ description: 'How many vertices that mesh has' }),
  weights: z.string().default('').meta({ description: 'A weight a vertex, a byte each (0 to 255), base64' }),
});
export const EMPTY_MAP = { mesh: '', vertices: 0, weights: '' };

const LEVELS = 255;
// a map's weights (0 to 1 a vertex)
export function weightsOf(map) {
  const out = new Float32Array(map?.vertices ?? 0);
  if (!map?.weights) return out;
  const bytes = atob(map.weights);
  for (let v = 0; v < out.length && v < bytes.length; v++) out[v] = bytes.charCodeAt(v) / LEVELS;
  return out;
}
// a map of weights (0 to 1 a vertex) on a mesh
export function mapOf(mesh, weights) {
  let bytes = '';
  for (let v = 0; v < weights.length; v++) bytes += String.fromCharCode(Math.round(Math.min(1, Math.max(0, weights[v])) * LEVELS));
  return { mesh, vertices: weights.length, weights: btoa(bytes) };
}
// how many vertices a map paints above 0
export function paintedCount(map) {
  const w = weightsOf(map); let n = 0;
  for (let v = 0; v < w.length; v++) if (w[v] > 0) n++;
  return n;
}
// why a map applies to nothing on a model's meshes ([{ name, vertices }]), or null when it applies
export function mapIssue(map, meshes) {
  if (!map?.mesh) return 'No map painted yet: Paint one on the model';
  const found = meshes.find((m) => m.name === map.mesh);
  if (!found) return `Painted on a mesh "${map.mesh}" this model does not have`;
  if (found.vertices !== map.vertices) return `Painted on "${map.mesh}" with ${map.vertices} vertices; this model's has ${found.vertices}`;
  return null;
}
