# Generated motions (kimodo.cpp, NVIDIA Kimodo SOMA-RP weights under the NVIDIA Open Model License, a Llama 3 text
# encoder under the Llama 3 Community License) as a set of their own: only the takes vetted excellent or good in
# data/mocap/kimodo/index.json and not turned down by the owner in Aya (its project's reviews), each given a head
# end (0.15 m up from the head, as the retarget aims the head along it; the generator's head ends in a jaw and eyes),
# written to data/mocap/generated/ with an index.json of their categories and prompts that training reads (dropping
# 'generated' from the corpus sets (corpus/corpus.js) trains without them).
# Usage: python -I tools/datasets/generated_bvh.py
import json, pathlib, re

here = pathlib.Path(__file__).parent / 'data'
source, out = here / 'kimodo', here / 'generated'
out.mkdir(exist_ok=True)
index = json.loads((source / 'index.json').read_text(encoding='utf-8'))
reviews = pathlib.Path(__file__).parents[2] / 'data' / 'project' / 'reviews'
def rating(file):
    review = reviews / f'{file}.json'
    return json.loads(review.read_text(encoding='utf-8')).get('rating', 0) if review.exists() else 0
kept = []
# (the beam walks, by the owner's choice: no generated balance clip keeps a planted foot still on a beam, but those good by
# eye whose only faults are a creeping stance foot or its support are kept, as the style plays only on beams and the game
# locks planted feet as it plays)
BEAM_FAULTS = ('foot slide', 'unsupported')
def beam_only(m):
    faults = [f.strip() for f in m.get('why', '').split('(')[1].split(')')[0].split(';')] if m.get('verdict') == 'weak' and '(' in m.get('why', '') else []
    return m.get('category') == 'balance' and faults and all(f.startswith(BEAM_FAULTS) for f in faults)
for m in index['motions']:
    if (m.get('verdict') not in ('excellent', 'good') and not beam_only(m)) or rating(m['file']) < 0:
        continue
    text = (source / m['file']).read_text(encoding='utf-8')
    # (the head's end: an End Site as the head's first child, before its jaw)
    text, n = re.subn(r'(JOINT Head\s*\{\s*OFFSET [^\n]*\n\s*CHANNELS [^\n]*\n)(\s*)', lambda g: f'{g.group(1)}{g.group(2)}End Site\n{g.group(2)}{{\n{g.group(2)}\tOFFSET 0.00000 0.15000 0.00000\n{g.group(2)}}}\n{g.group(2)}', text, count=1)
    if not n:
        print(f'{m["file"]}: no head, left out')
        continue
    (out / m['file']).write_text(text, encoding='utf-8')
    kept.append({k: m[k] for k in ('file', 'category', 'name', 'prompt', 'seed', 'seconds')})
(out / 'index.json').write_text(json.dumps({'generator': index['generator'], 'licence': index['licence'], 'motions': kept}, indent=1), encoding='utf-8')
print(f'{len(kept)} good takes written to {out}')
