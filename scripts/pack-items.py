"""Pack every item the original's shops sell (and their back views) into a few atlas
pictures for the decorate mode: public/licensed/pack/atlas-N.png and pack.json.
Licensed classroom-only output, git-ignored (see ASSET_PERMISSION.md).

usage: python scripts/pack-items.py <asset root>
"""
import json, os, sys, glob
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

root = sys.argv[1]
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out_dir = os.path.join(here, 'public', 'licensed', 'pack')
os.makedirs(out_dir, exist_ok=True)
SIZE = 2048
PLANE = {'XOY': 'floor', 'XOZ': 'wallX', 'YOZ': 'wallY'}


def read(path):
    try:
        return json.load(open(path, encoding='utf-8'))['HoldThingData']
    except Exception:
        return None


paths = glob.glob(os.path.join(root, 'MonoBehaviour', 'Item_*.json'))
with ThreadPoolExecutor(16) as ex:
    data = {os.path.basename(p)[5:-5]: d for p, d in zip(paths, ex.map(read, paths)) if d}
print('read', len(data), flush=True)

sold = {i for i, d in data.items() if any(c.startswith('商店') for c in d.get('Category') or [])}
want = set(sold)
for i in sold:
    t = str(data[i].get('IsTurnChangeToOther') or '')
    if t in data:
        want.add(t)


def sprite(i):
    try:
        return i, Image.open(os.path.join(root, 'Sprite', f'Item_{i}.png')).convert('RGBA')
    except Exception:
        return i, None


with ThreadPoolExecutor(16) as ex:
    pics = {i: im for i, im in ex.map(sprite, sorted(want)) if im and im.width <= 512 and im.height <= 512}
print('sprites', len(pics), flush=True)

# shelf packing, tallest first
pages, at = [], {}
x = y = row = 0
sheet = Image.new('RGBA', (SIZE, SIZE))
for i, im in sorted(pics.items(), key=lambda kv: (-kv[1].height, kv[0])):
    w, h = im.size
    if x + w + 1 > SIZE:
        x, y, row = 0, y + row + 1, 0
    if y + h + 1 > SIZE:
        pages.append(sheet)
        sheet = Image.new('RGBA', (SIZE, SIZE))
        x = y = row = 0
    sheet.paste(im, (x, y))
    at[i] = [len(pages), x, y, w, h]
    x += w + 1
    row = max(row, h)
pages.append(sheet)
for n, p in enumerate(pages):
    p.save(os.path.join(out_dir, f'atlas-{n}.png'), optimize=True)

items = {}
for i in pics:
    d = data[i]
    pn, ori = d['PlaceNeed'], d['OriPoint']
    if d['PlantOn'] not in PLANE:
        continue
    mods = d.get('ModScriptList') or []
    turn = str(d.get('IsTurnChangeToOther') or '')
    items[i] = {
        'id': i,
        'nameCh': d['Name_Ch'],
        'plane': PLANE[d['PlantOn']],
        'size': [pn['x'], pn['y'], pn['z']],
        'ori': [round(ori['x'] * 100, 2), round(-ori['y'] * 100, 2)],
        'frames': [
            {'plane': ['floor', 'wallX', 'wallY'][f['plantOn']] if f['plantOn'] in (0, 1, 2) else 'floor',
             'space': [f['Space']['x'], f['Space']['y'], f['Space']['z']],
             'pos': [f['PosOffset']['x'], f['PosOffset']['y'], f['PosOffset']['z']]}
            for f in d.get('addFarmes') or []
        ],
        'price': d.get('price', 0),
        'categories': [c for c in d.get('Category') or [] if c.startswith('商店') or c == '背面'],
        'stack': 'StacksThingBase' in mods,
        'clean': 'CleanBase' in mods,
        'turn': turn if turn in pics else None,
        'at': at[i],
    }
json.dump({'pages': len(pages), 'items': items}, open(os.path.join(out_dir, 'pack.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('packed', len(items), 'items on', len(pages), 'pages', flush=True)
