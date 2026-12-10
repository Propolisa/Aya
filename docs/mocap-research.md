# Single-camera mocap in the browser: research notes

State as of 2026-11-25. Goal: one webcam or one uploaded video, turned into realtime skeletal motion in a web page,
with an optional heavier offline path. Licences were read from each repo's LICENSE or model card; "weights" means
the released checkpoints, which can carry terms of their own or of their training data and body model.

## Realtime 2D and 3D keypoint models

| Model | Code / weights licence | Browser runtime | Output | Speed |
|---|---|---|---|---|
| MediaPipe Pose Landmarker lite / full / heavy | Apache 2.0 / Apache 2.0 (model card) | tasks-vision, WASM + WebGL2 GPU delegate | 33 landmarks: normalized 2D + relative z, and world landmarks in metres, hip-centred; visibility, presence, optional mask | Full on Pixel 3: 18 fps CPU, 40 fps GPU (card); no official web figures |
| MediaPipe Hand Landmarker | Apache 2.0 / Apache 2.0 | same | 21 landmarks per hand, 2D + world (metres, hand-centred), handedness | Pixel 6: 17 ms CPU, 12 ms GPU |
| MediaPipe Face Landmarker | Apache 2.0 / Apache 2.0 | same | 478 landmarks, 52 blendshapes, 4x4 face transform | not published |
| MediaPipe Holistic Landmarker | Apache 2.0 / Apache 2.0 | same, in the web package | 553 landmarks: pose 33 (+world), hands 2x21 (+world), face 478, blendshapes | not published; one graph, slower than pose alone |
| RTMPose t to x (MMPose) | Apache 2.0 / Apache 2.0, trained on COCO, AIC, Body8 etc. | ONNX via onnxruntime-web (WebGPU or WASM) | 17 body or 26 Halpe (feet), 2D | t 0.36 to x 17 GFLOPs; top-down, needs a detector |
| RTMW m / l / x | Apache 2.0 / Apache 2.0, Cocktail14 data mix | ONNX (rtmlib), LiteRT.js | 133 whole-body 2D (body 17, feet 6, face 68, hands 42) | RTMW-m 256x192: 13 ms on WebGPU, M4 Max (LiteRT.js card) |
| RTMW3D l / x | Apache 2.0 / Apache 2.0, same data caveat | onnxruntime-web WebGPU (Harvard MMLA demo, rtmlib-ts) | 133 points, 2D + root-relative 3D metres | x is 369 MB, l 230 MB; realtime only on strong GPUs |
| RTMO s / m / l | Apache 2.0 / Apache 2.0 | onnxruntime-web | 17 body 2D, one-stage multi-person | faster than top-down above 4 people |
| DWPose | Apache 2.0 / Apache 2.0, COCO-WholeBody + UBody | ONNX exports exist | 133 whole-body 2D | s to l 0.9 to 4.5 GFLOPs |
| ViTPose / ViTPose++ | Apache 2.0 / Apache 2.0 | ONNX possible, heavy | 17 or 133 2D | server class |
| Sapiens (v1) | CC BY-NC 4.0 / CC BY-NC 4.0 | no | 308 keypoints at 1024 px | 0.3B to 2B params, server only |
| Sapiens2 | Sapiens2 License (commercial allowed, use restrictions) / same | no | dense keypoints, depth, normals | server only |
| MoveNet, BlazePose GHUM (TF.js) | Apache 2.0 | TF.js WebGL/WebGPU | 17 (MoveNet) or 33 + 3D (BlazePose) | unmaintained: pose-detection 2.1.3, last release 2023 |

Data caveat for the MMPose family: code and weights say Apache 2.0, but COCO annotations are CC BY 4.0 while COCO
images, UBody, AIC and Halpe carry their own terms. Apache weights are commonly shipped commercially; a lawyer should
confirm before a product depends on RTMW or DWPose weights.

## MediaPipe Tasks Vision details

- Package `@mediapipe/tasks-vision` 1.2.3 (Apache 2.0, published 2026-11-11; 1.0.0 was 2026-07-28, after 0.10.21).
  Pin the version for both the npm import and the `/wasm` fileset; the docs' `@latest` URLs drift.
- Fileset: `FilesetResolver.forVisionTasks(basePath, useModule)`. The wasm folder ships `vision_wasm_internal.*` (classic)
  and `vision_wasm_module_internal.*` (ES module, pass `useModule = true` in a module worker). Self-host the wasm.
