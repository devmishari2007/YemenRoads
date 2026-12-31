#!/usr/bin/env python3
"""Data integrity tests for routes.json (real-data assertions, no placeholders)."""
import json, math, pathlib, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
d = json.loads((ROOT / 'data' / 'routes.json').read_text())
fails = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond: fails.append(msg)

check(not d['meta'].get('placeholder'), 'data is not placeholder')
check(any('OpenStreetMap' in s for s in d['meta']['sources']), 'OSM source documented')
check(any('ODbL' in s for s in d['meta']['licenses']), 'ODbL licence documented')
ids = [r['id'] for r in d['roads']]
for want in ['hayjat', 'taizcity', 'sabr', 'turbah', 'thirah', 'dhamar']:
    check(want in ids, f'road {want} present')
for r in d['roads']:
    pts = r['points']
    check(len(pts) > 50, f"{r['id']}: {len(pts)} points")
    check(all(42 < p[0] < 46.5 and 12 < p[1] < 16.5 and 0 < p[2] < 3700 for p in pts),
          f"{r['id']}: coords/elevations in Yemen range")
    # polyline length vs stated
    L = 0
    for a, b in zip(pts, pts[1:]):
        L += math.hypot((b[0]-a[0]) * 111320 * math.cos(math.radians(a[1])), (b[1]-a[1]) * 110540)
    check(abs(L/1000 - r['lengthKm']) / r['lengthKm'] < .06,
          f"{r['id']}: length {L/1000:.2f}km ~= stated {r['lengthKm']}km")
    check(len(r.get('buildings', [])) > 0 or r.get('buildingStats', {}).get('note'), f"{r['id']}: {len(r.get('buildings',[]))} real buildings")
    check(len(r.get('spawnPoints', [])) > 0, f"{r['id']}: spawn points present")
taiz = [r for r in d['roads'] if r['region'] == 'taiz']
check(len(taiz) == 6, 'Taiz pack has 6 roads (incl. Mansoura/Souq as-Sabt branches)')
check(len(d.get('regions', [])) == 23, '23 Taiz districts listed')
ready = [x for x in d['regions'] if x.get('status') == 'ready']
check(0 < len(ready) < 23, f"districts honestly split ready={len(ready)} planned={23-len(ready)}")
markets = [s for r in d['roads'] for s in r.get('spawnPoints', [])
           if any(k in s['nameAr'] for k in ['الصافية', 'السمسرة', 'التربة', 'المنصورة', 'سوق السبت']) and s.get('offM', 9999) <= 500]
check(len(markets) >= 5, f"Shamayatayn markets ready: {[m['nameAr'] for m in markets]}")
named_pois = sum(1 for r in d['roads'] for p in r.get('pois', []) if p.get('name'))
check(named_pois > 300, f'{named_pois} named real POIs')
print('RESULT:', 'ALL PASS' if not fails else f'{len(fails)} FAILURES')
sys.exit(1 if fails else 0)
