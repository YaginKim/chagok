"""Copy the licensed sprites and placement data for the given item IDs
into public/licensed/ (git-ignored; classroom-only, see ASSET_PERMISSION.md).

usage: python scripts/extract-items.py <asset root> <id> [<id> ...]
"""
import json, os, shutil, sys

root, ids = sys.argv[1], sys.argv[2:]
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out_dir = os.path.join(here, 'public', 'licensed')
os.makedirs(os.path.join(out_dir, 'sprites'), exist_ok=True)
items_path = os.path.join(out_dir, 'items.json')
items = json.load(open(items_path, encoding='utf-8')) if os.path.exists(items_path) else {}

PLANE = {'XOY': 'floor', 'XOZ': 'wallX', 'YOZ': 'wallY'}
for i in ids:
    d = json.load(open(os.path.join(root, 'MonoBehaviour', f'Item_{i}.json'), encoding='utf-8'))['HoldThingData']
    dst = os.path.join(out_dir, 'sprites', f'{i}.png')
    if not os.path.exists(dst):
        src = os.path.join(root, 'Sprite', f'Item_{i}.png')
        if not os.path.exists(src):
            print('no sprite for', i); continue
        shutil.copyfile(src, dst)
    pn, ori = d['PlaceNeed'], d['OriPoint']
    items[i] = {
        'id': i,
        'nameCh': d['Name_Ch'],
        'plane': PLANE.get(d['PlantOn'], 'floor'),
        'size': [pn['x'], pn['y'], pn['z']],
        # grid-origin position relative to the sprite centre, in pixels (y down)
        'ori': [round(ori['x'] * 100, 2), round(-ori['y'] * 100, 2)],
        'frames': [
            {'plane': ['floor', 'wallX', 'wallY'][f['plantOn']] if f['plantOn'] in (0, 1, 2) else 'floor',
             'space': [f['Space']['x'], f['Space']['y'], f['Space']['z']],
             'pos': [f['PosOffset']['x'], f['PosOffset']['y'], f['PosOffset']['z']]}
            for f in d.get('addFarmes') or []
        ],
        'price': d.get('price', 0),
        'categories': d.get('Category') or [],
        'stack': 'StacksThingBase' in (d.get('ModScriptList') or []),
        'clean': 'CleanBase' in (d.get('ModScriptList') or []),
        # the back-view item this one turns into (four-way turning)
        'turn': d.get('IsTurnChangeToOther') or None,
    }
json.dump(items, open(items_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('items:', len(items))
