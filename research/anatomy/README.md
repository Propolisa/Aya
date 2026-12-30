# How a body's parts move

What real muscles, bones and skin do in a pose, and how Aya's own shapes can do it. Aya's model is kept and given freedom, not replaced: a shape
is added only where something cannot be shown without it. A pose is new numbers in the same program, never a new one.

## The neck

| Found | Where |
|---|---|
| The top joint (C1 to C2) takes 37.9 of 69.7 degrees of a turn, 54%; from the skull to C2, 63% | [CT, 20 people](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0215357) |
| A sternomastoid is 189 mm long, 36 mm wide and 6 mm thick at its middle | [ten cadavers](https://dergipark.org.tr/tr/download/article-file/413850) |
| In a swallow the hyoid rises 14.8 mm and goes 16.7 mm forward | [film study](https://doi.org/10.2214/ajr.150.6.1307) |

How much each muscle's path changes in an 80 degree turn, worked out here from the attachments of the
[HYOID model](https://doi.org/10.1371/journal.pone.0199912), its paths taken as straight:

| Muscle | Side turned from | Side turned to |
|---|---|---|
| Sternomastoid, from the breastbone | -6% | +8% |
| Sternomastoid, from the collarbone | +3% | +19% |
| Upper trapezius | -22% | +21% |
| Splenius | +19% | -5% |

**The muscle that stands out in a turn is no bulge.** 6% shorter, it is 3% thicker. It shows because its upper end swings 6.6 cm forward and it is
pulled straight. The other side is stretched thin and flat, not slack.

## Muscles as shapes

- A belly between its tendons, its radius going as the root of its rest length over its length, keeps its volume
  ([VIPER](https://arxiv.org/pdf/1906.05260), Apache 2.0). A short thick shape's round ends need allowing for.
- Two round cones for a bent muscle are off by 6 to 7 mm. The nearest place on a bent axis, corrected once for its changing radius, is within
  0.4 mm (worked out here, up to 20 mm outside it).
- Stretch a shape by moving its ends. Scaling space breaks its distance ([Quilez](https://iquilezles.org/articles/distfunctions/)).
- [Dynamic Implicit Muscles](https://users.cs.utah.edu/~ladislav/roussellet18dynamic/roussellet18dynamic.pdf) (2018) is the nearest work to Aya:
  implicit muscles pushed out of bones' fields. It ran on a CPU at about two frames a second.

## Skin

It slides over what is under it: when a head lifts, the skin moves and the Adam's apple hardly does; in a swallow, the reverse
([Thin Skin Elastodynamics](https://www.cs.ubc.ca/research/thinskinelastodynamics/elasticskin.pdf)). Aya's surface comes from her field, so skin
has only to carry its texture, its pull and its folds.

## Models of people that may be used commercially

[MHR](https://github.com/facebookresearch/MHR) and [SOMA-X](https://github.com/NVlabs/SOMA-X) (Apache 2.0, without SMPL's files),
[Anny](https://github.com/naver/anny) (Apache 2.0, data CC0, without its SMPL-X layout), [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html)
(CC BY 4.0). Not SKEL, OSSO, HIT, STAR, SUPR or SMPL: research only.

## Not found

How much muscles lengthen in a turn as measured, how neck skin stretches, and how a larynx moves in one.

## The face

Simulated muscle faces take seconds to minutes a frame ([Sifakis 2005](https://pages.cs.wisc.edu/~sifakis/papers/activations_siggraph_2005.pdf),
[Phace 2017](https://users.cs.utah.edu/~ladislav/ichim17phace/ichim17phace.pdf)). Those that play in real time work the answers out beforehand
([Neural Volumetric Blendshapes](https://arxiv.org/pdf/2212.14784), under 1 ms) or simulate the skin alone
([2025](https://animation.rwth-aachen.de/media/papers/95/2025-PACMCGIT-Facial_Animation.pdf), 0.4 to 1.3 ms on one CPU thread).

[GNM](https://github.com/google/GNM/blob/main/gnm/shape/README_HEAD.md) (Apache 2.0) has 383 linear expression directions, learned from 150,000
samples of 5,000 people. Its jaw is mixed into its lower face and its lids into its brows. Random expressions move the face's front 4.30 mm (root mean
square), and what is left over, measured here on its weights, is:

| By | Left over |
|---|---|
| Its 63 named skin shapes, each 0 to 1 | 1.60 mm |
| The best 20 directions | 0.99 mm |
| The best 80 directions | 0.41 mm |

| Measured on people | |
|---|---|
| Jaw opening | [34 degrees and 56 mm in men, 32 and 46 in women](https://europepmc.org/article/MED/15777532), 77% of it turning |
| The jaw's joint slides forward | [11.9 mm in women](https://europepmc.org/article/MED/10708667), varying widely |
| Zygomaticus major in a smile | [to 85.6% of its length](https://europepmc.org/article/MED/38413445), about 6 mm |
| Skin moved by brows raised, brows drawn in, a smile | [13, 11 and 8 mm](https://pmc.ncbi.nlm.nih.gov/articles/PMC4486482/) |
| A blink | [8.4 and 8.5 mm, two eyes](https://europepmc.org/article/MED/42496376) |

Also usable commercially: [ICT-FaceKit's light model](https://github.com/ICT-VGL/ICT-FaceKit) (MIT) and
[FLAME 2023 Open](https://flame.is.tue.mpg.de/modellicense.html) (CC BY 4.0, with limits on content). Not other FLAME versions, FaceScape or Multiface.

## What was tried

| Way for Aya's shapes to follow a face | Outcome |
|---|---|
| One linear solve for all of GNM's directions at once | Worse than not moving: rounded, blended shapes do not answer linearly over such distances |
| Each face fitted alone, their main ways taken | 0.23 mm for half the skin, 0.67 for nine tenths, on the head it was learned on; up to 9 mm out on another |
| Each part gone with the flesh about it, no learning | 0.13 to 0.22 mm and 0.83 to 1.34, on any head |
| That, and one correction learned on four heads at once | 0.15 to 0.18 mm and 0.50 to 0.59 on those four; 0.26 to 0.29 and 1.00 to 1.03 on two never seen |

The skin itself needs no fitting. GNM is linear in its numbers, so each place on the skin is tied to the triangle of GNM it lies on and goes where that
goes. Against GNM's vertices, over 68 poses of real footage and between its frames: 0.001 mm for half of them, 0.05 for 99%, 1.95 at most, beside the
lids. Two kinds of place are counted apart:

- Lids lie on the body's own eyes. Half way through a blink GNM's lid would run up to 2.9 mm inside Sophie's eye. Along the eye they are 0.07 mm out for
  half of them.
- GNM's lips overlap at rest, the inside of the upper 1.5 mm below that of the lower. No drawn skin lies there.

Its 383 directions have to be kept whole (13 MB at 16 bits, each touching a part of the face only): cut to 256 main ones, the worst place is half a
millimetre out. Google's 68 named actions have directions of their own and are kept beside them.

The limit to what faces do is set for each main way they go, not for all together: a yawn or a tongue goes many times further along one rare way than
faces usually do, and a common limit shrank those to a sixth.

## The design

1. Aya's shapes stay, and a pose is numbers in the same program (`src/geometry/aya/expression.js`): the flesh's own way, then the learned correction
   (`scripts/face-basis.mjs`, `public/models/face-motion.json`).
2. The skin goes by GNM's numbers (`src/geometry/creator/face-skin.js`, `public/models/gnm-motion.bin`), and the light is laid on it as it is drawn.
3. A leg's muscles go with its joints (`src/geometry/aya/muscles.js`): how long each is, within 2 mm of the Rajagopal model's own paths (`tools/datasets/muscle_paths.py`), and
   from that where its belly goes, its volume kept. Off until an artist turns it up. Fitting more of it to the skin of Meta's MHR was tried and dropped: it came 6 to 25% nearer on
   recordings kept out, but bulged under the seat and pinched the ankle in a squat, for much of what that skin does repairs its own rig.
4. Each place on a neck takes its own share of the turn about each joint, by GNM's weights (`src/geometry/creator/carry.js`). GNM's own corrections for a turned
   head are zero throughout, in both of its releases, so what stands out in a turn is a muscle's: a sternomastoid a side (`src/geometry/creator/neck-skin.js`),
   whose length beside its rest tells how hard it pulls. With Sophie's head turned 65 degrees, the one that pulls is
   about 5% shorter, which is a third of its full pull. At full pull it comes up 9 mm under the skin.
