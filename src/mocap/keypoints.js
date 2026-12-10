// Each mocap engine's keypoints named once, and the maps from each to the shared layouts: hand 21, face 68 (iBUG) and
// the body's joints by name. Left and right are the person's own.
const pair = (name) => [`left_${name}`, `right_${name}`];
const run = (name, n) => Array.from({ length: n }, (_, k) => `${name}_${k}`);
const within = (part, names) => names.map((n) => `${part}.${n}`);

export const HAND21 = ['wrist', 'thumb_cmc', 'thumb_mcp', 'thumb_ip', 'thumb_tip', ...['index', 'middle', 'ring', 'pinky'].flatMap((f) => ['mcp', 'pip', 'dip', 'tip'].map((j) => `${f}_${j}`))];
export const FACE68 = [...run('jaw', 17), ...run('right_brow', 5), ...run('left_brow', 5), ...run('nose_bridge', 4), ...run('nose_base', 5),
  ...run('right_eye', 6), ...run('left_eye', 6), ...run('outer_lip', 12), ...run('inner_lip', 8)];
export const COCO17 = ['nose', ...pair('eye'), ...pair('ear'), ...pair('shoulder'), ...pair('elbow'), ...pair('wrist'), ...pair('hip'), ...pair('knee'), ...pair('ankle')];
export const HALPE26 = [...COCO17, 'head', 'neck', 'hip', ...pair('big_toe'), ...pair('small_toe'), ...pair('heel')];
export const WHOLEBODY133 = [...COCO17, 'left_big_toe', 'left_small_toe', 'left_heel', 'right_big_toe', 'right_small_toe', 'right_heel',
  ...within('face', FACE68), ...within('left_hand', HAND21), ...within('right_hand', HAND21)];
export const MP_BODY33 = ['nose', 'left_eye_inner', 'left_eye', 'left_eye_outer', 'right_eye_inner', 'right_eye', 'right_eye_outer', ...pair('ear'),
  'mouth_left', 'mouth_right', ...pair('shoulder'), ...pair('elbow'), ...pair('wrist'), ...pair('pinky'), ...pair('index'), ...pair('thumb'),
  ...pair('hip'), ...pair('knee'), ...pair('ankle'), ...pair('heel'), ...pair('foot_index')];
// (RTMPose face6's 106, as LaPa numbers them: contour, brows (upper then lower edge), nose, eyes, lips, pupils)
export const FACE106 = [...run('contour', 33), ...run('right_brow', 9), ...run('left_brow', 9), ...run('nose_bridge', 4), ...run('nose_base', 11),
  ...run('right_eye', 8), 'right_eye_centre', ...run('left_eye', 8), 'left_eye_centre', ...run('outer_lip', 12), ...run('inner_lip', 8), 'right_pupil', 'left_pupil'];
// (MediaPipe's face mesh: 468 points numbered by the mesh, then each iris's centre and four round it)
export const MP_FACE478 = [...run('mesh', 468), 'right_iris', ...run('right_iris', 4), 'left_iris', ...run('left_iris', 4)];

export const LAYOUTS = { hand21: HAND21, face68: FACE68, face106: FACE106, coco17: COCO17, halpe26: HALPE26, wholebody133: WHOLEBODY133, mp_body33: MP_BODY33, mp_face478: MP_FACE478 };

const offset = (from, n) => Array.from({ length: n }, (_, k) => from + k);
const indexIn = (layout, names) => names.map((n) => LAYOUTS[layout].indexOf(n));
// Where each shared layout's points are in an engine's: an index, or two whose middle it is.
// (MediaPipe's jaw points follow the mesh's outline, so they lie near the 68's jaw rather than on it; face6's eyes have 8
// points each, so 8 eyelid points of the 68 lie between two of them, inverted from MMPose's face6 training map)
export const SHARED = {
  mp_face478: {
    face68: [127, 234, 93, 132, 58, 172, 150, 176, 152, 400, 379, 397, 288, 361, 323, 454, 356, 70, 63, 105, 66, 107, 336, 296, 334, 293, 300,
      168, 197, 5, 4, 98, 97, 2, 326, 327, 33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380,
      61, 39, 37, 0, 267, 269, 291, 405, 314, 17, 84, 181, 78, 82, 13, 312, 308, 317, 14, 87],
    irises: indexIn('mp_face478', ['right_iris', 'left_iris']),
  },
  face106: {
    face68: [...offset(0, 17).map((k) => 2 * k), ...offset(33, 5), ...offset(42, 5), ...offset(51, 4), ...offset(58, 5),
      66, [67, 68], [68, 69], 70, [71, 72], [72, 73], 75, [76, 77], [77, 78], 79, [80, 81], [81, 82], ...offset(84, 20)],
    irises: indexIn('face106', ['right_pupil', 'left_pupil']),
  },
  wholebody133: { face68: offset(23, 68), left_hand21: offset(91, 21), right_hand21: offset(112, 21) },
};
// the face's points a contact reads, by name, in each face layout (an index, or two whose middle it is)
export const FACE_POINTS = {
  mp_face478: { RightEye: 468, LeftEye: 473, RightBrow: 105, LeftBrow: 334, MouthTop: 13, MouthBottom: 14, Chin: 152, RightCheek: 50, LeftCheek: 280 },
  face106: { RightEye: 104, LeftEye: 105, RightBrow: 35, LeftBrow: 44, MouthTop: 98, MouthBottom: 102, Chin: 16, RightCheek: [4, 58], LeftCheek: [28, 62] },
  face68: { RightEye: [36, 39], LeftEye: [42, 45], RightBrow: 19, LeftBrow: 24, MouthTop: 62, MouthBottom: 66, Chin: 8, RightCheek: [2, 31], LeftCheek: [14, 35] },
};
// a layout's body joints by name (those it has), its index for each
export const jointsOf = (layout) => Object.fromEntries(LAYOUTS[layout].map((n, k) => [n, k]).filter(([n]) => !n.includes('.') && !/_\d+$/.test(n)));

// points (or scores) read through a map: each entry an index, or the middle of two
const mix = (a, b) => (Array.isArray(a) ? a.map((v, c) => (v + b[c]) / 2) : (a + b) / 2);
export const through = (points, map) => map.map((m) => (Array.isArray(m) ? mix(points[m[0]], points[m[1]]) : points[m]));
