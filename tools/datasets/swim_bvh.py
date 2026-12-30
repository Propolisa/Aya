# Swimmers from underwater game footage as a set of their own: GEM-X (NVIDIA Open Model License) read every tracked
# swimmer's motion from the games' videos (gemx-test probe/batch.py), and probe/swim_clean.py kept each one's clean
# spans: seen, moving, clear of other players, not covered by nearer ones, joints not jittering; each span's travel
# worked out from its strokes pushing on still water (probe/hydro.py), so no camera motion rides in it. Each comes with
# its measurements (activity, jitter, nearest player, stroke speed, detector score); no pixels, faces or body shapes.
# Usage: python -I tools/datasets/swim_bvh.py <swim_clean output dir> [data/mocap dir]
import json, pathlib, shutil, sys

source = pathlib.Path(sys.argv[1])
out = (pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path(__file__).parents[2] / 'data' / 'mocap') / 'swim'
if out.exists(): shutil.rmtree(out)
out.mkdir(parents=True)
motions, games = [], []
for index in sorted(source.glob('index-*.json')):
    game = json.loads(index.read_text(encoding='utf-8'))
    games.append(game['summary'])
    for m in game['motions']:
        shutil.copyfile(source / m['file'], out / m['file'])
        motions.append(m)
(out / 'index.json').write_text(json.dumps({'engine': 'GEM-X', 'licence': 'NVIDIA Open Model License', 'cleaning': games, 'motions': motions}, indent=1), encoding='utf-8')
print(f"{len(motions)} spans from {len(games)} games, {sum(m['seconds'] for m in motions) / 60:.1f} min, written to {out}")
