// The 3D Viewport's commands: its camera, overlays and playback. They
// change what is shown and played, never the document, so undo leaves them alone.
import { changesTo } from '../core/doc.js';
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { setPlaying } from './clock.js';
import { playOrPause, resume, timeline } from '@/timeline/live.js';
import { OVERLAYS, overlays, setOverlay, CompositionChain, OnionSkins } from './overlays.js';
import { weights } from './composition.js';
import { addModal, pointer } from '@/ui/input/events.js';
import { frameCharacter, nextView, placeLocked, setView } from './camera.js';
import { free, panBy, turnOf, zoom } from './free-view.js';
import { AXES, isOrtho, navCamera, navigating as navigable, orbitDrag, orbitStep, panStep, rollStep, setOrtho, viewAxis } from './navigation.js';
import { refocus } from '@/clips/clip-focus.js';
import { sheetOf, sheetOrbit, toggleSheet, panSheet, zoomSheet } from './sprite-sheet.js';
import { viewHere } from '../viewport/instances.js';
import { WORLDS } from './panels.js';
import { CAMERAS, choose, sceneReady } from '../viewport/view.js';
import { areaId, layout, setAreaSetting } from '@/ui/screen/screen.js';
import { SHOWS } from './shows.js';
import { labViews } from '@/geometry/lab-view.js';
import { run } from '@/aya.js';

defineCommand({
  name: 'view3d.shows_set', label: 'Viewport Shows', describe: "What a 3D Viewport shows: Play, the scene the Characters play in (one area at a time), or Clip, the Clip editor's Clip or the Library's asset played on a copy of the Character in a scene and runtime of its own",
  effect: 'view', input: z.object({ shows: z.enum(Object.keys(SHOWS)), area: z.string().optional().meta({ description: 'An area id; the area under the pointer when left out' }) }), poll: () => !!layout.value,
  run: (_, { shows, area }) => setAreaSetting(areaId(area), 'shows', shows),
});

const Show = z.boolean().optional().meta({ description: 'true shows, false hides; left out, it toggles' });

defineCommand({
  name: 'view3d.view_selected', label: 'Frame Character', describe: 'Bring the camera back behind the character, at the Camera\'s distance and first tilt; in the Free view, turn it to the character from where it is', effect: 'view',
  input: z.object({}), poll: () => !!viewHere(), run: () => { const view = viewHere(); return view.play ? frameCharacter() : view.frame ? view.frame() : refocus(); },
});

defineCommand({
  name: 'view3d.camera_set', label: 'Set Camera', describe: 'Show the scene from one of the stage\'s cameras', effect: 'view',
  doc: 'follow: behind the character, turning round behind it as it moves, as the project\'s Camera keeps it (the wheel or a pinch zooms). free: the camera stops following and navigates as Blender\'s viewport (middle mouse orbits, Shift pans, Ctrl or the wheel zooms; on touch one finger orbits, two pan and pinch); switched back, it eases into the follow view. first: at the character\'s eyes, the mouse looks (the wheel sets the field of view). top: from above, turned with the character\'s heading (the wheel sets the height).',
  input: z.object({ mode: z.enum(CAMERAS.map((c) => c.mode)) }), poll: sceneReady, run: (_, { mode }) => setView(mode),
});

defineCommand({
  name: 'view3d.view_lock', label: 'Lock to Character', describe: 'Keep the Free view moving with the character, its angle and distance held, as Blender\'s View Lock to Object', effect: 'view',
  input: z.object({
    lock: z.boolean().optional().meta({ description: 'true locks, false frees; left out, it toggles' }),
    view: z.object({
      around: z.number().meta({ unit: 'deg', description: 'deg round the character from behind it, to its right first' }),
      tilt: z.number().min(1).max(179).default(78).meta({ unit: 'deg', description: 'deg from looking straight down' }),
      distance: z.number().positive().default(2.4).meta({ unit: 'm', description: 'm from the point looked at' }),
      height: z.number().default(1.3).meta({ unit: 'm', description: 'm of the point looked at over its ground' }),
    }).optional().meta({ description: 'Where to place the locked view from the character as it stands now; left out, it stays where it is' }),
  }),
  poll: sceneReady,
  run: (_, { lock, view }) => {
    free.lock = lock ?? (view ? true : !free.lock);
    if (free.lock && !free.on) setView('free');
    if (free.lock && view) placeLocked({ around: (view.around * Math.PI) / 180, tilt: (view.tilt * Math.PI) / 180, distance: view.distance, height: view.height });
    return free.lock;
  },
});

defineCommand({
  name: 'view3d.camera_cycle', label: 'Next Camera', describe: 'Show the scene from the next camera: follow, free, first person, top', effect: 'view',
  input: z.object({}), poll: sceneReady, run: nextView,
});

