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
    # snug: these walls are drawn a cell away from the floor and are brought to its edge
    'library': {'floor': ('12074', 18, 18), 'left': ('11189', 20), 'right': ('11190', 23, 1), 'snug': True, 'rim': 3},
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
        m = r.get('rim', 1)  # cells of rim at each edge that must not repeat
        return shift(x, m, nx - m, dx), shift(y, m, ny - m, dy)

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
            if r.get('snug'):
                ox2, oy2 = ox2 - 8, oy2 - 4
                out[:, int(ox2 + 8):] = 0
        else:
            s0 = r[side][2] if len(r[side]) > 2 else f['PosOffset']['y']
            out, ox2, oy2 = build(im, ox, oy, (0, 8 * g, 4 * g), lambda sx, sy: (np.zeros_like(sx), shift(1 + sx / 8 - s0, 3, n - 3, g)))
            frame = {'plane': 'wallY', 'space': [0, N, fh], 'pos': [1, s0, fz]}
            size = [1, N + 1, 12]
            if r.get('snug'):
                ox2, oy2 = ox2 + 8, oy2 - 4
                out[:, :int(ox2)] = 0
        save(f'big-{name}-{side}', out, ox2, oy2, size, frame)



# ---------- the player's own room ----------
# Its floor has a stair hole and its walls are 22 cells high, so it needs its own mapping:
# the hole's part of the floor is never copied and the walls lose the plain middle of their height.
NX, NY, WALL, CUT = 30, 28, 12, 10
OFF = 0.44  # the floor is drawn this much of a cell lower than its origin says


def around(v, a, b):
    """whole cells to step back so that v lands in a..b, whatever v is"""
    return np.floor((v - a) / (b - a)) * (b - a)


d, im, ox, oy = load('30443')
z = d['addFarmes'][0]['PosOffset']['z']


def home_shift(sx, sy):
    s, t = (sy + z * 9) / 4, sx / 8
    x, y = (s - t) / 2, (s + t) / 2
    e = N + 1
    over = x > e
    y, x = np.where(over, t + e, y), np.where(over, e, x)
    over = y > e
    x, y = np.where(over, e - t, x), np.where(over, e, y)
    front_x, front_y = x >= N - 1 + OFF, y >= N - 1 + OFF
    # the front rims have a doorway and the stairs in them: copy only their plain stretches
    kx = np.where(front_x, N - NX, np.where(x < OFF, 0, np.where(front_y, around(x, 16 + OFF, 28 + OFF), np.where(x < 1 + OFF, 0, around(x, 1 + OFF, 29 + OFF)))))
    ky = np.where(front_y, N - NY, np.where(y < OFF, 0, np.where(front_x, around(y, 2 + OFF, 13 + OFF), np.where(y < 1 + OFF, 0, around(y, 1 + OFF, 20 + OFF)))))
    return kx, ky


out, ox2, oy2 = build(im, ox, oy, (8 * (N - NX), 8 * (N - NY), 4 * (2 * N - NX - NY)), home_shift)
save('big-home-floor', out, ox2, oy2, [0, 0, 0], {'plane': 'floor', 'space': [N, N, 0], 'pos': [0, 0, z]})

for side, src, n in (('left', '30441', 30), ('right', '30442', 27)):
    d, im, ox, oy = load(src)
    h, w = im.shape[:2]
    py, px = np.mgrid[0:h, 0:w]
    sx, sy = px + 0.5 - ox, py + 0.5 - oy
    up = (8 + (-sx if side == 'left' else sx) / 2 - sy) / 9
    low = np.where((up >= 6)[..., None], np.roll(im, CUT * 9, axis=0), im)
    low[:CUT * 9] = 0
    im, oy = low[CUT * 9:], oy - CUT * 9
    g = N - (NX if side == 'left' else NY)
    if side == 'left':
        out, ox2, oy2 = build(im, ox, oy, (8 * g, 0, 4 * g), lambda sx, sy: (shift(1 - sx / 8, 3, n - 3, g), np.zeros_like(sx)))
        # drawn a cell away from the floor: bring it to the floor's edge, and end it at the corner
        ox2, oy2 = ox2 - 8, oy2 - 4
        out[:, int(ox2 + 8):] = 0
        save('big-home-left', out, ox2, oy2, [N + 1, 1, WALL], {'plane': 'wallX', 'space': [N, 0, WALL - 3], 'pos': [0, 1, 2]})
    else:
        out, ox2, oy2 = build(im, ox, oy, (0, 8 * g, 4 * g), lambda sx, sy: (np.zeros_like(sx), shift(1 + sx / 8, 3, n - 3, g)))
        ox2, oy2 = ox2 + 8, oy2 - 4
        out[:, :int(ox2 - 8)] = 0
        save('big-home-right', out, ox2, oy2, [1, N + 1, WALL], {'plane': 'wallY', 'space': [0, N, WALL - 3], 'pos': [1, 0, 2]})

json.dump(items, open(items_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

