# Skin's microstructure

What makes skin read as skin up close: its furrows, how they change as it stretches, and the sheen they make.

## Read

| What | Where | Read |
|---|---|---|
| Nagano et al., *Skin Microstructure Deformation with Displacement Map Convolution*, SIGGRAPH 2015 | [project](https://vgl.ict.usc.edu/Research/SkinStretch/), [paper at Imperial College](https://spiral.imperial.ac.uk/server/api/core/bitstreams/0193f9d3-a0bf-4997-ab05-fdea70bb10bb/content) | in full |
| Nagano et al., *Measurement and Modeling of Microfacet Distributions under Deformation*, SIGGRAPH 2014 talk | [paper](https://vgl.ict.usc.edu/Research/SkinStretch/SkinStretch_SIG14t.pdf) | in full |
| Nagano, PhD thesis, 2017, chapter V | [author's site](https://luminohope.org) | the chapter |
| Graham et al., *Measurement-Based Synthesis of Facial Microgeometry*, Eurographics 2013 | [project](https://vgl.ict.usc.edu/Research/Microgeometry/) | figures, and tables 1 and 2 |

| Weyrich et al., *Analysis of Human Faces using a Measurement-Based Skin Reflectance Model*, 2006 | [paper](https://www.merl.com/publications/docs/TR2006-071.pdf) | figures and numbers |
| Flament et al., *Facial skin pores: a multiethnic study*, 2015 | [paper](https://www.dovepress.com/facial-skin-pores-a-multiethnic-study-peer-reviewed-fulltext-article-CCID) | numbers |
| LeGendre et al., *Modeling Vellus Facial Hair from Asperity Scattering Silhouettes*, 2017 | [paper](https://vgl.ict.usc.edu/Research/PeachFuzz/PeachFuzz_Siggraph2017_AuthorVersion.pdf) | numbers |
| Skin line studies of the Society of Cosmetic Chemists' journal | [spacing](https://library.scconline.org/v035n06/40), [depth and age](https://library.scconline.org/v034n04/10) | numbers |

Not read: the authors' shader and their measured patches (`SkinPatchData.zip`, 502 MB). Their site is closed to a direct download by a program; a
person can fetch them.

## Found

**Relief.** Long, slightly wavy furrows run along the grain. Short slanted ones fill between them, mostly one way in any one
place, broken into dashes. Between furrows the skin is pillowed, not flat. It pits where furrows cross. Pores lie 2 to 3 mm apart on a forehead.
(Seen in Nagano 2015, Figures 2 and 3, whose scale is not printed.) Measured on a forearm: furrows 0.385 mm apart and 0.08 mm deep. Main furrows
are 0.03 to 0.1 mm deep, the lesser 0.005 to 0.04 mm. Visible cheek pores: 10 to 80 a square centimetre, 0.2 to 0.5 mm across.

**Stretched, skin flattens along the pull; squeezed, it roughens a little.** The variance of its slopes along the strain, against neutral
(Nagano 2015, Figure 9):

| Patch | squeezed 0.1 | pulled 0.075 |
|---|---|---|
| Chin | 1.07 | 0.83 |
| Cheek | 1.09 | 0.67 |
| Forehead, horizontal | 1.14 | 0.66 |
| Forehead, vertical | 1.26 | 0.74 |

`lobes.py` measures the lobes of Figure 4 itself. At the last step of stretching the spread along the pull is 0.6 of neutral on forehead and
cheek, and 1.1 to 1.35 across it. Fine lines appear along the pull.

**Its sheen has two lobes**, a broad one and a tight one (Graham 2013; Beckmann roughness of each and the broad one's share):

| Region | Relief drawn | Relief too small to draw |
|---|---|---|
| Forehead | 0.150, 0.050, 0.88 | 0.250, 0.125, 0.85 |
| Temple | 0.150, 0.075, 0.55 | 0.225, 0.125, 0.80 |
| Cheek | 0.150, 0.125, 0.60 | 0.275, 0.200, 0.60 |
| Nose | 0.100, 0.075, 0.80 | 0.175, 0.100, 0.65 |
| Chin | 0.125, 0.100, 0.90 | 0.250, 0.150, 0.35 |

**Light goes 1.82, 1.02 and 0.65 mm** through skin before it scatters: red, green and blue (Weyrich 2006).

**Fine hair**: 25 to 100 a square centimetre, under 0.03 mm thick and up to 2 mm long (LeGendre 2017).

**Their method** filters the displacement map, first along the stretch, then along the compression, with `(1 - a) delta + a G(s)`:
`a = min(1, 15.4 r - 13.8, 3.09 (r - 1))` and `s = 38.2 r - 26.5` µm for a stretch ratio `r` of 1 or more, `70.5 r - 46.9` µm below. Only the
forehead's constants are printed. At these sizes it changes what is finer than a tenth of a millimetre.

## In Aya

`src/geometry/creator/relief.js` draws the relief with no map: sums of short waves about each place (phasor noise), so furrows run on, fork and
end. It is told in millimetres on the body's own surface, so it needs no unwrapping and never stretches on a seam.

- **Strain** is read at each pixel from where the skin was and where it is. No mesh, average or map is needed.
- **Slope against strain** is `1 - 0.42 (1 - exp(-e / 0.1))` pulled and `1 + 0.4 e` squeezed. As variance that is 0.61 at 0.075 pulled and 1.08
  at 0.1 squeezed, beside the measured 0.66 to 0.83 and 1.07 to 1.26.
- **The two lobes** start from the table's first column by region, and the lost relief takes them to about its second.
- **Light under the skin** wraps round curves and comes through thin flesh by the three distances above.
- **Fine hair** is a layer at grazing angles that catches a light behind. **Fine Hair** sets it.
- **What is too small to see is roughness**: the slopes a pixel cannot show are added to the sheen's own spread (as Toksvig and LEAN mapping do).

`node research/skin-microstructure/bench.mjs out.png` draws 8 mm of it at rest, pulled and squeezed beside the measured patches, compiles it in
both shader languages and prints how wide its slopes spread.
