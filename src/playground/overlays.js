// The 3D Viewport's overlays, as Blender's Viewport Overlays popover: what is drawn over the scene, each shown only
// while overlays show at all. Each 3D Viewport instance draws them on its own scene. Kept per device.
import { reactive, watch } from 'vue';
import { z } from 'zod';
import { FALLOFFS } from '@/motion/synth.js';
import { FALLOFF_CURVES } from './ghost-shade.js';
import { intersectionMarks } from './checks.js';
import { frameOf, playing } from './character.js';
import { hasEye, setEyes } from '../nodes/view.js';
import { prefJson, setPref } from '../store/device.js';
import { ui } from '@/ui/registry.js';
import { boneNamed } from '../motion/bones.js';

const STORE = 'aya:view3d:overlays';
export const OVERLAYS = [
  { id: 'text', section: 'Guides', label: 'Text Info', describe: 'The Character playing and the players, top left' },
  { id: 'stats', section: 'Guides', label: 'Statistics', describe: 'The pipeline, layers and rules loaded, the frame rate and where the frame time goes, and how Time steps' },
  { id: 'traversals', section: 'Gameplay', label: 'Traversals', describe: 'Label the vaults, climbs, drops and gaps ahead with where they take off and land, and draw the route to a goal' },
  { id: 'trajectory', section: 'Gameplay', label: 'Trajectory', describe: 'The path the stick asks for, laid on the ground as the body will run it' },
  { id: 'offers', section: 'Gameplay', label: 'Offered Target', describe: "Mark what a playing Character's Use takes here: the crate, the seat, the thing to touch" },
  { id: 'mesh', section: 'Character', label: 'Mesh', describe: 'The character\'s mesh; hidden, the skeleton shows', always: true },
  { id: 'skeleton', section: 'Character', label: 'Skeleton', describe: 'The bones, shaded by their share of the motion' },
  { id: 'contacts', section: 'Character', label: 'Contacts', describe: 'Where each foot holds the ground, as firmly as it does' },
  { id: 'intersections', section: 'Character', label: 'Intersections', describe: "Body parts through the world's geometry, as capsules drawn over the scene (the intersection check)" },
  { id: 'colliders', section: 'Character', label: 'Colliders', describe: "The surface the Body's cloth keeps off, as the solver has it this frame, as the Body node's eye shows it in the Node Editor" },
  { id: 'collidersBehind', section: 'Character', label: 'Colliders Behind Mesh', describe: 'Hide the colliders where the mesh is in front of them; off, they draw over it' },
  { id: 'bodyParts', section: 'Body', label: 'Body Parts', describe: 'In the Body workspace, each part of the body in a colour of its own: head, eyes, nose, mouth, torso, arms, legs' },
  { id: 'bodySkin', section: 'Body', label: "Model's Materials", describe: "In the Body workspace, the body in its model's own materials, each spot as the nearest of the model has it, with its hair, brows and lashes: whether it looks like them, at a glance" },
  { id: 'bodyHair', section: 'Body', label: "Model's Hair", describe: "In the Body workspace, the model's own hair, brows, lashes and beard on the body as it is drawn; the body's own brows and lashes stay where the model has no brows" },
  { id: 'bodyShapes', section: 'Body', label: 'Body Shapes', describe: 'In the Body workspace, the shapes the body is made of, as wires' },
  { id: 'bodyClay', section: 'Body', label: 'Clay', describe: 'In the Body workspace, the body in plain clay in place of its skin, to judge its shape alone' },
  { id: 'bodyGap', section: 'Body', label: 'Gap to Model', describe: 'In the Body workspace, the body painted by how far it lies off its model: green up to 0.1 mm, then red to yellow at 1 mm' },
  { id: 'bodyModel', section: 'Body', label: 'Model', describe: 'In the Body workspace, the model itself in place of the body: turn it on and off to compare them' },
  { id: 'nodes', section: 'Character', label: 'Node Overlays', describe: "What the nodes looked at see: those selected, viewed or isolated, or with their eye on. An aim's target and line, a foot's ground probe, a ray and its hit" },
  { id: 'composition', section: 'Character', label: 'Pose Composition', describe: "Hover a playing Character's bone: what each step of its pipeline changed of it this frame, largest first. Click pins it; each row selects what it names" },
  { id: 'weights', section: 'Character', label: 'Bone Weights', describe: "Colour the Character's meshes by how much each vertex follows one bone, blue none to red all: hover the mesh to pick the bone, click to keep it, or choose it from the list" },
  { id: 'selection', section: 'Character', label: 'Move Selection', describe: "The last move a playing Character picked and the candidates it beat: each one's total and every scorer's cost and reason" },
  { id: 'onion', section: 'Character', label: 'Onion Skins', describe: 'While paused, ghosts of the motion a moment before and after the frame shown, fading with time; their counts, spacing and style in the sidebar' },
];
// the Pose Composition's chain settings, as overlays keeps them: its parents' share up to the root, over a reach in joints
// by a falloff, as a drag's in Posing
export const CompositionChain = z.object({
  compositionChain: z.boolean().meta({ description: "Count the parents' turns up to the root, as they move the joint" }),
  compositionReach: z.number().int().min(1).max(21).meta({ description: 'How many parents the chain counts' }),
  compositionFalloff: z.enum(FALLOFFS).meta({ description: "How a parent's share falls off over the reach" }),
});
// the Onion Skins' settings: how many ghosts before and after the frame shown, how many seconds apart, snapped or not,
// how they look, and how their opacity and colour fall off with their distance in time and blend over the scene
export const ONION_STYLES = { character: 'As the Character is drawn: its mesh with its Skeleton and Contacts overlays, or its skeleton', flat: 'The mesh in a flat colour, no textures: unlit it is exactly the ghost colour, lit it takes the scene light',
  blueprint: 'A blueprint skin: a grid of cubes fixed to the body in its bind pose, so it deforms with the pose, its lines in the ghost colour on an off-white fill', wireframe: "The mesh's wireframe", outline: "The mesh's silhouette as an outline",
  spheres: "Sphere and spurs, as Babylon's skeleton viewer draws bones", lines: 'The bones as lines' };