- Models moved to Hugging Face `litert-community` (Apache 2.0):
  - `https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite/resolve/main/pose_landmarker_lite.task`
  - `.../MediaPipe-PoseLandmarker-Full/resolve/main/pose_landmarker_full.task`
  - `.../MediaPipe-PoseLandmarker-Heavy/resolve/main/pose_landmarker_heavy.task`
  - `.../MediaPipe-HandLandmarker-Full/resolve/main/hand_landmarker.task`
  - `.../MediaPipe-FaceLandmarker/resolve/main/face_landmarker.task`
  - `.../MediaPipe-HolisticLandmarker/resolve/main/holistic_landmarker.task`
  - The older `storage.googleapis.com/mediapipe-models/<task>/<model>/float16/latest/<model>.task` URLs are the
    previous home; mirror the files into the project instead of depending on either.
- Delegate: `baseOptions.delegate` is `"CPU" | "GPU"` in the 1.2.3 typings. GPU means WebGL2, not WebGPU. Pass
  `canvas: new OffscreenCanvas(1, 1)` to run the GPU delegate inside a worker.
- Inputs are `TexImageSource`, which includes `VideoFrame`, `ImageBitmap` and `OffscreenCanvas`. `detectForVideo(frame,
  timestampMs)` is synchronous and blocks its thread, so run it in a worker. Timestamps must strictly increase; use
  `VideoFrame.timestamp / 1000` for camera and decoded frames. Close each `VideoFrame` after use.
- Running mode is IMAGE or VIDEO on the web (no LIVE_STREAM). VIDEO mode tracks between frames and smooths internally.
- Model card limits: single person, within about 4 m, head visible; z is relative and up to scale.

## Monocular 3D and world-grounded recovery (offline, GPU server)

| Method | Code | Weights / body model | Commercial | Output and notes |
|---|---|---|---|---|
| MotionBERT | Apache 2.0 | trained on Human3.6M (non-commercial dataset) | weights no | 2D to 3D lifting of 17 joints; small, could run in browser via ONNX |
| WHAM | MIT | SMPL | no (SMPL) | world-grounded video, foot contact head |
| TRAM | MIT | SMPL, DROID-SLAM | no (SMPL) | world trajectory from SLAM plus VIMO |
| 4DHumans / HMR2.0 | MIT | SMPL | no (SMPL) | per-frame mesh plus tracking |
| TokenHMR, CameraHMR, PromptHMR | non-commercial research licences | SMPL / SMPL-X | no | strong image mesh recovery |
| GVHMR | educational, research, non-profit only | SMPL-X, ViTPose | no | gravity-view world motion, fast offline |
| NLF | MIT | weights non-commercial research; SMPL family | no | any-point 3D, very robust |
| GENMO / GEM-SMPL (NVIDIA) | NVIDIA OneWay Noncommercial | SMPL | no | generalist motion model, ICCV 2025 |
| GEM-X (NVIDIA, 2026) | Apache 2.0 | NVIDIA Open Model License; SOMA body model (Apache 2.0) | yes | 77-joint body and hands, world-space motion from moving camera; Python, PyTorch 2.10, CUDA |
| SAM 3D Body (Meta, 2025) | SAM License | SAM License; MHR body model Apache 2.0 | yes, with acceptable-use limits (no military, weapons, ITAR) | single image, body + hands + feet, 2D prompts, 631M to 840M params; no temporal model |
| Meta Momentum / MHR | MIT / Apache 2.0 | MHR rig with skeleton and blendshapes, TorchScript `mhr_model.pt` | yes | body model and solver library, not a detector |

None of these run in the browser today except small lifters (MotionBERT-sized). SMPL, SMPL-X, MANO and SMPLify code are
MPI non-commercial; any method whose output is SMPL parameters inherits that.

## Techniques

- One Euro filter. MediaPipe's own pose graph uses `min_cutoff 0.05, beta 80, d_cutoff 1` on image landmarks with the
  value normalised by body size, and `min_cutoff 0.1, beta 40` on world landmarks. Filter in a scale-free space, and
  prefer filtering solved joint rotations (quaternion slerp form) and the root separately, so bones never stretch.
