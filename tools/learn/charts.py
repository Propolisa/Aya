# The previews of the learned stages, as PNG: training curves, style lean (data against played), a tape's speed, foot
# contact and knee bend, the Gym table and the cost table. Each reads what the Node scripts wrote.
# Usage: python tools/learn/charts.py curves <name=trained.bin>... --out learn-1.png
#        python tools/learn/charts.py style <name=assess.json>... --out learn-2.png
#        python tools/learn/charts.py trace <trace.json> --out learn-3.png
#        python tools/learn/charts.py feet <title=trace.json@from-to>... --out learn-5.png   (hips and feet down)
#        python tools/learn/charts.py table <table.json> --out learn-4.png   (a { title, columns, rows: [[label, ...]] } table)
import argparse, json, struct
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

SURFACE, INK, MUTED, GRID = '#fcfcfb', '#0b0b0b', '#52514e', '#e4e3df'
SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4']
plt.rcParams.update({'figure.facecolor': SURFACE, 'axes.facecolor': SURFACE, 'axes.edgecolor': GRID, 'axes.labelcolor': MUTED, 'text.color': INK,
                     'xtick.color': MUTED, 'ytick.color': MUTED, 'axes.grid': True, 'grid.color': GRID, 'grid.linewidth': 0.8, 'font.size': 10,
                     'axes.spines.top': False, 'axes.spines.right': False, 'legend.frameon': False, 'lines.linewidth': 2})

def header_of(path):
    with open(path, 'rb') as f:
        _, n = struct.unpack('<II', f.read(8)); return json.loads(f.read(n))

def named(items):
    return [item.split('=', 1) for item in items]

def curves(items, out):
    fig, ax = plt.subplots(figsize=(8, 4.2))
    for k, (name, path) in enumerate(named(items)):
        curve = header_of(path)['training']['curve']
        ax.plot([p['step'] for p in curve], [p['train'] for p in curve], color=SERIES[k], label=f'{name}, trained on')
        if 'test' in curve[0]: ax.plot([p['step'] for p in curve], [p['test'] for p in curve], color=SERIES[k], linestyle='--', label=f'{name}, held out')
    ax.set_yscale('log'); ax.set_xlabel('step'); ax.set_ylabel('loss (mean square, metres of motion, normalized)')
    ax.set_title('Training: Learned Motion Matching decompressor', loc='left'); ax.legend()
    fig.tight_layout(); fig.savefig(out, dpi=130)

def style(items, out):
    runs = [(name, json.load(open(path))) for name, path in named(items)]
    styles = [s['id'] for s in runs[0][1]['styles']]
    fig, ax = plt.subplots(figsize=(8, 5.4)); h = 0.8 / (len(runs) + 1)
    bars = [('data', [s['data'] for s in runs[0][1]['styles']])] + [(f'{name}, off {run["missRuntime"]:.1f} deg a style', [s['runtime'] for s in run['styles']]) for name, run in runs]
    for k, (label, values) in enumerate(bars):
        ax.barh([i + k * h for i in range(len(styles))], values, height=h * 0.9, color=SERIES[[2, 0, 1, 3][k]], label=label)
    ax.set_yticks([i + h * len(runs) / 2 for i in range(len(styles))], styles); ax.invert_yaxis(); ax.grid(axis='y', visible=False); ax.set_axisbelow(True); ax.axvline(0, color=MUTED, linewidth=0.8)
    ax.set_xlabel("trunk lean against Neutral's walk, degrees"); ax.set_title('Style lean: recorded, and played through the runtime at full amount', loc='left'); ax.legend(loc='lower right')
    fig.tight_layout(); fig.savefig(out, dpi=130)

def trace(path, out):
    traces = json.load(open(path)); fig, axes = plt.subplots(4, 1, figsize=(9, 7.5), sharex=True)
    for k, (name, frames) in enumerate(traces.items()):
        t = [f['t'] for f in frames]
        axes[0].plot(t, [f['speed'] for f in frames], color=SERIES[k], label=name)
        axes[1].step(t, [f['right'] + 1.2 * k for f in frames], where='post', color=SERIES[k], linewidth=1.5)
        axes[2].plot(t, [f['hips'] for f in frames], color=SERIES[k], linewidth=1.5)
        axes[3].plot(t, [f['knee'] for f in frames], color=SERIES[k], linewidth=1.2)
    axes[0].set_ylabel('speed, m/s'); axes[0].legend(loc='upper left')
    axes[1].set_ylabel('right foot down'); axes[1].set_yticks([])
    axes[2].set_ylabel('hips, m'); axes[3].set_ylabel('right knee, deg'); axes[3].set_xlabel('s')
    axes[0].set_title('start-run-stop: walk, run 3.5 m/s, sprint 6 m/s, stop', loc='left')
    fig.tight_layout(); fig.savefig(out, dpi=130)

