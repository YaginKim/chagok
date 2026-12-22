"""Stretch the original's room floors and walls into much bigger rooms by repeating their
own middle cells (whole-cell shifts, so every pixel stays an original pixel).
Writes public/licensed/sprites/big-*.png and adds them to items.json (git-ignored).

usage: python scripts/make-big-rooms.py <asset root>
"""
import json, os, sys
import numpy as np
from PIL import Image

root = sys.argv[1]
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
lic = os.path.join(here, 'public', 'licensed')
N = 40  # cells along each side
# id: (source floor, its cells x, y) / (source wall, cells the picture covers, frame start along the wall)
ROOMS = {
    'class': {'floor': ('60400', 18, 18), 'left': ('60401', 18), 'right': ('60402', 18)},
    'furniture': {'floor': ('30268', 20, 30), 'left': ('11598', 16), 'right': ('11599', 16, 1)},
    'books': {'floor': ('60400', 18, 18), 'left': ('60710', 20), 'right': ('60709', 20)},
    'grocery': {'floor': ('30262', 20, 30), 'left': ('60501', 21), 'right': ('60502', 18)},
}


def load(i):
    d = json.load(open(os.path.join(root, 'MonoBehaviour', f'Item_{i}.json'), encoding='utf-8'))['HoldThingData']
    im = np.array(Image.open(os.path.join(root, 'Sprite', f'Item_{i}.png')).convert('RGBA'))
    h, w = im.shape[:2]
    o = d['OriPoint']
    return d, im, w / 2 + o['x'] * 100, h / 2 - o['y'] * 100


def shift(v, a, b, d):
    """how many whole cells to step back so that v lands inside the source"""
    p = b - a
    out = np.zeros_like(v)
    mid = (v >= a) & (v < b + d)
    out[mid] = np.floor((v[mid] - a) / p) * p
    out[v >= b + d] = d
    return out


def build(im, ox, oy, grow, shifts):
    h, w = im.shape[:2]
    left, right, down = grow
    W, H = w + left + right, h + down
    py, px = np.mgrid[0:H, 0:W]
    sx, sy = px + 0.5 - (ox + left), py + 0.5 - oy
    kx, ky = shifts(sx, sy)
    qx = (px - left - (ky - kx) * 8).astype(int)
    qy = (py - (kx + ky) * 4).astype(int)
    ok = (qx >= 0) & (qx < w) & (qy >= 0) & (qy < h)
    out = np.zeros((H, W, 4), np.uint8)
    out[ok] = im[qy[ok], qx[ok]]
    return out, ox + left, oy


items_path = os.path.join(lic, 'items.json')
items = json.load(open(items_path, encoding='utf-8'))


def save(key, out, ox, oy, size, frame):
    h, w = out.shape[:2]
    Image.fromarray(out).save(os.path.join(lic, 'sprites', f'{key}.png'), optimize=True)
    items[key] = {'id': key, 'nameCh': key, 'plane': 'floor', 'size': size, 'ori': [round(ox - w / 2, 2), round(oy - h / 2, 2)],
                  'frames': [frame], 'price': 0, 'categories': [], 'stack': False, 'clean': False, 'turn': None}
    print(key, w, h)


for name, r in ROOMS.items():
    src, nx, ny = r['floor']
    d, im, ox, oy = load(src)
    z = d['addFarmes'][0]['PosOffset']['z']
    dx, dy = N - nx, N - ny

    def floor_shift(sx, sy):
        s, t = (sy + z * 9) / 4, sx / 8
        x, y = (s - t) / 2, (s + t) / 2
        # the front rim hangs below the floor: belongs to the edge cell of its column
        ex, ey = N + 1, N + 1
        over = x > ex
        y = np.where(over, t + ex, y)
        x = np.where(over, ex, x)
        over = y > ey
        x = np.where(over, ey - t, x)
        y = np.where(over, ey, y)
        return shift(x, 1, nx - 1, dx), shift(y, 1, ny - 1, dy)

    out, ox2, oy2 = build(im, ox, oy, (8 * dx, 8 * dy, 4 * (dx + dy)), floor_shift)
    save(f'big-{name}-floor', out, ox2, oy2, [0, 0, 0], {'plane': 'floor', 'space': [N, N, 0], 'pos': [0, 0, z]})

    for side in ('left', 'right'):
        src, n = r[side][:2]
        d, im, ox, oy = load(src)
        g = N - n
        f = next(f for f in d['addFarmes'] if f['plantOn'] == (1 if side == 'left' else 2))
        fz, fh = f['PosOffset']['z'], f['Space']['z']
        if side == 'left':
            y0 = f['PosOffset']['y']
            out, ox2, oy2 = build(im, ox, oy, (8 * g, 0, 4 * g), lambda sx, sy: (shift(y0 - sx / 8, 3, n - 3, g), np.zeros_like(sx)))
            frame = {'plane': 'wallX', 'space': [N, 0, fh], 'pos': [0, y0, fz]}
            size = [N + 1, 1, 12]
        else:
            s0 = r[side][2] if len(r[side]) > 2 else f['PosOffset']['y']
            out, ox2, oy2 = build(im, ox, oy, (0, 8 * g, 4 * g), lambda sx, sy: (np.zeros_like(sx), shift(1 + sx / 8 - s0, 3, n - 3, g)))
            frame = {'plane': 'wallY', 'space': [0, N, fh], 'pos': [1, s0, fz]}
            size = [1, N + 1, 12]
        save(f'big-{name}-{side}', out, ox2, oy2, size, frame)

json.dump(items, open(items_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