- Root motion. World landmarks are hip-centred, so translation must come from the image: take the 2D hip midpoint,
  unproject with an assumed focal length (about 60 degree vertical FOV for webcams), and set depth from the ratio of
  the calibrated metric torso or leg length to its 2D length. Smooth depth harder than x and y.
- Ground and contacts. Mark a foot as planted when its world velocity is under about 0.2 to 0.3 m/s and it is near
  the lowest foot height for a few frames (hysteresis). Fit the ground plane to planted foot positions over time
  (median height, or RANSAC plane for a tilted camera). While planted, pin the foot and correct root drift toward it.
- Skeleton solve. Calibrate bone lengths from a T-pose or the median over the first seconds. Per bone, compute the
  rotation that takes the rest direction to the observed direction (shortest arc), then fix twist from a second
  reference: hip line for the pelvis, shoulder line for the chest, elbow normal for the forearm, foot index for the
  ankle. Decompose into swing and twist, clamp both to joint limits, then run two-bone IK for feet (onto contacts)
  and hands. Hip and spine come from the hip and shoulder triangle, the head from ears and nose.
- Hands. Finger curl per joint is the angle between consecutive bone vectors of the 21 landmarks; spread from the
  angle to the middle finger in the palm plane (wrist, index MCP, pinky MCP). Use world hand landmarks, then map to
  the rig's finger joints with per-joint limits.
- Face. Drive shape keys from the 52 ARKit-style blendshapes and head rotation from the face transform matrix.

## WebCodecs: record and upload decoding

- Live capture: `MediaStreamTrackProcessor` gives a stream of `VideoFrame`s. Chrome has it on window and worker,
  Safari 18+ in workers only, Firefox not shipped as of 2026. Fallback: main thread `new VideoFrame(video)` or
  `createImageBitmap(video)`, transferred to the worker.
- Upload: demux with Mediabunny (MPL-2.0, 1.66.4; it supersedes mp4-muxer and webm-muxer, which are deprecated),
  decode with `VideoDecoder`, and feed each frame to `detectForVideo` with its own timestamp. This is frame-accurate
  and can run faster or slower than realtime, unlike seeking a `<video>` element.
- Recording: `VideoEncoder` (H.264 or VP9) plus Mediabunny's MP4 or WebM muxer, with the solved pose saved alongside
  as per-frame data keyed by timestamp. MPL-2.0 is file-level copyleft: using the unmodified npm package is fine in
  a closed or GPL app.

## Recommendation

Realtime in-browser path:
- MediaPipe Pose Landmarker full (heavy when the GPU allows), Hand Landmarker for fingers, Face Landmarker for
  blendshapes, all `@mediapipe/tasks-vision` 1.2.3 in one module worker, GPU delegate on an OffscreenCanvas. Prefer
  separate pose, hand and face tasks over Holistic so each can be switched off and run at its own rate.
- Frames via MediaStreamTrackProcessor (or bitmap fallback) for camera, Mediabunny + VideoDecoder for uploads.
- Solve on the rig in the app: One Euro on rotations, calibrated bone lengths, swing-twist limits, foot contacts with
  two-bone IK, root from 2D hip plus scale depth.
- Licences: Apache 2.0 throughout, MPL-2.0 for Mediabunny. Commercial use is fine.
- Upgrade option: RTMW-m (133 points, Apache 2.0) on onnxruntime-web 1.31 WebGPU or LiteRT.js for better hands and
  feet, with the dataset caveat above.

Offline quality path (dev server, GPU):
- GEM-X for world-grounded body and hands from moving-camera video (Apache 2.0 code, NVIDIA Open Model License
  weights, SOMA body model; commercial use allowed), retargeted from its 77 joints.
- SAM 3D Body with MHR for per-frame quality or keyframe correction (SAM License, MHR Apache 2.0; commercial allowed
  with use restrictions), smoothed by our own temporal filter since it has no temporal model.
- RTMW3D-x or ViTPose++ as the 2D or 3D keypoint front end where needed (Apache 2.0).

Not commercial: SMPL, SMPL-X, MANO and anything built on them (WHAM, TRAM, 4DHumans, TokenHMR, CameraHMR, PromptHMR,
GVHMR, NLF weights), GENMO / GEM-SMPL, Sapiens v1 (CC BY-NC 4.0), MotionBERT weights (Human3.6M).