const ONION_STYLE_NAMES = { character: 'As Drawn', flat: 'Flat Colour', blueprint: 'Blueprint', wireframe: 'Wireframe', outline: 'Outline', spheres: 'Spheres and Spurs', lines: 'Lines' };
const ONION_FALLOFFS = { constant: 'No falloff', linear: 'Evenly with distance', smooth: 'Slowly near and far, quickly between', sphere: 'Slowly near, quickly at the farthest', root: 'Slowly, then sharply at the farthest', sharp: 'Quickly near, slowly far' };
export const OnionSkins = z.object({
  onionCurves: z.boolean().meta({ title: 'Motion Curves', description: 'Where the Clips playing at the frame shown move the joints over the span the ghosts cover, each curve through its joint now; reshape the Clip by dragging them' }),
  onionCurvesOf: z.enum(['active', 'channels', 'selected']).meta({ title: 'Curves Of', description: 'Which curves show',
    descriptions: { active: 'The joints the Clips move most near the frame shown', channels: "The Clips' most active channels (principal components, F-curves or bone turns, by format), each at the joint it moves most, the others held", selected: 'The joint selected' } }),
  onionCurvesCount: z.number().int().min(1).max(8).meta({ title: 'Curves', description: 'How many curves show on each track, the most active first' }),
  onionCurveStyle: z.enum(['tube', 'ribbon', 'lines']).meta({ title: 'Curve Style', description: 'How a curve is drawn',
    descriptions: { tube: 'A tube extruded along it, rings marking its twist', ribbon: 'A flat band turning as its joint twists', lines: 'A line, with ticks for its twist' } }),
  onionCurveColour: z.enum(['curve', 'ghosts']).meta({ title: 'Curve Colour', description: "A curve's colour; either way toned by its track, as the ghosts are",
    descriptions: { curve: 'Each curve its own colour, fading with time as the ghosts do', ghosts: "As the ghosts: the past and future colours, fading toward Colour Toward" } }),
  onionCurveWidth: z.number().min(0.002).max(0.05).meta({ title: 'Curve Width', step: 0.002, precision: 3, unit: 'm', description: "A tube's thickness or a ribbon's width" }),
  onionCurveDash: z.number().min(0).max(30).meta({ title: 'Dash Every', step: 0.5, precision: 1, unit: 'frames', description: "A dash and a gap every so many of the Clip's frames, so long dashes read fast and short ones slow; 0 draws it whole" }),
  onionCurveThin: z.number().min(0).max(1).meta({ title: 'Thin Fast', step: 0.05, precision: 2, description: 'How much thinner a tube or ribbon is where its joint moves fast: 0 keeps one width' }),
  onionCurveTool: z.enum(['point', 'grab', 'move', 'smear']).meta({ title: 'Curve Tool', description: 'What a drag on a Motion Curve does',
    descriptions: { point: "Control points at the frame shown and the Clip's keys: drag one to move its joint then, or a handle of the one hovered or chosen to turn its velocity", grab: 'Pull the curve from any point: the pull falls off as the brush does', move: 'As Grab, but the grip goes with the pointer, so wherever it is dragged the curve there follows', smear: 'Slide the motion along its own path where it is dragged: what the joint did there happens earlier or later, its path kept' } }),
  onionGhosts: z.boolean().meta({ title: 'Ghosts', description: 'Show the ghosts: the Character as it was and will be, about the frame shown. Off, the Motion Curves can show alone' }),
  onionBefore: z.number().int().min(0).max(30).meta({ title: 'Ghosts Before', description: 'How many ghosts show the motion before the frame shown, in the past colour' }),
  onionAfter: z.number().int().min(0).max(30).meta({ title: 'Ghosts After', description: 'How many ghosts show the motion after the frame shown, in the future colour, when paused back in the history' }),
  onionEvery: z.number().min(0.01).max(2).meta({ title: 'Every', unit: 's', step: 0.01, precision: 2, description: 'Seconds of the history from one ghost to the next' }),
  onionSnap: z.boolean().meta({ title: 'Snap to Steps', description: 'Ghosts sit on whole steps of Every along the branch, so scrubbing within a step keeps them and crossing one adds a single ghost; off, they keep their distance from the playhead. While the stage plays they always snap, so they hold still' }),
  onionStyle: z.enum(Object.keys(ONION_STYLES)).meta({ title: 'Style', description: 'How the ghosts are drawn', descriptions: ONION_STYLES, names: ONION_STYLE_NAMES }),
  onionLit: z.boolean().meta({ title: 'Lit', description: 'Flat Colour and Blueprint ghosts take the scene light: their colours with its diffuse shading, still no textures; off, exactly their colours' }),
  onionBlueprintCell: z.number().min(0.02).max(0.5).meta({ title: 'Blueprint Cell', unit: 'm', step: 0.01, precision: 2, description: 'The size of the cubes of the Blueprint grid on the body' }),
  onionBlueprintLine: z.number().min(0.001).max(0.05).meta({ title: 'Blueprint Line', unit: 'm', step: 0.001, precision: 3, description: 'How wide the Blueprint grid lines are' }),
  onionSheet: z.enum(['row', 'grid']).meta({ title: 'Sheet Layout', description: 'How the Sprite Sheet lays out the frames', descriptions: { row: 'One row a track, panned left and right', grid: 'Rows read left to right, wrapped to the view, a band of rows a track' }, names: { row: 'One Row', grid: 'Grid' } }),
  onionSheetCell: z.number().int().min(60).max(480).meta({ title: 'Cell Size', unit: 'px', step: 10, description: 'How large each cell of the Sprite Sheet is on screen; a zoom sets it too' }),
  onionSheetStyle: z.enum(Object.keys(ONION_STYLES)).meta({ title: 'Sheet Style', description: 'How the ghosts are drawn in the Sprite Sheet', descriptions: ONION_STYLES, names: ONION_STYLE_NAMES }),
  onionAlignRoot: z.boolean().meta({ title: 'Align Root', description: 'In the Sprite Sheet, every frame turned to the heading of the frame shown, so only the limbs change from cell to cell' }),
  onionOpacity: z.number().min(0).max(1).meta({ title: 'Opacity', step: 0.05, precision: 2, description: 'How opaque the nearest ghosts are, as a share of what their style draws' }),
  onionFade: z.number().min(0).max(1).meta({ title: 'Fade', step: 0.05, precision: 2, description: 'How much the farthest ghosts fade from the nearest: 0 keeps every ghost as opaque, 1 fades the farthest away' }),
  onionFalloff: z.enum(Object.keys(FALLOFF_CURVES)).meta({ title: 'Falloff', description: 'The curve opacity and colour follow from the nearest ghost to the farthest, as Blender\'s proportional editing falloffs', descriptions: ONION_FALLOFFS }),
  onionColourFade: z.number().min(0).max(1).meta({ title: 'Colour Fade', step: 0.05, precision: 2, description: 'How far the farthest ghosts\' colour goes toward Colour Toward: 0 keeps each side\'s colour' }),
  onionColourTo: z.enum(['neutral', 'blend']).meta({ title: 'Colour Toward', description: 'What the colour fades toward with distance', descriptions: { neutral: 'A neutral grey', blend: 'The past and future colours mixed, so both sides meet' }, names: { neutral: 'Neutral', blend: 'Each Other' } }),
  onionBlend: z.enum(['normal', 'add', 'multiply']).meta({ title: 'Blend', description: 'How the ghosts mix with what is behind them', descriptions: { normal: 'Drawn over the scene', add: 'Light added: glows on dark scenes', multiply: 'Darkens what is behind, as ink: reads on light scenes' } }),
});
// (the settings shading takes, by its names)
export const ONION_SHADING = { onionLit: 'lit', onionBlueprintCell: 'blueprintCell', onionBlueprintLine: 'blueprintLine', onionOpacity: 'opacity', onionFade: 'fade', onionFalloff: 'falloff', onionColourFade: 'colourFade', onionColourTo: 'colourTo', onionBlend: 'blend' };
const DEFAULTS = { bodyParts: false, bodyClay: false, bodySkin: false, bodyHair: false, bodyShapes: false, bodyGap: false, bodyModel: false, text: true, stats: false, traversals: false, trajectory: true, hints: true, offers: true, mesh: true, skeleton: false, contacts: false, intersections: false, collidersBehind: false, nodes: true, composition: false, weights: false, selection: false, onion: false,
  compositionChain: false, compositionReach: 4, compositionFalloff: 'smooth', onionGhosts: true, onionBefore: 4, onionAfter: 4, onionEvery: 0.25, onionSnap: true, onionStyle: 'character', onionLit: false, onionBlueprintCell: 0.08, onionBlueprintLine: 0.006, onionSheet: 'grid', onionSheetCell: 150, onionSheetStyle: 'flat', onionAlignRoot: true,
  onionCurves: true, onionCurvesOf: 'active', onionCurvesCount: 3, onionCurveStyle: 'tube', onionCurveColour: 'curve', onionCurveWidth: 0.012, onionCurveDash: 2, onionCurveThin: 0.6, onionCurveTool: 'point', onionOpacity: 1, onionFade: 0.75, onionFalloff: 'smooth', onionColourFade: 0.35, onionColourTo: 'neutral', onionBlend: 'normal' };
