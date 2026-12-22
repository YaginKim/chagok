"""Give every packed item a Korean name (colour/material/style words + what it is) and a
group for the decorate mode. Run after pack-items.py. usage: python scripts/name-items.py
"""
import collections, json, os, re

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path = os.path.join(here, 'public', 'licensed', 'pack', 'pack.json')
pack = json.load(open(path, encoding='utf-8'))

# word list: 中文=한국어 pairs, in a #noun part (what it is) and a #mod part (colour, material, style)
SRC = open(os.path.join(here, 'scripts', 'item-words.txt'), encoding='utf-8').read()
part = {'': {}}
cur = ''
for line in SRC.splitlines():
    if line.startswith('#'):
        cur = line[1:].strip()
        part[cur] = {}
    else:
        for zh, ko in re.findall(r'([\u4e00-\u9fff]+)=([^=]+?)(?=\s+[\u4e00-\u9fff]+=|\s*$)', line):
            part[cur][zh] = ko
NOUN, MOD = part['noun'], part['mod']

GROUP = [
    ('家具/椅子', '의자'), ('家具/桌', '책상·탁자'), ('家具/卫浴', '욕실'), ('家具/悬挂架', '선반·걸이'), ('家具', '가구'),
    ('灯/', '조명'), ('植物', '식물'), ('书/书', '책'), ('书/墙画', '벽 장식'), ('书', '문구·소품'),
    ('家纺/玩偶', '인형·피규어'), ('家纺', '러그·침구'), ('电器', '전자제품'), ('食物/生活用品', '생활용품'), ('食物', '음식'), ('好味小馆', '음식'),
    ('服饰', '옷·신발'), ('音乐', '음악'), ('杂货', '잡화'),
]
FALL = {'의자': '의자', '책상·탁자': '탁자', '욕실': '욕실용품', '선반·걸이': '선반', '가구': '가구', '조명': '조명', '식물': '식물', '책': '책', '벽 장식': '벽 장식',
        '문구·소품': '소품', '인형·피규어': '인형', '러그·침구': '침구', '전자제품': '전자제품', '생활용품': '생활용품', '음식': '음식', '옷·신발': '옷', '음악': '음반', '잡화': '잡화'}

items = pack['items']
missed = collections.Counter()


def group(d, seen=0):
    for c in d['categories']:
        for k, g in GROUP:
            if c.startswith('商店/' + k):
                return g
    t = items.get(d.get('turn') or '')
    return group(t, 1) if t and not seen else '잡화'


def noun(zh):
    s = re.sub(r'[（(].*?[）)]|[A-Za-z0-9\s]+$', '', zh)
    s = re.sub(r'(背面|正面|左|右|大号|小号|[上中下一二三四五六七八九十]+)$', '', s) or s
    for n in range(len(s)):
        if s[n:] in NOUN:
            return NOUN[s[n:]], s[:n]
    return None, s


for d in items.values():
    zh, g = d['nameCh'], group(d)
    book = '《' in zh
    n, rest = ('책', '') if book else noun(zh)
    if n is None:
        missed[re.sub(r'[\s\d]', '', zh)[-3:]] += 1
        n = FALL[g]
    mods, i = [], 0
    while i < len(rest):
        for k in range(min(5, len(rest) - i), 0, -1):
            if rest[i:i + k] in MOD:
                w = MOD[rest[i:i + k]]
                if w not in mods and w not in n:
                    mods.append(w)
                i += k
                break
        else:
            i += 1
    d['ko'] = ' '.join(mods[:3] + [n])
    d['group'] = g

json.dump(pack, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('named', len(items), 'without a noun', sum(missed.values()))
print(' '.join(f'{k}{v}' for k, v in missed.most_common(200)))
print(collections.Counter(d['group'] for d in items.values()))
