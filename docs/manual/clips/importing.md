---
id: clips-importing
title: Importing Clips
summary: Bring animations in from .glb asset packs, motion capture clip sets and videos, retargeted onto your skeleton.
order: 2
ui: []
operators:
  - mocap.import_videos
---

# Importing Clips

Motion made elsewhere comes in as Clips that play on any Character. On the way in it is **retargeted**: moved from
the skeleton it was made on to the one you use, so a punch from an asset pack lands on Akai's arm with her
proportions.

## From a .glb asset pack

Hello's mannequins move with Quaternius' free animation library, brought in this way:

```
node scripts/import-gltf-clips.mjs <AnimationLibrary.glb> projects/hello quaternius --onto=quaternius2
```

Each animation becomes a Clip in the project's `clips/<name>/`, and the rig becomes a Skeleton. `--onto` retargets
them onto a Skeleton the project already has; `--game` onto Aya's game skeleton. An animation named `..._Loop` is
tagged as a loop, and `--credit` keeps the author, licence and source on every Clip. An FBX converts to .glb first
with `tools/fbx2glb.py`.

## From motion capture clip sets

Clip sets are folders of BVH files in the Aya folder's `data/mocap`. Drop a set there and its clips show in the
Library, retargeted as they are read. `node scripts/datasets.mjs` lists the sets you have, their licences and where
to get the rest. Keep an eye on licences: a set marked "not for games" is for study only.

## From a video

A video of a person becomes a take: drop it on the Mocap editor or use Open Video. Several videos of one moment from
different angles are grouped into one take. [Capturing with a Camera](mocap/takes.md) explains how they are read.

## From Aya's own Timeline

Anything a Character did while you played is on the Timeline. Save as Recording keeps a range of it; a Recording
replays exactly, and Submit for Review sends a moment of it to be judged.