// (only choices that differ from the defaults are kept; Layer Aims became Node Overlays)
const stored = () => { const kept = prefJson(STORE); delete kept.aims; delete kept.show; delete kept.onionSpacing; if (kept.onionCurvesOf === 'components') kept.onionCurvesOf = 'channels';
  // (Proportional Size was a rope's reach along the path)
  if (kept.onionCurveRadius != null) Object.assign(kept, { onionCurveTime: kept.onionCurveRadius, onionCurveAlongPath: true });
  delete kept.onionCurveRadius; delete kept.onionCurveProportional;
  // (how far an edit reaches moved to the tool settings: tool-settings.js reads them from here once)
  for (const k of ['onionCurveSpace', 'onionCurveConnected', 'onionCurveTime', 'onionCurveAlongPath', 'onionCurveFalloff']) delete kept[k];
  return kept; };
const changed = () => Object.fromEntries(Object.entries(overlays).filter(([k, v]) => v !== DEFAULTS[k]));
// Overlays show or hide as a whole per workspace, as Blender keeps them per 3D Viewport: Play starts with them off
const HIDDEN_IN = new Set(['play']);
const kept = { ...DEFAULTS, shownIn: {}, ...stored() };
Object.defineProperty(kept, 'show', {
  get() { return this.shownIn[ui.workspace] ?? !HIDDEN_IN.has(ui.workspace); },
  set(show) { this.shownIn = { ...this.shownIn, [ui.workspace]: show }; },
});
// (Colliders is the Body node's eye: one state with the Node Editor's, never kept here)
Object.defineProperty(kept, 'colliders', { get: () => hasEye(playing.character, 'body') });
export const overlays = reactive(kept);
export const shown = (id) => overlays[id] && (overlays.show || OVERLAYS.find((o) => o.id === id)?.always);

