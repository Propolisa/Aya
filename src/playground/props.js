// What a Character's nodes put in the scene (contracts.js Prop): each prop a mesh made once and moved in place each
// frame, a shape (box, sphere, cylinder, torus, tube, line), a text facing the view, a model file or pieces of the
// Character's own model (piece: its `pieces`, laid in the frame of the bone they move with), in the world, held by a
// bone as it is drawn or held by a thing in the scene (on: the id a ray's hit named it by) as that is drawn. Each keeps its
// mesh while its id is given, which a hit names it by (scene ids "<character>:<prop id>"); one no longer given is put away.
import { SHAPES } from '../motion/shapes.js';
import { shapeMesh } from '../engines/babylon/index.js';
import { placedProps } from '../motion/props-placed.js';

const B = () => globalThis.BABYLON;
// (a text's lettering: px high on its texture, and its height in the scene at no scale, m)
const LETTERS = 112, TEXT_HEIGHT = 0.3;
const models = new Map();

function materialOf(s, colour = '#888888') {
  const b = B(), name = `prop ${colour}`;
  return s.getMaterialByName(name) ?? Object.assign(new b.StandardMaterial(name, s), { diffuseColor: b.Color3.FromHexString(colour.slice(0, 7)), specularColor: b.Color3.Black() });
}
// a text on a plane that always faces the view, as wide as its words, on a dark rounded backing as the HUD's are, lit
// by nothing and drawn over the scene so it reads against anything; with a tail, a speech bubble whose tail's tip is
// where it stands, pointing down at what speaks
export function textOf(s, { text = '', colour = '#ffffff', tail = false }) {
  const b = B(), font = `bold ${LETTERS}px sans-serif`, probe = new b.DynamicTexture('text', 64, s);
  const ctx = probe.getContext(); ctx.font = font; const width = Math.ceil(ctx.measureText(text).width) + LETTERS; probe.dispose();
  const box = LETTERS * 1.4, below = tail ? LETTERS * 0.7 : 0, height = box + below;
  const texture = new b.DynamicTexture('text', { width, height }, s, true), paint = texture.getContext();
  paint.clearRect(0, 0, width, height);
  paint.fillStyle = 'rgba(24, 26, 30, 0.85)'; paint.beginPath(); paint.roundRect(0, 0, width, box, box / 2);
  // (the tail: from the bubble's foot a little off its middle, to a point below its middle)
  if (tail) { paint.moveTo(width / 2 - box * 0.3, box - 1); paint.lineTo(width / 2 - box * 0.05, height); paint.lineTo(width / 2 + box * 0.15, box - 1); }
  paint.fill();
  Object.assign(paint, { font, fillStyle: colour, textAlign: 'center', textBaseline: 'middle' }); paint.fillText(text, width / 2, box * 0.53);
  texture.hasAlpha = true; texture.update();
  const material = Object.assign(new b.StandardMaterial('text', s), { diffuseTexture: texture, emissiveColor: b.Color3.White(), disableLighting: true, useAlphaFromDiffuseTexture: true, backFaceCulling: false });
  const tall = (TEXT_HEIGHT * height) / box, plane = b.MeshBuilder.CreatePlane('prop', { width: (TEXT_HEIGHT * width) / box, height: tall }, s);
  if (tail) plane.bakeTransformIntoVertices(b.Matrix.Translation(TEXT_HEIGHT * 0.05, tall / 2, 0));
  return Object.assign(plane, { material, billboardMode: b.Mesh.BILLBOARDMODE_ALL, renderingGroupId: 1 });
}
function made(s, prop, points, pieces, file = (asset) => asset) {
  const b = B();
  if (prop.asset === 'text') return textOf(s, prop);
  if (prop.asset === 'piece') return pieceOf(s, pieces, prop);
  if (prop.asset === 'line') return Object.assign(b.MeshBuilder.CreateLines('prop', { points, updatable: true }, s), { color: b.Color3.FromHexString((prop.colour ?? '#ffffff').slice(0, 7)) });
  if (prop.asset === 'tube') return Object.assign(b.MeshBuilder.CreateTube('prop', { path: points, radius: prop.radius ?? 0.01, tessellation: 6, updatable: true }, s), { material: materialOf(s, prop.colour) });
  if (SHAPES[prop.asset]) return Object.assign(shapeMesh(s, SHAPES[prop.asset]), { material: materialOf(s, prop.colour) });
  return modelOf(s, file(prop.asset));
}
// pieces of the Character's model as a mesh of their own, drawn with its material; stretched, longer along `along` from
// its first point by that share
function pieceOf(s, pieces, { pieces: ids = [], along, stretch = 1 }) {
  const b = B(), mesh = new b.Mesh('prop', s), { material, ...data } = pieces?.geometry(ids) ?? { positions: [], indices: [] };
  if (along && stretch !== 1) {
    const [a, z] = along, u = unit(z.map((v, k) => v - a[k]));
    for (let i = 0; i < data.positions.length; i += 3) {
      const d = [0, 1, 2].map((k) => data.positions[i + k] - a[k]), t = (stretch - 1) * d.reduce((sum, v, k) => sum + v * u[k], 0);
      for (let k = 0; k < 3; k++) data.positions[i + k] += t * u[k];
    }
  }
  if (data.indices.length) Object.assign(new b.VertexData(), data).applyToMesh(mesh);
  return Object.assign(mesh, { material });
}
const unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
// a model file, loaded once and instanced; nothing drawn until it has loaded
function modelOf(s, asset) {
  const b = B(), node = new b.TransformNode('prop', s);
  if (!models.has(asset)) models.set(asset, b.LoadAssetContainerAsync(asset, s).catch((e) => { console.warn(`prop ${asset}: ${e.message}`); return null; }));
  models.get(asset).then((c) => { if (c && !node.isDisposed()) c.instantiateModelsToScene().rootNodes.forEach((r) => { r.parent = node; }); });
  return node;
}

