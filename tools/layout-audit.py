"""Draw the boxes posted by ?layoutaudit over the matching canvas shot and list overlaps.
usage: python3 tools/layout-audit.py [tag] -> /home/user/shots/layout-<tag>.png"""
import json, sys
from PIL import Image, ImageDraw
tag = sys.argv[1] if len(sys.argv) > 1 else 'game'
rows = [json.loads(l) for l in open('/home/user/shots/log.txt') if l.startswith('{') and '"boxes"' in l]
d = [r for r in rows if r.get('tag') == tag][-1]
S = 2
try: bg = Image.open(f'/home/user/shots/audit-{tag}.png').convert('RGB').resize((d['w'] * S, d['h'] * S))
except Exception: bg = Image.new('RGB', (d['w'] * S, d['h'] * S), (30, 30, 30))
bg = Image.blend(bg, Image.new('RGB', bg.size, (0, 0, 0)), .45)
dr = ImageDraw.Draw(bg)
# keep "leaf-ish" boxes: drop boxes that fully contain another listed box of the same root
boxes = d['boxes']
cols = [(255, 90, 90), (90, 200, 255), (255, 210, 80), (140, 255, 140), (230, 130, 255), (255, 160, 60)]
for i, b in enumerate(boxes):
    c = cols[i % len(cols)]
    dr.rectangle([b['x'] * S, b['y'] * S, (b['x'] + b['w']) * S, (b['y'] + b['h']) * S], outline=c, width=2)
    label = (b['id'] or b['cls'] or b['tag'])[:18] + (f" {b['txt']}" if b['txt'] else '')
    dr.text((b['x'] * S + 3, b['y'] * S + 2), label[:30], fill=c)
bg.save(f'/home/user/shots/layout-{tag}.png')
# overlap report between top-level interactive/HUD groups
def inter(a, b):
    x = max(0, min(a['x'] + a['w'], b['x'] + b['w']) - max(a['x'], b['x'])); y = max(0, min(a['y'] + a['h'], b['y'] + b['h']) - max(a['y'], b['y'])); return x * y
key = [b for b in boxes if b['id']]
print(f"viewport {d['w']}x{d['h']} dpr {d['dpr']} playing={d['playing']} boxes={len(boxes)}")
off = [b['id'] or b['cls'] for b in boxes if b['x'] < 0 or b['y'] < 0 or b['x'] + b['w'] > d['w'] + 1 or b['y'] + b['h'] > d['h'] + 1]
print('offscreen:', off)
for i, a in enumerate(key):
    for b in key[i + 1:]:
        o = inter(a, b)
        if o > 30 and not (a['x'] <= b['x'] and a['y'] <= b['y'] and a['x'] + a['w'] >= b['x'] + b['w'] and a['y'] + a['h'] >= b['y'] + b['h']) and not (b['x'] <= a['x'] and b['y'] <= a['y'] and b['x'] + b['w'] >= a['x'] + a['w'] and b['y'] + b['h'] >= a['y'] + a['h']):
            print(f"overlap {a['id']} x {b['id']}: {o}px²")
