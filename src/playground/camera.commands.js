// Play's follow camera as commands: a Camera preset linked as the project's (undo walks it back), the player's zoom (kept
// on this device, as the wheel and a pinch keep it), and what the camera does now.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { presetLink } from '@/motion/preset-library.js';
import { Camera, CAMERA_PRESETS, LOOKS, PIVOTS, PLAYER_VIEWS, STRATEGIES, playCameraId } from '@/motion/camera.js';
import { sceneReady } from '../viewport/view.js';
import { cameraState, zoomTo } from './camera.js';

const list = (o) => Object.entries(o).map(([k, v]) => `${k} (${v})`).join('; ');
defineTopic({ name: 'camera', describe: "Play's follow camera: its distance and zoom, its collision probe, and how it handles what stands between it and the character",
  doc: `The project's first Camera (cameras["play"] once a preset is applied) sets it; without one Play uses the Default preset. Presets: ${Object.entries(CAMERA_PRESETS).map(([id, p]) => `${id} (${p.name})`).join(', ')}. Occlusion strategies: ${list(STRATEGIES)}. Occluder looks: ${list(LOOKS)}. The camera keeps its probe out of solids at once, coming in along its arm or rising over a top, no closer than Closest unless nothing else frees it. A view blocked for less than Minimum Occlusion moves nothing; obstacles thinner than Thin Obstacles are ignored. The wheel and a pinch zoom (camera.zoom), within Zoom In and Zoom Out; camera.status reads what it does now.` });

const Preset = z.enum(Object.keys(CAMERA_PRESETS)).meta({ description: 'The preset', descriptions: Object.fromEntries(Object.entries(CAMERA_PRESETS).map(([k, p]) => [k, p.name])) });

defineCommand({
  name: 'camera.preset_apply', label: 'Apply Camera Preset', effect: 'edit',
  describe: "Follow the character with a Camera preset: Default, Classic Spring Arm, Blueprint, Cinematic or No Occlusion Handling; applied again, it resets the project's Camera to it",
  doc: "The project links the preset as its Camera, so the preset's later changes reach it; a setting changed in the Properties editor is kept as an override. Default sees through what stands between, coming in no closer than 70% of the distance and only to keep out of solids; Classic Spring Arm pulls in front of it with damping; Blueprint draws it as a blueprint; Cinematic eases slowly; No Occlusion Handling still follows but ignores what stands between (the Free view, view3d.camera_set, stops following).",
  input: z.object({ preset: Preset }),
  confirm: ({ doc }) => (Object.keys(doc.stored.cameras?.[playCameraId(doc.data)]?.override ?? {}).length ? 'Reset the Camera settings changed in this project?' : ''),
  run: ({ doc }, { preset }) => {
    const id = playCameraId(doc.data);
    doc.set(['cameras', id], presetLink(Camera, id, preset));
    return `cameras["${id}"]`;
  },
});

defineCommand({
  name: 'camera.players_view', label: 'Players View', effect: 'edit',
  describe: 'How Play shows two or more players: one shared camera framing them all, or split screen side by side or one over the other',
  doc: "Kept as the project Camera's Players setting (an override of its preset). The shared camera frames every player, standing back as far as Zoom Out allows; in split screen each player's follow camera follows the Camera's settings.",
  input: z.object({ view: z.enum(Object.keys(PLAYER_VIEWS)).meta({ description: 'The view', descriptions: PLAYER_VIEWS }) }),
  run: ({ doc }, { view }) => setCamera(doc, 'players', view),
});

// a setting of the project's Camera, kept as an override of its preset
function setCamera(doc, key, value) {
  const id = playCameraId(doc.data);
  if (!doc.get(['cameras', id])) doc.set(['cameras', id], presetLink(Camera, id, 'default'));
  doc.set(['cameras', id, key], value);
  return `cameras["${id}"].${key}`;
}
defineCommand({
  name: 'camera.pivot_set', label: 'Camera Pivot', effect: 'edit',
  describe: 'What the follow camera turns and zooms about: the head, the torso, the whole body, or a height over the ground',
  input: z.object({ pivot: z.enum(Object.keys(PIVOTS)).meta({ description: 'The pivot', descriptions: PIVOTS }) }),
  run: ({ doc }, { pivot }) => setCamera(doc, 'pivot', pivot),
});

defineCommand({
  name: 'camera.zoom', label: 'Zoom Camera', effect: 'view',
  describe: "Set the follow camera's nominal distance, as the wheel or a pinch does; kept on this device",
  input: z.object({ distance: z.number().positive().meta({ description: 'm from the pivot, within the Camera\'s zoom range' }) }), poll: sceneReady,
  run: (_, { distance }) => { zoomTo(distance); return cameraState().nominal; },
});

defineCommand({
  name: 'camera.status', label: 'Camera Status', effect: 'read',
  describe: 'What the follow camera does now: its nominal and actual distance (m), how far it rose (rad), and how long the view has been blocked (s)',
  input: z.object({}), poll: sceneReady,
  run: () => { const s = cameraState(); return s && { nominal: s.nominal, distance: s.distance, rise: s.rise, blocked: s.blocked, hidden: s.hidden, seeingThrough: s.between }; },
});
