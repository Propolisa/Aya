# Universal Animation Library 1 and 2

By Quaternius, https://quaternius.com, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/).
Support him on Patreon: https://www.patreon.com/quaternius

`clips/quaternius2`: the second library's Standard pack, its Unreal-Godot GLB on its own rig, which the Characters
use (`skeletons/quaternius2.json`). Clips whose travel moves the body come from `UAL2_Standard_RM.glb`: ClimbUp_1m,
Hit_Knockback, Melee_Hook, Shield_Dash, Slide, Sword_Dash, Sword_Heavy_Combo and Sword_Regular. A_TPose and
Sword_Regular_Combo (Sword_Regular A, B and C in one) are left out.

`clips/quaternius`: the first library's Standard Godot GLB retargeted onto that rig:
`node scripts/import-gltf-clips.mjs <AnimationLibrary_Godot_Standard.glb> projects/action-pack quaternius --onto=quaternius2`.