defineCommand({
  name: 'view3d.sprite_sheet', label: 'Sprite Sheet', describe: 'Lay the onion skins out as a sprite sheet on white, the frame shown in the centre cell; toggled again, everything glides back', effect: 'view',
  doc: 'While it shows, middle mouse turns every frame about its own cell as if the camera orbited it, Shift pans the sheet and moves the playhead a cell at a time, the wheel sets the cell size. Its layout, cell size, style and Align Root are in the Onion Skins panel.',
  input: z.object({ show: Show }), poll: () => !!viewHere(), run: (_, { show }) => toggleSheet(viewHere(), show ?? !sheetOf(viewHere()).on),
});

// The Free view's navigation, as Blender's: a drag of the button that started it (Release confirms), a trackpad's own
// deltas, or a value run as is; on the Sprite Sheet, its own
// (on the instance under the pointer: Play's in its Free view, a Clip viewport's always)
const sheeting = () => sheetOf(viewHere()).on, cam = () => viewHere().scene.activeCamera;
const navigating = () => navigable() || sheeting();
const orbitView = (alpha, beta) => (sheeting() ? orbitDrag(sheetOrbit(viewHere()), alpha, beta) : orbitDrag(cam(), alpha, beta));
const panView = (dx, dy) => (sheeting() ? panSheet(viewHere(), dx, dy) : panBy(cam(), dx, dy));
const zoomView = (steps) => (sheeting() ? zoomSheet(steps) : zoom(cam(), steps));
function drag(event, by) {
  if (event?.type === 'TRACKPADPAN') return by(event.dx, event.dy);
  let last = { x: pointer.x, y: pointer.y };
  const button = event?.type ?? 'MIDDLEMOUSE';
  const stop = addModal({
    hints: [{ keys: 'Release', label: 'Confirm' }],
    handle(e) {
      if (e.type === 'MOUSEMOVE') { by(pointer.x - last.x, pointer.y - last.y); last = { x: pointer.x, y: pointer.y }; return true; }
      if ((e.type === button && e.value === 'RELEASE') || e.type === 'ESC') { stop(); return true; }
      return false;
    },
  });
}
defineCommand({
  name: 'view3d.rotate', label: 'Orbit View', describe: 'Turn the Free view about its target; on the Sprite Sheet, every frame about its own cell', effect: 'view',
  input: z.object({ alpha: z.number().default(0).meta({ description: 'rad round the vertical' }), beta: z.number().default(0).meta({ description: 'rad of tilt' }) }),
  poll: navigating, run: (_, { alpha, beta }) => orbitView(alpha, beta), invoke: (_, __, event) => drag(event, (dx, dy) => orbitView(...turnOf(dx, dy))),
});
defineCommand({
  name: 'view3d.move', label: 'Pan View', describe: 'Move the Free view across the screen by px, the scene following; on the Sprite Sheet, the playhead a cell at a time', effect: 'view',
  input: z.object({ dx: z.number().default(0), dy: z.number().default(0) }),
  poll: navigating, run: (_, { dx, dy }) => panView(dx, dy),
  invoke: (_, __, event) => drag(event, (dx, dy) => (event?.type === 'TRACKPADPAN' ? panView(-dx, -dy) : panView(dx, dy))),
});
// (px of a pinch a zoom step takes; steps a px of Ctrl drag zooms)
const PINCH = 100, DOLLY = 0.01;
defineCommand({
  name: 'view3d.zoom', label: 'Zoom View', describe: 'Zoom the Free view in (above 0) or out (below 0) by steps; on the Sprite Sheet, the cell size', effect: 'view',
  input: z.object({ delta: z.number() }), poll: navigating,
  run: (_, { delta }) => zoomView(delta),
  invoke: (_, { delta }, event) => {
    if (delta !== undefined) return zoomView(delta);
    if (event?.type === 'TRACKPADZOOM') return zoomView(event.dy / PINCH);
    if (event?.type === 'TRACKPADPAN') return zoomView(-event.dy / PINCH);
    drag(event, (_dx, dy) => zoomView(-dy * DOLLY));
  },
});

