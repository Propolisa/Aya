# Models

From Mixamo (Adobe), https://www.mixamo.com, free to use in projects. Made from Mixamo's FBX downloads by
`tools/fbx2glb.py`: animation left out, only the base colour, normal and emission maps kept, scaled to 1024 px.
Each with the code Mixamo's file and textures carry:

- `Xbot.glb`: **X Bot**.
- `Ybot.glb`: **Y Bot** (`Y Bot.fbx`).
- `Adam.glb`: **Adam** (`Ch08_nonPBR.fbx`).
- `Akai.glb`: **Akai E Espiritu** (`akai_e_espiritu.fbx`).
- `Leonard.glb`: **Leonard** (`Ch31_nonPBR.fbx`).
- `Mannequin.glb`: **Mannequin** (`Ch36_nonPBR.fbx`).
- `Michelle.glb`: **Michelle** (`Ch03_nonPBR.fbx`).
- `Olivia.glb`: **Olivia** (`Ch11_nonPBR.fbx`).
- `Sophie.glb`: **Sophie** (`Ch02_nonPBR.fbx`).
- `SwatGuy.glb`: **Swat Guy** (`Ch15_nonPBR.fbx`).

From Quaternius, https://quaternius.com, CC0 1.0. Support him on Patreon: https://www.patreon.com/quaternius

- `Quaternius2.glb`: **Quaternius Mannequin**, from the Universal Animation Library 2 (Standard) Unreal-Godot GLB with
  its animations left out (`scripts/glb-without-animations.mjs`), on Unreal's mannequin rig.
- `Quaternius2F.glb`: **Quaternius Mannequin F**, the pack's Female Mannequin GLB, on the same rig.
- `Quaternius.glb`: **Quaternius Mannequin** on a Rigify rig (DEF- bones), from the Universal Animation Library
  (Standard, March 2025) Godot GLB with its animations left out. Kept for projects made on it.

Their animations are Clips in the Hello and Action Pack examples, on the Unreal rig: the Universal Animation Library 2's
as they are (`clips/quaternius2`), the first library's retarget onto it (`clips/quaternius`). Each Clip names its
author, licence (CC0 1.0) and source.

`gnm-head.json` and `gnm-expressions.bin` are Google's GNM Head v4.0 (Apache License 2.0, Google LLC) made light by
`scripts/gnm-light.mjs`: its skin, teeth, tongue and eyes laid on the canonical face, and its expression basis kept to
96 components. They are the GNM face cage, the procedural mouth's parts and how a GNM expression moves them.

`gnm-identity.bin` is from the same GNM Head v4.0 (Apache License 2.0, Google LLC), made by `scripts/gnm-identity.mjs`: its mean
head, its skin's and eyes' triangles, its feature points and all 253 of its identity directions, changed only in their order
(the strongest first) and to 16 bits. The Body workspace fits a GNM head to a person with it.
- `gnm-motion.bin` and `face-motion.json`: how faces move, from GNM Head by Google LLC (github.com/google/GNM), Apache License 2.0. The first is its expression directions and named actions in 16 bits (`scripts/gnm-motion.mjs`), the second how Aya's shapes follow them (`scripts/face-basis.mjs`).
- `selfie_multiclass_256x256.tflite`, fetched on first use and not kept here: MediaPipe's Selfie Multiclass segmenter by Google LLC, Apache License 2.0. The Body workspace tells a model's skin, hair and clothes apart with it.
- `muscle-motion.json`: how long each leg muscle's path is in any pose, by least squares on the Rajagopal 2016 full body model (simtk.org/projects/full_body), Copyright (c) 2015 Stanford University, MIT License. Calf thickness at full effort from Maganaris et al. 1998; the thigh's is a guess.
- `muscle-strength.json`: how strong each muscle is about its joint, its greatest force times its lever: the legs' from `Rajagopal2016.osim` as OpenSim hands it out (github.com/opensim-org/opensim-models; the original, simtk.org/projects/full_body, as above, MIT), the arms' from the Stanford-VA upper limb model of 2005, `Stanford VA upper limb model.msl` and `.jnt` in `UpperExtremityModel.zip` (simtk.org/projects/up-ext-model), BSD 3-Clause: Holzbaur KRS, Murray WM, Delp SL. A model of the upper extremity for simulating musculoskeletal surgery and analyzing neuromuscular control. Annals of Biomedical Engineering 2005; 33: 829-840, Changed: heads that Aya draws as one are summed, and the triceps are 1.8 times as strong, for the model's straighten an elbow with 43 N m and men measured with 77 (Pinter et al. 2010, J Electromyogr Kinesiol 20:923). The trunk's are chosen by hand. Made by `tools/datasets/muscle_strengths.py`. The arm model's licence:

  Copyright (c) 2005, Stanford University and VA Palo Alto Health Care System. All rights reserved. Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met: 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer. 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution. 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

  THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
