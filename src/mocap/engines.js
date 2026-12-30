// The mocap engines and their models: MediaPipe's landmarkers (3D, one camera is enough) and RTMPose's (2D, placed in 3D
// from two or more calibrated cameras). Each model is fetched on first use from its source into the local model cache
// and served as /api/mocap/models/<name>; its licence is shown by name, linked.
const MM = 'https://download.openmmlab.com/mmpose/v1/projects';
const MMPOSE = { name: 'Apache 2.0', url: 'https://github.com/open-mmlab/mmpose/blob/main/LICENSE' };
const card = (file) => ({ name: 'Apache 2.0', url: `https://storage.googleapis.com/mediapipe-assets/${encodeURIComponent(file)}` });
// (an RTMPose model: its file in OpenMMLab's ONNX packages, the layout it answers in, its input [width, height] px)
const rtm = (label, project, file, layout, input = [192, 256]) => ({ engine: 'rtmpose', label, file, layout, input, url: `${MM}/${project}/onnx_sdk/${file}.zip`, licence: MMPOSE });
const v1 = (label, file, layout, input) => rtm(label, 'rtmposev1', file, layout, input);

export const MODELS = {
  'rtmdet-nano-person': v1('RTMDet nano person', 'rtmdet_nano_8xb32-100e_coco-obj365-person-05d8511e', 'box', [320, 320]),
  'rtmpose-t-body17': v1('RTMPose t, 17 points', 'rtmpose-t_simcc-body7_pt-body7_420e-256x192-026a1439_20230504', 'coco17'),
  'rtmpose-s-body17': v1('RTMPose s, 17 points', 'rtmpose-s_simcc-body7_pt-body7_420e-256x192-acd4a1ef_20230504', 'coco17'),
  'rtmpose-m-body17': v1('RTMPose m, 17 points', 'rtmpose-m_simcc-body7_pt-body7_420e-256x192-e48f03d0_20230504', 'coco17'),
  'rtmpose-l-body17': v1('RTMPose l, 17 points', 'rtmpose-l_simcc-body7_pt-body7_420e-256x192-4dba18fc_20230504', 'coco17'),
  'rtmpose-x-body17': v1('RTMPose x, 17 points', 'rtmpose-x_simcc-body7_pt-body7_700e-384x288-71d7b7e9_20230629', 'coco17', [288, 384]),
  'rtmpose-t-body26': v1('RTMPose t, 26 points with feet', 'rtmpose-t_simcc-body7_pt-body7-halpe26_700e-256x192-6020f8a6_20230605', 'halpe26'),
  'rtmpose-s-body26': v1('RTMPose s, 26 points with feet', 'rtmpose-s_simcc-body7_pt-body7-halpe26_700e-256x192-7f134165_20230605', 'halpe26'),
  'rtmpose-m-body26': v1('RTMPose m, 26 points with feet', 'rtmpose-m_simcc-body7_pt-body7-halpe26_700e-256x192-4d3e73dd_20230605', 'halpe26'),
  'rtmpose-l-body26': v1('RTMPose l, 26 points with feet', 'rtmpose-l_simcc-body7_pt-body7-halpe26_700e-256x192-2abb7558_20230605', 'halpe26'),
  'rtmpose-x-body26': v1('RTMPose x, 26 points with feet', 'rtmpose-x_simcc-body7_pt-body7-halpe26_700e-384x288-7fb6e239_20230606', 'halpe26', [288, 384]),
  'rtmo-s': { ...rtm('RTMO s, every person at once', 'rtmo', 'rtmo-s_8xb32-600e_body7-640x640-dac2bf74_20231211', 'coco17', [640, 640]), oneStage: true },
  'rtmo-m': { ...rtm('RTMO m, every person at once', 'rtmo', 'rtmo-m_16xb16-600e_body7-640x640-39e78cc4_20231211', 'coco17', [640, 640]), oneStage: true },
  'rtmo-l': { ...rtm('RTMO l, every person at once', 'rtmo', 'rtmo-l_16xb16-600e_body7-640x640-b37118ce_20231211', 'coco17', [640, 640]), oneStage: true },
  'rtmw-m': rtm('RTMW m, whole body', 'rtmw', 'rtmw-dw-l-m_simcc-cocktail14_270e-256x192_20231122', 'wholebody133'),
  'rtmw-l': rtm('RTMW l, whole body', 'rtmw', 'rtmw-dw-x-l_simcc-cocktail14_270e-256x192_20231122', 'wholebody133'),
  'rtmw-l-384': rtm('RTMW l 384, whole body', 'rtmw', 'rtmw-dw-x-l_simcc-cocktail14_270e-384x288_20231122', 'wholebody133', [288, 384]),
  'rtmw-x-384': rtm('RTMW x 384, whole body', 'rtmw', 'rtmw-x_simcc-cocktail13_pt-ucoco_270e-384x288-0949e3a9_20230925', 'wholebody133', [288, 384]),
  'dwpose-t': v1('DWPose t, whole body', 'rtmpose-t_simcc-ucoco_dw-ucoco_270e-256x192-dcf277bf_20230728', 'wholebody133'),
  'dwpose-s': v1('DWPose s, whole body', 'rtmpose-s_simcc-ucoco_dw-ucoco_270e-256x192-3fd922c8_20230728', 'wholebody133'),
  'dwpose-m': v1('DWPose m, whole body', 'rtmpose-m_simcc-ucoco_dw-ucoco_270e-256x192-c8b76419_20230728', 'wholebody133'),
  'dwpose-l': v1('DWPose l, whole body', 'rtmpose-l_simcc-ucoco_dw-ucoco_270e-256x192-4d6dfc62_20230728', 'wholebody133'),
  'dwpose-l-384': v1('DWPose l 384, whole body', 'rtmpose-l_simcc-ucoco_dw-ucoco_270e-384x288-2438fd99_20230728', 'wholebody133', [288, 384]),
  'rtmpose-t-face6': v1('RTMPose face t, 106 points', 'rtmpose-t_simcc-face6_pt-in1k_120e-256x256-df79d9a5_20230529', 'face106', [256, 256]),
  'rtmpose-s-face6': v1('RTMPose face s, 106 points', 'rtmpose-s_simcc-face6_pt-in1k_120e-256x256-d779fdef_20230529', 'face106', [256, 256]),
  'rtmpose-m-face6': v1('RTMPose face m, 106 points', 'rtmpose-m_simcc-face6_pt-in1k_120e-256x256-72a37400_20230529', 'face106', [256, 256]),
  'rtmpose-m-hand5': v1('RTMPose hand m, 21 points', 'rtmpose-m_simcc-hand5_pt-aic-coco_210e-256x256-74fb594_20230320', 'hand21', [256, 256]),
};
// GNM's models (Google LLC, Apache 2.0) as converted for WebGPU, each served as gnm-<its path, dashed>
export const GNM_REPO = 'https://huggingface.co/Propolisa/gnm-webgpu-models';
const GNM_LICENCE = { name: 'Apache 2.0', url: `${GNM_REPO}/blob/main/LICENSE` };
export const gnmFile = (path) => `gnm-${path.replaceAll('/', '-')}`;
export const GNM_FILES = Object.fromEntries([...['glr/vit_large', 'glr/edge_xxs', 'gmr/vit_large'].flatMap((m) => ['graph.json', 'weights.bin', 'reference.json'].map((f) => `${m}/${f}`)),
  'gnm/gnm.bin', 'gnm/gnm.json', 'gnm/mesh.json'].map((path) => [gnmFile(path), path]));
