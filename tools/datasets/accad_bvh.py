# ACCAD's Open Motion Project (The Ohio State University, CC BY 3.0) as BVH the corpus reads: its files use the
# Acclaim (ASF) joint names, renamed here to the names the CMU BVH conversion uses (Hips, LowerBack, Spine, LeftArm...),
# so ACCAD reads as the CMU set does; units stay centimetres (retarget.js SOURCES.accad scales them). Takes are named
# Male1_B3_Walk and so on: the letter is the session's category (A actions, B walking, C running, D gestures, E and G
# martial arts in Male2's); the dog walk is left out (a person walking a dog: its arm is held by a lead not captured), and the loose run and flip, which hold still after a second.
# Usage: python tools/datasets/accad_bvh.py  (reads data/mocap/accad/raw/*.bvh, writes data/mocap/accad/*.bvh)
import pathlib, re

RENAME = {'root': 'Hips', 'lowerback': 'LowerBack', 'ToSpine': 'LowerBack', 'upperback': 'Spine', 'thorax': 'Spine1', 'neck': 'Neck', 'head': 'Head'}
for side, Side in (('l', 'Left'), ('r', 'Right')):
    RENAME.update({f'{side}shoulderjoint': f'{Side}Shoulder', f'{side}humerus': f'{Side}Arm', f'{side}radius': f'{Side}ForeArm', f'{side}hand': f'{Side}Hand',
                   f'{side}femur': f'{Side}UpLeg', f'{side}tibia': f'{Side}Leg', f'{side}foot': f'{Side}Foot', f'{side}toes': f'{Side}ToeBase'})
SKIP = {'ericdog', 'ericrun', 'flip'}

here = pathlib.Path(__file__).parent / 'data' / 'accad'
done = 0
for src in sorted((here / 'raw').glob('*.bvh')):
    if src.stem in SKIP:
        continue
    text = src.read_text(encoding='latin-1')
    text = re.sub(r'^(\s*(?:ROOT|JOINT)\s+)(\S+)', lambda m: m.group(1) + RENAME.get(m.group(2), m.group(2)), text, flags=re.M)
    missing = [n for n in ('Hips', 'LeftArm', 'RightUpLeg', 'LeftToeBase') if f' {n}\n' not in text and f' {n}\r\n' not in text]
    if missing:
        print(f'{src.name}: no {", ".join(missing)}, left out')
        continue
    (here / src.name.replace(' ', '_')).write_text(text, encoding='utf-8')
    done += 1
print(f'{done} takes written to {here}')
