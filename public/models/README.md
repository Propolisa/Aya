# The Mixamo characters

Ten of Aya's characters are Mixamo's (Adobe). Their files are not in this repository, as Mixamo does not allow its
characters to be handed on as files. Get them yourself, with a free Adobe account:

1. Sign in at https://www.mixamo.com and find the character under Characters.
2. Download it: Format FBX, Pose T-pose.
3. Convert it with Blender 4 or newer, one line for each:

   ```
   blender -b --factory-startup --python tools/fbx2glb.py -- <downloaded.fbx> public/models/<Name>.glb
   ```

| Mixamo's name | File to write | Its FBX here was |
| --- | --- | --- |
| Adam | `Adam.glb` | `Ch08_nonPBR.fbx` |
| Akai E Espiritu | `Akai.glb` | `akai_e_espiritu.fbx` |
| Leonard | `Leonard.glb` | `Ch31_nonPBR.fbx` |
| Mannequin | `Mannequin.glb` | `Ch36_nonPBR.fbx` |
| Michelle | `Michelle.glb` | `Ch03_nonPBR.fbx` |
| Olivia | `Olivia.glb` | `Ch11_nonPBR.fbx` |
| Sophie | `Sophie.glb` | `Ch02_nonPBR.fbx` |
| Swat Guy | `SwatGuy.glb` | `Ch15_nonPBR.fbx` |
| X Bot | `Xbot.glb` | X Bot |
| Y Bot | `Ybot.glb` | `Y Bot.fbx` |

Without them these characters do not open, and the tests that use them fail. The Quaternius characters are CC0 and
come with Aya.
