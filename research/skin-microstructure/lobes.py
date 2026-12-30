# How wide the measured slope distributions of Nagano et al. 2015, Figure 4, are, strain step by strain step: each lobe's
# spread along its two axes, in the picture's own pixels (no scale is printed on it), so what is told is ratios.
# python -I lobes.py <the figure>
import site, sys; sys.path.append(site.getusersitepackages())
import numpy as np
from PIL import Image
im = np.asarray(Image.open(sys.argv[1]).convert('L')).astype(float)
COLUMNS = {'forehead horizontal': (96, 160), 'forehead vertical': (240, 305), 'forehead 45': (377, 443), 'forehead 135': (513, 579), 'cheek horizontal': (674, 739), 'cheek vertical': (811, 876), 'chin horizontal': (970, 1036), 'chin vertical': (1108, 1172)}
TOP, STEP, ROWS = 11, 66, 8
def spread(a):
    a = np.clip(a - np.percentile(a, 40), 0, None); a[a < 0.08 * a.max()] = 0; y, x = np.mgrid[:a.shape[0], :a.shape[1]]; s = a.sum(); mx, my = (a * x).sum() / s, (a * y).sum() / s
    c = np.array([[(a * (x - mx) ** 2).sum(), (a * (x - mx) * (y - my)).sum()], [(a * (x - mx) * (y - my)).sum(), (a * (y - my) ** 2).sum()]]) / s; w, v = np.linalg.eigh(c); return np.sqrt(c[0, 0]), np.sqrt(c[1, 1]), np.sqrt(w[1]), np.sqrt(w[0]), np.degrees(np.arctan2(-v[1, 1], v[0, 1])) % 180
for name, (l, r) in COLUMNS.items():
    print(name); 
    for k in range(ROWS): sx, sy, big, small, turn = spread(im[TOP + k * STEP + 3:TOP + (k + 1) * STEP - 3, l + 2:r - 2]); print(f'  step {k}: across {sx:5.2f}  up {sy:5.2f}  | long {big:5.2f} short {small:5.2f} turned {turn:4.0f}')