export const MEDIAPIPE_LICENCES = {
  pose: card('Model Card BlazePose GHUM 3D.pdf'), hands: card('Model Card Hand Tracking (Lite_Full) with Fairness Oct 2021.pdf'), face: card('Model Card MediaPipe Face Mesh V2.pdf'),
};

// Each part's choices: { id, engine, model, label, drives, cameras (the fewest calibrated cameras it needs), runs (where it
// can: browser, backend; the browser when left out) }. A whole-body
// model read for the body gives the hands and face too, so those parts offer it only when the body runs one.
const rtmChoices = (ids, drives) => ids.map((id) => ({ id, engine: 'rtmpose', model: id, label: MODELS[id].label, drives, cameras: 2, licence: MODELS[id].licence }));
const WHOLE = Object.keys(MODELS).filter((id) => MODELS[id].layout === 'wholebody133');
export const CHOICES = {
  body: [
    ...['lite', 'full', 'heavy'].map((m) => ({ id: `mediapipe-${m}`, engine: 'mediapipe', model: m, label: `MediaPipe Pose ${m}`, drives: 'the body in 3D from one camera or more', cameras: 1, licence: MEDIAPIPE_LICENCES.pose })),
    ...rtmChoices([...Object.keys(MODELS).filter((id) => /body(17|26)$/.test(id)), 'rtmo-s', 'rtmo-m', 'rtmo-l', ...WHOLE], 'the body, placed from every camera'),
  ],
  hands: [
    { id: 'mediapipe', engine: 'mediapipe', model: 'hand_landmarker', label: 'MediaPipe Hands', drives: 'the fingers in 3D from one camera or more', cameras: 1, licence: MEDIAPIPE_LICENCES.hands },
    ...rtmChoices(['rtmpose-m-hand5'], 'the fingers, placed from every camera'),
    { id: 'wholebody', engine: 'rtmpose', model: null, label: 'From the whole-body model', drives: 'the fingers, placed from every camera', cameras: 2, wholebody: true },
  ],
  face: [
    { id: 'gnm-vit_large', engine: 'gnm', model: 'vit_large', label: 'GNM, most exact', drives: 'the expression, eyes and head turn in the most detail; live, it needs a strong graphics card', cameras: 1, runs: ['browser', 'backend'], licence: GNM_LICENCE },
    { id: 'gnm-edge_xxs', engine: 'gnm', model: 'edge_xxs', label: 'GNM, fast', drives: 'the expression, eyes and head turn, light enough to run live', cameras: 1, runs: ['browser', 'backend'], licence: GNM_LICENCE },
    { id: 'mediapipe', engine: 'mediapipe', model: 'face_landmarker', label: 'MediaPipe Face Mesh', drives: 'the face\'s expression (blend shapes), eyes and the face\'s points', cameras: 1, licence: MEDIAPIPE_LICENCES.face },
    ...rtmChoices(['rtmpose-m-face6', 'rtmpose-s-face6', 'rtmpose-t-face6'], 'the face\'s points placed from every camera (contacts and the head), not its expression'),
    { id: 'wholebody', engine: 'rtmpose', model: null, label: 'From the whole-body model', drives: 'the face\'s points placed from every camera, not its expression', cameras: 2, wholebody: true },
  ],
};
// (the body's RTMPose model runs only with two calibrated cameras; one camera keeps MediaPipe's, for its 3D)
// (the face's GNM, light enough live; MediaPipe's where WebGPU isn't)
export const DEFAULTS = { body: 'rtmpose-m-body17', hands: 'mediapipe', face: 'gnm-edge_xxs' };
export const isWholeBody = (id) => WHOLE.includes(id);
// What a take is read again with, by name: each { label, describe, setup } (Live's the take's own, Custom's yours). Parts
// of a setup the take's cameras can't run read with MediaPipe, as live
const SOLVE = { fingers: true, face: true, smoothing: 1.5, response: 10, both: true };
export const READS = {
  live: { label: 'Live', describe: 'As it was recorded, so reading it again gives what you saw' },
  balanced: { label: 'Balanced', describe: 'MediaPipe Pose full, with RTMPose m for the body where the take has calibrated cameras beside the main one. The face reads with GNM edge xxs', setup: { model: 'full', engines: { ...DEFAULTS }, ...SOLVE } },
  // (measured on CMU Panoptic video, 5 cameras by 3 segments: one camera's joints 92 mm off with full against heavy's
  // 102; on Sophie with three cameras full and RTMPose l place them 36 mm off, heavy 48, RTMPose x 41 and twice as jittery)
  best: { label: 'Best', describe: "MediaPipe Pose full on one camera; where the take has calibrated cameras beside the main one, MediaPipe Pose full and RTMPose l for the body. Hands stay MediaPipe's; the face reads with GNM ViT large", setup: { model: 'full', engines: { ...DEFAULTS, body: 'mediapipe-full', face: 'gnm-vit_large' }, ...SOLVE }, several: { model: 'full', engines: { ...DEFAULTS, body: 'rtmpose-l-body17', face: 'gnm-vit_large' }, ...SOLVE } },
  custom: { label: 'Custom', describe: 'Every setting yours' },
};
// why a part's choice can't be had now, or '' when it can (`gpu` false where RTMPose fell back to the CPU, too slow live)
export function unavailable(choice, { cameras, body, gpu = true }) {
  if ((choice.engine === 'rtmpose' || choice.engine === 'gnm') && !gpu) return 'Needs WebGPU, which this browser could not give it';
  if (choice.cameras > cameras) return `Needs ${choice.cameras} calibrated cameras`;
  if (choice.wholebody && !isWholeBody(body)) return 'Needs a whole-body model for the body';
  return '';
}
