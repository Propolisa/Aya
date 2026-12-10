---
id: training
title: Training
summary: Turn clip sets of motion capture into the model a Character moves with, on the dev server or right in your browser.
order: 9
ui: []
operators:
  - training.run
  - training.cancel
---

# Training

A Character's walk, run and turns come from a model learned from motion capture. Training builds that model from
clip sets: thousands of real people walking, running, stumbling and turning, all retargeted onto one skeleton.

The Training workspace tells a run as it happens: clips read and checked, moves labelled, the obstacles each move
cleared, cycles fitted, and the model built. Each stage shows what it is doing, so a long run never goes silent.

## Get the clip sets

Clip sets live in the Aya folder's `data/mocap`, a folder each: `data/mocap/100style`, `data/mocap/cmu` and so on.
100STYLE is always needed, since every set is retargeted onto its skeleton.

`node scripts/datasets.mjs [folder]` lists the sets a folder holds, each with its licence, and where to download the
ones it lacks. Mind the licences: a set marked "not for games" trains models you can study but not ship.

## Where it runs

On the dev server, Training runs in a process of its own and the app follows it. In a static Aya, such as one on
GitHub Pages, it runs in your browser's workers over the [Aya folder](storage.md): pick a folder on disk that holds
the clip sets and train there. Both run the same pipeline and produce the same model.

A run reuses what it worked out before (in `data/cache`), so training again after a small change takes seconds.

## What it makes

Exports at three sizes (`<name>-low.bin`, `-medium.bin`, `-high.bin`) and the built model `model-<name>.bin`, in
`data/exports`. A Character's Pipeline names the model it plays.
