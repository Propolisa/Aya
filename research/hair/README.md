# Hair: where its numbers come from

`src/geometry/aya/hair.js` holds the record of a head of hair, `groom.js` grows it. Each value is physical and has a source here, or is
listed as assumed.

## Measured, read in the source

| Value | Measured | Source |
| --- | --- | --- |
| Curvature | group means 0.032, 0.042, 0.395 and 0.484 per mm, mean of three hairs a person | Lasisi and others 2016, Am. J. Phys. Anthropol. 160:341, table 2 |
| Cross-section, long over short | group means 1.35 to 1.61 | the same |
| Area of the cross-section | group means 4266 to 7352 µm², as a round hair of 74 to 97 µm | the same |
| Melanin | group means 8.1 to 23.8 µg/mg by absorbance at 500 nm | the same |
| What melanin takes at 500 nm | absorbance times 101 is µg/mg, for 1 mg of hair | the same, after Ozeki 1996 |

Curl is told by curvature, never by a people. The averages above are of groups; each spans much of the range.

## Read in an abstract or a summary only

| Value | Said | Source |
| --- | --- | --- |
| Density | 153 ± 30 to 233 ± 74 per cm² | Loussouarn and others 2016, Eur. J. Dermatol. 26:144 |
| Eight curl types from curve diameter, curl index and waves | thresholds not seen, so its type numbers are not used | De La Mettrie and others 2007, Hum. Biol. 79:265 |
| Colour of hair, L* a* b* | all from 16.4 to 53.2, 0.9 to 12.7, 1.0 to 19.5; dark hair 16.9 to 29.8, 1.3 to 6.3, 1.5 to 11.0; light and red 26.6 to 48.6, 2.3 to 11.0, 9.7 to 19.9 | Mengel-From and others 2009, BMC Med. Genet. 10:88, Scottish and Danish people, read in full |
| Red hair | about as much red melanin as dark, by weight. The record's red share is not that: 1 is how red hair as a whole absorbs, next row | Ito and Wakamatsu 2011, J. Eur. Acad. Dermatol. Venereol. |
| Absorbance at 650 nm over that at 500 nm | 0.25 to 0.33 in black to brown hair, 0.10 to 0.14 in yellow to red. Used as 0.29 and 0.12: with the assay above it gives what melanin takes, in mm² a milligram | Ozeki and others 1996, Pigment Cell Res. 9:265 |
| Bending modulus | 4.7 to 6.5 GPa, 5.7 used | Cosmetics 2019, 6(2):24 |
| Shear modulus | 0.6 to 1.1 GPa, 1.0 used | J. Cosmet. Sci. 2006, torsion pendulum |
| An airy core whitens and dulls hair | shown, no amount seen | Nagase and others 2002, J. Cosmet. Sci. 53 |

## Assumed: to be replaced by a source that was opened

- Density of hair, 1.32 mg/mm³ (the usual textbook figure).
- That absorption falls between 460 and 650 nm by one power of the wavelength, and that red, green and blue are 610, 545 and 460 nm.
- That it is air which scatters the white light back. Nagase and others show that air whitens hair; the amount here is fitted, not measured.
- `PACKED`: how much of the room in hair that lies on hair is hair, 0.12.
- Roughness and scale tilt of the three finishes.
- How far a hair can stand up when cold; that lashes, brows and beard cannot.
- Brow hairs 59 to 72 (one study of 2026, unit not seen). Lashes 2 to 15 mm, 50 to 200 µm, 10 to 30 a cm (a patent, weak). Beard: nothing yet.
- Down and body hair by place: Otberg and others 2004, J. Invest. Dermatol. 122:14 has it for seven places. Only the abstract was read.

## Shades against measured hair

Each shade as a tress of parallel hairs under an even white dome in Cycles, as a colorimeter's sphere lights it.

| Shade | L* | a* | b* |
| --- | --- | --- | --- |
| Black | 16.8 | 1.9 | 2.1 |
| Dark Brown | 19.7 | 3.2 | 4.6 |
| Brown | 24.2 | 4.4 | 8.0 |
| Light Brown | 30.0 | 5.4 | 13.5 |
| Ash Brown | 27.8 | 2.7 | 6.3 |
| Auburn | 27.0 | 8.9 | 12.9 |
| Ginger | 31.6 | 11.1 | 18.5 |
| Dark Blonde | 38.6 | 4.8 | 16.9 |
| Platinum, bleached hair, not in the sample | 73.3 | 0.7 | 16.1 |
| All measured hair | 16.4 to 53.2 | 0.9 to 12.7 | 1.0 to 19.5 |

## Chosen by eye

In `groom.js`: `SLIPS` 0.25, how much stiffness touching coils share. `DEEP` 60 mm, through how deep a pile. `HOLLOW` 25 mm, half as wide as
the hollows hair bridges. `EDGE` 0.45, how long a layered cut is at its hairline beside its middle. `SHOULDER` 20 a metre, how soon hair
lying on a shoulder turns down it. `CARRIED` 50 mm, by how much more than its own end a hair below the jaw hangs, among longer ones.

## Stand-ins for hairs that touch

`groom.js` grows each lock alone. What its neighbours do to it is stood in for by three rules (and one number for friction on shoulders, `SHOULDER`), each with a switch (`stands`), until the
simulation answers it:

1. `bend`: a lock bends under its own weight as a rod in the air, and as a line pulled taut where it lies on something.
2. `prop`: coils that overlap share their stiffness. `SLIPS` and `DEEP` say how much.
3. `comb`: what is combed close stays close, its curls pressed flat.

## Colour against what was seen

Pigment alone makes hair too warm: brown hair is ashier than melanin of any amount. One more thing is in the record, white light that
air in the hair scatters back past the pigment (`core`). How much (`AIRY`, `PASSES`) was set on tresses, so that the default lies at the middle
of the dark and of the light group measured below. Nothing was set by the characters, and they come out within 11 % in every channel:

| Read off a model, what it takes a radius | Found | Melanin, µg/mg | Ashiness |
| --- | --- | --- | --- |
| 0.205 0.271 0.415 (dark blonde) | 0.198 0.287 0.415 | 7.2 | 0.74 |
| 0.474 0.611 0.699 (dark brown) | 0.473 0.583 0.737 | 17.9 | 0.42 |
| 0.784 0.876 0.986 (black) | 0.712 0.852 1.097 | 22.6 | 0.22 |

Three numbers fitted to three, so it shows these colours can be had, not that air is their cause.

## Tied hair

`tied.js` draws each lock taut over the head to the tie and winds the rest into a bun or lets it fall. The bun's width follows from how much hair
there is and how long, at how loosely it is packed: `TAUT` 0.35 of the room drawn taut is hair, `BOUND` 0.6 in the tie, `WOUND` 0.22 in a bun. All
three are chosen by eye.

## Plaits, twists and locs

`plaits.js` parts the scalp into sections. How many follows from the width asked for: a head has so much hair, a plait so wide holds so much of
it. Two strands make a twist, three a braid, and `matted` hair one body, a loc. `MADE` 0.3 and `MATTED` 0.45, how much of a plait and of a loc is
hair, are chosen by eye. Real braids are often finer and fuller, with hair added to them; that is not in the record.

## Still to come

Braids lying along the scalp: they need lines to follow.
