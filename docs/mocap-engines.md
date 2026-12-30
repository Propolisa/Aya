# Mocap engines: one contract, any host

Every engine Aya reads a camera with (MediaPipe, RTMPose, GNM) is spoken to the same way, wherever it runs. In the
browser it is a Worker; on a capture backend it is the same messages over a WebSocket. `engineWorker(engine,
onmessage, where)` (src/mocap/capture.js) gives either as one handle: `{ postMessage(message, transfer), terminate() }`,
answers arriving at `onmessage({ data })`.

## Messages

To the engine:

| kind | fields | |
|---|---|---|
| `load` | `task` (pose, hands, face), `model`, `prefer` (GPU, CPU), engine's own | loads or swaps its models |
| frame (no kind) | `cam`, `time` (ms), `frame` (a VideoFrame, transferred), `boxes` | the newest frame of a camera |
| `read` | `bitmap`, `box`, any more echoed back | one picture read on its own, as a clip's crop |
| `calibrate` | `frames` (VideoFrames of one face at several angles) | GNM only: fits the person's identity; with `shape`, a Character's face, the driver's identity kept |

From the engine:

| kind | fields | |
|---|---|---|
| `progress` | `model`, `got`, `total` (bytes) | a model being fetched |
| `ready` | `delegate` (GPU, CPU), `renderer` | loaded |
| `found` | `cam`, `time`, `found`, `inference` (ms) | what a frame shows |
| `read` | `found`, the read's other fields | what a read shows |
| `skipped` | `cam` | a frame dropped for a newer one |
| `calibrated` | `identity` (GMR's identity code), with `shape` also `rest` (GNM's vertices in that shape, m) | GNM only |
| `error`, `fallback` | `message` | a frame answered with nothing; `fallback` asks for the CPU |

`found` holds what the task sees, in the picture (x, y as shares of its width and height) and, where the engine has
it, in the room (m): `body`, `hands`, `face`. A face is MediaPipe's `{ image, shapes }` (478 points, ARKit blend
shapes) or GNM's `{ image, gnm }`: `image` GLR's 729 landmarks, `gnm` its fit `{ expression (383), rotations (4 joints,
axis-angle), translation (m) }` on the person's identity.

An engine that reads every person answers `actors`: one `{ id, score, box, body }` each, `id` kept while the person
stays tracked in that camera and `box` their box as shares of the picture. GEM-X's `body` is `{ layout: 'soma77',
camera, world, image, seen, frames }`: SOMA's joints in the camera (m, x right, y down, z ahead), in the world as the
camera turns (m, y up), in the picture, how sure each of the 77 observed points is, and the frames it was read over.

## Where an engine runs

A choice (src/mocap/engines.js `CHOICES`) names its engine and model, and `runs`: `browser`, `backend` or both. A
choice that runs in both reads in the browser unless a capture backend is connected, which reads it faster.

## Over a backend

A capture backend (backend/, started on demand) is reached at its URL:

- `GET /api/engines`: `{ engines: [{ engine, models, delegate, renderer }] }`, what it runs.
- `WS /api/engines/<engine>`: the messages above. Control messages are JSON text. A frame is one binary message: a
  4-byte little-endian length, that many bytes of JSON header (`cam`, `time`, `size`, `boxes`, `format`), then the
  picture (`rgba` rows, or `jpeg`). A `read` goes the same way, its bitmap the picture and its other fields the header.
  Answers come back as JSON text. Aya sends `rgba` to a local backend and `jpeg` to a shared one.

`node backend/server.mjs` serves at the config's `mocap.backend`. The dev server answers its state at `GET
/api/mocap/backend` (`{ url, kind, running, engines }`), which the Mocap footer polls while shown.

GNM there runs GLR vit_large on a native wgpu runner (backend/gnm-native, from local_GNM_facial_capture), which reaches
the tensor cores. It is built with cargo the first time GNM loads (`progress` for `gnm-native`, in crates), and GLR's plan
for it is exported from the cached graph beside the weights in `data/cache/mocap/gnm-native`. The face is tracked and
GNM fitted in Node on the CPU. `load` may carry `identity`, a calibrated identity code; `calibrate` answers an error
there for now.

GEM-X Body Motion (NVIDIA, models under the NVIDIA Open Model License) runs in Python, in a GEM-X checkout with its
environment at the config's `mocap.gemx` (backend/gemx/runner.py, which loads its models once). It tracks every person
in a camera and reads each over their last 120 frames, from one camera; the camera's turn is followed from the
background with every person masked. It takes frames in order at 30 fps, as a clip is read; it answers no `read`.

A backend on this machine (localhost, 127.0.0.1, ::1) is **local**: the dev server starts it (`POST
/api/mocap/backend/start`) and Aya offers to. Any other is **shared**: Aya shows its URL and state and never starts it.
With no backend, everything that runs in the browser reads as before.

## Models

Every model comes through `/api/mocap/models/<name>`, fetched once into `data/cache/mocap` from its source (Hugging
Face, OpenMMLab). The backend, in this checkout, reads the same cache. A model file already on this machine is linked
into the cache, not fetched: `mocap.modelDirs` in aya.config.yaml lists folders laid out as its source repository
(the GNM models as https://huggingface.co/Propolisa/gnm-webgpu-models). A static Aya, with no dev server, fetches
from the source itself.