// one Character's props this frame; `bones`: where its bones are drawn, { names, joints, rotations } in the engine's axes,
// `part`, a finger bone by its hands part name (RightIndex1 to LeftPinky3) as the model has it, else its wrist's, and
// `pieces`, the model's pieces (engines/babylon piecesOf), measured in their bones' frames the first time they are drawn,
// and `file(asset)`, where a model prop's file is (a game's: in its package)
export function drawProps(p, s, props = [], bones) {
  if (!s) return;
  const b = B(), shown = (p.props ??= new Map()), given = new Set();
  const thingOf = (id) => { const m = typeof id === 'string' ? s.getMeshById(id) : s.getMeshByUniqueId(id); return m && { at: m.getAbsolutePosition().asArray(), turn: m.absoluteRotationQuaternion.asArray() }; };
  if (bones.pieces && !bones.pieces.list.measured) bones.pieces.measure((bone) => { const i = bones.names.indexOf(bone); return i < 0 ? null : { at: bones.joints[i], turn: bones.rotations[i] }; });
  for (const { key, prop, at, turn, scale, points: path } of placedProps(props, bones, bones.part, thingOf)) {
    given.add(key);
    const points = path?.map((v) => b.Vector3.FromArray(v));
    let held = shown.get(key);
    // (one laid in the scene or taken out of it is made again, as the World's index learns of meshes as they are made)
    const tagged = !!prop.tags?.length;
    if (held && (held.asset !== prop.asset || held.pieces !== String([prop.pieces, prop.stretch]) || held.count !== points?.length || held.tagged !== tagged || held.text !== prop.text || held.tail !== prop.tail)) { dispose(held); held = null; }
    if (!held) shown.set(key, held = { asset: prop.asset, pieces: String([prop.pieces, prop.stretch]), count: points?.length, tagged, text: prop.text, tail: prop.tail, mesh: made(s, prop, points, bones.pieces, bones.file) });
    const { mesh } = held;
    mesh.setEnabled(true); mesh.isPickable = tagged; mesh.name = prop.name ?? 'prop'; mesh.id = `${p.block?.id ?? ''}:${key}`;
    if (prop.tags?.length) mesh.metadata = { tags: prop.tags, data: prop.data ?? null, id: mesh.id };
    if (prop.asset === 'line') { b.MeshBuilder.CreateLines('prop', { points, instance: mesh }); continue; }
    if (prop.asset === 'tube') { b.MeshBuilder.CreateTube('prop', { path: points, instance: mesh }); continue; }
    mesh.position.copyFromFloats(...at);
    mesh.rotationQuaternion = new b.Quaternion(turn[1], turn[2], turn[3], turn[0]);
    mesh.scaling.copyFromFloats(...scale);
    mesh.computeWorldMatrix(true);
  }
  for (const [key, extra] of shown) if (!given.has(key)) { dispose(extra); shown.delete(key); }
}
// a prop put away: a text's own material and texture with it
function dispose({ mesh, text }) { if (text !== undefined) mesh.material?.dispose(true, true); mesh.dispose(); }
// a Character let go: its props with it
export const disposeProps = (p) => { p.props?.forEach(dispose); p.props = new Map(); };
