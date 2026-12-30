# Skin tones

How Aya's skin gets its colour, and what it was measured against. The aim is that every person's skin is as well served as any other's.

## Data

International Skin Spectra Archive (ISSA), Lu et al., Scientific Data 12, 487 (2025), doi 10.1038/s41597-025-04857-5. 15,254 usable spectra of
2,113 people in eight groups: African, South Asian (Pakistan), Southeast Asian (Thai), Chinese, Japanese, Middle Eastern (Iraq, Arabia), Caucasian.
Cheek, chin, forehead, nose tip, ear lobe, neck, arm, hand and palm. The data file states no licence of its own, so it is not in this repo: only numbers fitted to it are.

## Model

Melanin over a dermis of blood and yellow pigment (`src/geometry/aya/complexion.js`). A person has three numbers: melanin (Tone), blood (Flush) and yellow (Warmth).
All else is the same for everyone, begun from published spectra and fitted with **each group counting alike**.

- Blood: Prahl's tabulated haemoglobin, omlc.org.
- Melanin: a power of wavelength (Jacques 2013). A flatter one, -2.6, fits all eight groups better than -3.5.
- Melanin's kind does not vary with tone: about 74% eumelanin at every depth (Del Bino et al. 2015, pubmed 26285058). So Warmth is yellow pigment, not the kind of melanin.

## Result

Share of measured colours the model cannot make (over 2 dE off), all places of the body:

| Group | Before | Now, people left out of the fit |
|---|---|---|
| African | 66% | 5 to 7% |
| Caucasian | 16% | 0 to 1% |
| The other six | 8 to 15% | 0 to 1% |

Blood comes out alike in every group (medians 0.0084 to 0.0135). Melanin is what differs.

## Areas of a face

Against the middle of the same person's face, each group counting alike: nose tip redder (+0.10) and more golden (+0.17); neck paler (-0.20 flush), a little darker (+0.05)
and more golden (+0.13); forehead a little darker (+0.02); cheeks and ear lobes no different. Lids, under eyes and nose wings are not in the data: those are by eye.

## Limits

- Under much melanin, blood and yellow can hardly be told apart, so they are held near what lighter skins show.
- Few places of the world are covered: no East or Southern African, Indigenous American or Pacific groups by name. "African" is one UK set.
- Lip colour has no data here.

`readxlsx.py` turns the archive's workbook into rows, `fit.py` fits them (it also wants omlc.org's haemoglobin table as `hb.html`).
