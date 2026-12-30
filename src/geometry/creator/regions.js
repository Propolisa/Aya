import { CONTROLS } from '../aya/controls.js';

// The parts of a body the creator edits, as a person would name them: which of Aya's controls each has, which of its shapes are of
// it (so a click on the body finds it), where the view looks at it from, and what a drag on it does, across and up.
/** the kinds of parts, as the panel sorts them */
export const KINDS = { Body: ['build', 'torso', 'arms', 'legs', 'muscles'], Face: ['head', 'eyes', 'nose', 'mouth', 'cheeks', 'jaw', 'ears', 'expression'], Look: ['skin', 'hair', 'teeth', 'shirt'] };
export const REGIONS = {
  skin: { name: 'Skin', hint: 'Tone, freckles, pores and shine', controls: [], shapes: /$^/, look: 'face' },
  hair: { name: 'Hair', hint: 'Cut, colour and shine; brows, lashes and beard', controls: [], shapes: /$^/, look: 'face', close: 0.8 },
  teeth: { name: 'Teeth', hint: 'Shape, shade and gums', controls: [], shapes: /Teeth/, look: 'face', close: 0.26, lower: 0.062 },
  expression: { name: 'Expression', hint: 'Move the face: nothing of the body changes', controls: [], shapes: /$^/, look: 'face' },
  shirt: { name: 'Undershirt', hint: 'Its cut and colour', controls: [], shapes: /$^/, look: 'body' },
  muscles: { name: 'Muscles', hint: 'How its muscles show, at ease and at work', controls: [], shapes: /$^/, look: 'body' },
  build: { name: 'Build', hint: 'Muscle, weight and frame', controls: ['muscle', 'weight', 'limbs', 'shoulders', 'hips'], more: ['back', 'definition'], shapes: /$^/, look: 'body', drag: ['weight', 'muscle'] },
  head: { name: 'Head', hint: 'Age, size and shape of the head', controls: ['youth', 'strength', 'face', 'forehead', 'head'], more: ['brow', 'femaleA', 'maleB'], shapes: /Cranium|Wedge|Brow/, look: 'face', drag: ['face', 'forehead'] },
  eyes: { name: 'Eyes', hint: 'Size, spacing and depth', controls: ['eyes', 'apart', 'eyeHeight', 'deepSet'], more: ['brow'], shapes: /Eye|Socket|Cornea/, look: 'face', close: 0.38, lower: 0.004, drag: ['apart', 'eyeHeight'] },
  nose: { name: 'Nose', hint: 'Length, width and tip', controls: ['nose', 'noseLength', 'noseWidth', 'noseLift'], shapes: /Nose|Nostril/, look: 'face', close: 0.38, lower: 0.03, turn: 0.6, drag: ['noseWidth', 'noseLift'] },
  mouth: { name: 'Mouth', hint: 'Lips and where they sit', controls: ['mouth', 'lips', 'pout', 'mouthHeight'], shapes: /Lip|Mouth|Philtrum|Tongue/, look: 'face', close: 0.38, lower: 0.055, drag: ['mouth', 'mouthHeight'] },
  cheeks: { name: 'Cheeks', hint: 'Cheekbones and fullness', controls: ['cheekbones', 'cheeks'], shapes: /Cheek/, look: 'face', close: 0.5, turn: 0.6, drag: ['cheeks', 'cheekbones'] },
  jaw: { name: 'Jaw', hint: 'Jaw and chin', controls: ['jaw', 'chin'], shapes: /Jaw|Chin|Barrel/, look: 'face', close: 0.5, lower: 0.055, drag: ['jaw', 'chin'] },
  ears: { name: 'Ears', hint: 'Size, height and stand', controls: ['ears', 'earsOut', 'earsUp'], shapes: /^(Left |Right )?Ear/, look: 'face', close: 0.55, turn: 0.9, drag: ['earsOut', 'earsUp'] },
  torso: { name: 'Torso', hint: 'Chest, waist and belly, their muscle and fat', controls: ['chest', 'bust', 'waist', 'belly', 'glutes', 'muscleChest', 'muscleBack', 'fatChest', 'fatBelly', 'fatHips'], more: ['shoulders', 'neck', 'muscleNeck', 'larynx', 'hips', 'back', 'fatNeck'], shapes: /Chest|Ribs|Sternum|Pectoral|Breast|Abdomen|Belly|Pelvis|Glute|Trapezius|Latissimus|Blade|Back|Neck|mastoid|Splenius|Scalene|Larynx/, look: 'body', drag: ['waist', 'chest'] },
  arms: { name: 'Arms', hint: 'Arms and hands, their muscle and fat', controls: ['arms', 'hands', 'fingers', 'muscleShoulders', 'muscleArms', 'fatArms'], more: ['limbs'], shapes: /Deltoid|Biceps|Triceps|Upper Arm|Forearm|Radius|Ulna|Palm|Thumb|Finger|Index|Middle|Ring|Pinky/, look: 'body', drag: ['arms', 'hands'] },
  legs: { name: 'Legs', hint: 'Thighs, calves and feet, their muscle and fat', controls: ['legs', 'calves', 'feet', 'muscleThighs', 'fatThighs', 'muscleCalves', 'fatCalves'], more: ['limbs'], shapes: /Thigh|Quadriceps|Hamstrings|Knee|Shin|Calf|Foot|Instep|Heel|Toe/, look: 'body', drag: ['legs', 'calves'] },
};
// what a control's pictures look at: how far along the trunk (head to hips), an arm (neck to wrist) or a leg (hip to ankle), how much of the figure's height shows, and from how far round
export const NEAR = {
  shoulders: ['trunk', 0.3, 0.42], chest: ['trunk', 0.45, 0.32, 0.8], bust: ['trunk', 0.45, 0.32, 0.8], muscleChest: ['trunk', 0.42, 0.32, 0.4], fatChest: ['trunk', 0.42, 0.32, 0.8], muscleBack: ['trunk', 0.45, 0.42, 2.7], back: ['trunk', 0.55, 0.45, 2.7], fatNeck: ['trunk', 0, 0.22, 0.5], neck: ['trunk', 0, 0.22, 0.5], muscleNeck: ['trunk', 0, 0.22, 0.7], larynx: ['trunk', 0, 0.18, 1],
  waist: ['trunk', 0.75, 0.36], belly: ['trunk', 0.8, 0.32, 0.9], fatBelly: ['trunk', 0.8, 0.32, 0.9], hips: ['trunk', 1, 0.38], fatHips: ['trunk', 1, 0.38], glutes: ['trunk', 1.05, 0.32, 2.1],
  arms: ['arm', 0.65, 0.42], muscleShoulders: ['arm', 0.3, 0.26], muscleArms: ['arm', 0.5, 0.28], fatArms: ['arm', 0.5, 0.28], hands: ['arm', 1.12, 0.17], fingers: ['arm', 1.14, 0.17],
  legs: ['leg', 0.5, 0.64], muscleThighs: ['leg', 0.3, 0.38], fatThighs: ['leg', 0.3, 0.38], calves: ['leg', 0.72, 0.36, 2.4], muscleCalves: ['leg', 0.72, 0.36, 2.4], fatCalves: ['leg', 0.72, 0.36, 2.4], feet: ['leg', 1.08, 0.28, 0.6],
};
/** the shapes a figure's plain top and shorts cover */
export const DRESSED = /Chest|Ribs|Sternum|Pectoral|Breast|Abdomen|Belly|Latissimus|Blade|Upper Back|Lower Back|Pelvis|Glute|Thigh|Quadriceps|Hamstrings/;
/** the part a shape is of */
export const regionOf = (shape) => Object.keys(REGIONS).find((k) => REGIONS[k].shapes.test(shape)) ?? 'build';
// what the ends of a control look like, in a word each
export const ENDS = {
  muscle: ['Soft', 'Strong'], definition: ['Smooth', 'Cut'], weight: ['Lean', 'Heavy'], limbs: ['Slender', 'Thick'], shoulders: ['Narrow', 'Broad'], chest: ['Slight', 'Deep'], bust: ['Flat', 'Full'], waist: ['Narrow', 'Wide'], belly: ['Flat', 'Round'], hips: ['Narrow', 'Wide'], glutes: ['Flat', 'Full'], back: ['Smooth', 'Defined'],
  arms: ['Slim', 'Thick'], hands: ['Small', 'Large'], fingers: ['Fine', 'Thick'], legs: ['Slim', 'Thick'], calves: ['Slim', 'Full'], feet: ['Small', 'Large'], head: ['Small', 'Large'], neck: ['Slim', 'Thick'], larynx: ['Flat', 'Sharp'],
  youth: ['Older', 'Younger'], strength: ['Delicate', 'Rugged'], face: ['Slim', 'Broad'], forehead: ['Sloped', 'Full'], brow: ['Smooth', 'Heavy'], eyes: ['Small', 'Large'], apart: ['Close', 'Wide'], eyeHeight: ['Low', 'High'], deepSet: ['Shallow', 'Deep'], cheekbones: ['Flat', 'Sharp'], cheeks: ['Hollow', 'Full'],
  nose: ['Flat', 'Strong'], noseLength: ['Short', 'Long'], noseWidth: ['Narrow', 'Wide'], noseLift: ['Down', 'Upturned'], mouth: ['Small', 'Wide'], mouthHeight: ['Low', 'High'], lips: ['Thin', 'Full'], pout: ['Flat', 'Pouting'], jaw: ['Slim', 'Square'], chin: ['Receding', 'Strong'], ears: ['Small', 'Large'], earsOut: ['Flat', 'Standing out'], earsUp: ['Low', 'High'], femaleA: ['None', 'Female A'], maleB: ['None', 'Male B'],
  ...Object.fromEntries(Object.entries(CONTROLS).flatMap(([key, { group }]) => (group === 'Muscle by Area' ? [[key, ['Soft', 'Strong']]] : group === 'Fat by Area' ? [[key, ['Lean', 'Heavy']]] : []))),
};