// Blender's numpad views: each on the view under the pointer, Play's leaving its follow camera for the Free view
const Degrees = (description) => z.number().default(15).meta({ description });
const onView = (fn) => (...args) => { const cam = navCamera(); if (cam) fn(cam, ...args); };
defineCommand({
  name: 'view3d.view_axis', label: 'View Axis', describe: 'Look at the scene from the front, back, a side, the top or the bottom, orthographic with Auto Perspective', effect: 'view',
  input: z.object({ type: z.enum(Object.keys(AXES)) }), poll: () => !!viewHere(), run: onView((cam, _, { type }) => viewAxis(cam, type)),
});
defineCommand({
  name: 'view3d.view_persportho', label: 'Perspective/Orthographic', describe: 'Switch the view between perspective and orthographic', effect: 'view',
  input: z.object({}), poll: () => !!viewHere(), run: onView((cam) => setOrtho(cam, !isOrtho(cam))),
});
defineCommand({
  name: 'view3d.view_orbit', label: 'Orbit View', describe: 'Turn the view a step round its target: left, right, up, down, or to the opposite side', effect: 'view',
  input: z.object({ type: z.enum(['left', 'right', 'up', 'down', 'opposite']), angle: Degrees('Degrees a step turns') }), poll: () => !!viewHere(),
  run: onView((cam, _, { type, angle }) => orbitStep(cam, type, (angle * Math.PI) / 180)),
});
defineCommand({
  name: 'view3d.view_pan', label: 'Pan View', describe: 'Move the view a step across the screen: left, right, up or down', effect: 'view',
  input: z.object({ type: z.enum(['left', 'right', 'up', 'down']) }), poll: () => !!viewHere(), run: onView((cam, _, { type }) => panStep(cam, type)),
});
defineCommand({
  name: 'view3d.view_roll', label: 'Roll View', describe: 'Turn the view about its own direction, clockwise above 0', effect: 'view',
  input: z.object({ angle: Degrees('Degrees it turns') }), poll: () => !!viewHere(), run: onView((cam, _, { angle }) => rollStep(cam, (angle * Math.PI) / 180)),
});

defineCommand({
  name: 'view3d.overlay_toggle', label: 'Toggle Overlay', describe: 'Show or hide one of the 3D Viewport\'s overlays, or all of them at once', effect: 'view',
  doc: `overlay show turns every overlay off or on together, keeping each one's own setting. The overlays: ${OVERLAYS.map((o) => `${o.id} (${o.describe})`).join('; ')}.`,
  input: z.object({ overlay: z.enum(['show', ...OVERLAYS.map((o) => o.id)]), show: Show }),
  run: (_, { overlay, show }) => setOverlay(overlay, show ?? !overlays[overlay]),
});

defineCommand({
  name: 'view3d.composition_chain', label: 'Pose Composition Chain', describe: "Set how the Pose Composition overlay counts a joint's parents: on or off, their reach and its falloff", effect: 'view',
  input: changesTo(CompositionChain), run: (_, settings) => Object.assign(overlays, settings),
});

defineCommand({
  name: 'view3d.onion_skins', label: 'Onion Skins', describe: 'Set the Onion Skins overlay: how many ghosts before and after the frame shown, how many seconds apart, snapped to those steps or not, how they are drawn, and how they fade and blend with distance', effect: 'view',
  input: changesTo(OnionSkins), run: (_, settings) => Object.assign(overlays, settings),
});

defineCommand({
  name: 'view3d.bone_weights', label: 'Bone Weights Bone', describe: "Show the Bone Weights overlay for a bone of the Character's meshes, kept until Esc lets hovering pick again; empty follows the pointer", effect: 'view',
  input: z.object({ bone: z.string().meta({ description: "A bone of the followed Character's meshes by name, as the overlay lists them" }) }),
  run: (_, { bone }) => { if (bone && !weights.names.includes(bone)) throw new Error(`no bone ${bone}`); Object.assign(weights, { bone, pinned: !!bone }); setOverlay('weights', true); },
});

defineCommand({
  name: 'screen.animation_play', label: 'Play Animation', effect: 'view',
  describe: 'Pause live play, or play back what the Timeline keeps from the playhead; moving the character goes on live from the moment shown',
  doc: 'It plays the open Recording, or the history kept, without starting live play or a fork: the player moving does that. play: true goes on live at once.',
  input: z.object({ play: Show.meta({ description: 'true plays, false pauses; left out, it toggles' }) }), poll: () => labViews.size > 0 || sceneReady(),
  // (where a 3D Viewport shows the Cloth Lab, the Lab's)
  run: (_, { play }) => (labViews.size ? run('lab.play', { on: play }) : play === undefined ? playOrPause() : play ? resume() : setPlaying(false)),
});

const ids = (options) => options.map(([id]) => id);
defineCommand({
  name: 'scene.world_set', label: 'Set World', describe: 'Play in another world; the Timeline starts over in it', effect: 'view',
  input: z.object({ world: z.enum(ids(WORLDS)) }), poll: sceneReady, dismissable: true,
  confirm: () => timeline.frames > 0 && 'Another world clears the Timeline: its history and forks start over', run: (_, { world }) => choose('world', world),
});