// The mesh and the skeleton are the rig's one Show choice; hiding both is not offered, so hiding one shows the other.
export function setOverlay(id, show) {
  if (id === 'colliders') { setEyes(playing.character, [{ node: 'body', keys: [] }], show); if (show) overlays.nodes = true; return; }
  overlays[id] = show;
  if (id === 'mesh' && !show) overlays.skeleton = true;
  if (id === 'skeleton' && !show) overlays.mesh = true;
}


// The followed Character's feet, by their contact order, and the theme's colours for each side.
const FEET = [['RightAnkle', '--right'], ['RightToe', '--right'], ['LeftAnkle', '--left'], ['LeftToe', '--left']];
const CONTACT = { radius: 0.07, lift: 0.01, least: 0.05 };
function contactMarks({ scene: s, followed, world }) {
  const B = window.BABYLON, css = getComputedStyle(document.documentElement);
  const discs = FEET.map(([joint, token]) => {
    const disc = B.MeshBuilder.CreateDisc(`contact ${joint}`, { radius: CONTACT.radius, tessellation: 24 }, s), m = new B.StandardMaterial(`contact ${joint}`, s);
    Object.assign(m, { emissiveColor: B.Color3.FromHexString(css.getPropertyValue(token).trim()), disableLighting: true, backFaceCulling: false });
    Object.assign(disc, { material: m, isPickable: false, layerMask: 1 }); disc.rotation.x = Math.PI / 2;
    return { disc, name: joint };
  });
  return (on) => {
    const frame = frameOf(followed());
    discs.forEach(({ disc, name }) => {
      const held = frame?.contact[name] ?? 0, j = frame?.joints[boneNamed(frame.skeleton, name)];
      disc.isVisible = on && !!j && held > CONTACT.least;
      if (!disc.isVisible) return;
      disc.position.set(j[0], (world().ground(j[0], j[2]) ?? j[1]) + CONTACT.lift, j[2]); disc.material.alpha = held;
    });
  };
}

// The overlays of Aya's own on an instance (viewport/instances.js): the contacts and intersections of the Character it follows
export function startOverlays(view) {
  const contacts = contactMarks(view), fail = getComputedStyle(document.documentElement).getPropertyValue('--fail').trim();
  const through = intersectionMarks(view, window.BABYLON.Color3.FromHexString(fail.slice(0, 7)));
  view.scene.onBeforeRenderObservable.add(() => {
    contacts(!!shown('contacts'));
    through(!!shown('intersections'));
  });
}
watch(overlays, () => setPref(STORE, changed()), { immediate: true });