def feet(items, out):
    """each window of a trace: the hips' height by pipeline, then each pipeline's feet down and its floats (both feet up
    for 0.15 s or more while the flight stage holds the hips)"""
    windows = []
    for title, spec in named(items):
        path, span = spec.split('@'); lo, hi = map(float, span.split('-'))
        windows.append((title, {k: [f for f in v if lo <= f['t'] <= hi] for k, v in json.load(open(path)).items()}))
    runs = list(windows[0][1]); fig, axes = plt.subplots(1 + len(runs), len(windows), figsize=(5.2 * len(windows), 1.9 + 1.3 * len(runs)), sharex='col', squeeze=False, gridspec_kw={'height_ratios': [2] + [1] * len(runs)})
    for w, (title, traces) in enumerate(windows):
        axes[0][w].set_title(title, loc='left')
        for k, name in enumerate(runs):
            frames = traces[name]; t = [f['t'] for f in frames]
            axes[0][w].plot(t, [f['hips'] for f in frames], color=SERIES[k], label=name, linewidth=1.6)
            ax = axes[1 + k][w]
            ax.step(t, [1.1 + f['right'] for f in frames], where='post', color=SERIES[k], linewidth=1.4)
            ax.step(t, [f['left'] for f in frames], where='post', color=SERIES[k], linewidth=1.4, alpha=0.6)
            up = [not f['right'] and not f['left'] for f in frames]
            for start, end in spans(t, up):
                if end - start >= 0.15: ax.axvspan(start, end, color=SERIES[1], alpha=0.18, linewidth=0)
            ax.set_yticks([0.5, 1.6], ['left', 'right']); ax.set_ylim(-0.2, 2.3); ax.grid(axis='y', visible=False)
            if w == 0: ax.set_ylabel(name, rotation=0, ha='right', va='center')
        axes[0][w].set_ylabel('hips, m' if w == 0 else ''); axes[-1][w].set_xlabel('s')
    axes[0][0].legend(loc='lower left')
    fig.suptitle('Feet down and hips height; shaded: both feet up 0.15 s or more', x=0.01, ha='left', color=MUTED, fontsize=9.5)
    fig.tight_layout(); fig.savefig(out, dpi=130)

def spans(t, flags):
    out, start = [], None
    for ti, f in zip(t + [t[-1]], flags + [False]):
        if f and start is None: start = ti
        if not f and start is not None: out.append((start, ti)); start = None
    return out

def table(path, out):
    t = json.load(open(path)); rows = t['rows']
    fig, ax = plt.subplots(figsize=(t.get('width', 9), 0.42 * (len(rows) + 2))); ax.axis('off')
    cells = ax.table(cellText=[r[1:] for r in rows], rowLabels=[r[0] for r in rows], colLabels=t['columns'], loc='center', cellLoc='center')
    cells.auto_set_font_size(False); cells.set_fontsize(9.5); cells.scale(1, 1.35)
    for (r, c), cell in cells.get_celld().items():
        cell.set_edgecolor(GRID); cell.set_facecolor(SURFACE)
        if r == 0 or c == -1: cell.set_text_props(color=MUTED, weight='bold' if r == 0 else 'normal')
    ax.set_title(t['title'], loc='left', pad=6)
    fig.tight_layout(); fig.savefig(out, dpi=130)

parser = argparse.ArgumentParser(); parser.add_argument('kind'); parser.add_argument('inputs', nargs='+'); parser.add_argument('--out', required=True)
a = parser.parse_args()
{'curves': lambda: curves(a.inputs, a.out), 'style': lambda: style(a.inputs, a.out), 'trace': lambda: trace(a.inputs[0], a.out), 'table': lambda: table(a.inputs[0], a.out), 'feet': lambda: feet(a.inputs, a.out)}[a.kind]()
