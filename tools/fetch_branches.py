#!/usr/bin/env python3
"""Add real branch roads to المنصورة and سوق السبت (الشمايتين) to routes.json.

v1.1 left both markets "under construction" because their documented OSM
centres sit 3.6 km / 4.5 km off the Taiz-Turbah line. This fetches the real
driving route from the junction on that line to each documented centre
(OSRM over OpenStreetMap), SRTM30 elevations, and OSM POIs/buildings along
the corridor — same sources/licences as tools/fetch_data.py. Idempotent:
existing branch roads are replaced, never duplicated.
"""
import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fetch_data as F

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / 'data' / 'routes.json'

# Documented centres from routes.json spawnPoints (OSM/Nominatim, v1 fetch).
BRANCHES = [
    dict(id='mansoura', nameAr='طريق المنصورة — الشمايتين',
         descAr='فرع من خط التربة إلى سوق المنصورة، مركزها الموثق في OSM',
         centre=(13.18447, 44.08642), spawnAr='المنصورة — المركز'),
    dict(id='souqsabt', nameAr='طريق سوق السبت — الشمايتين',
         descAr='فرع من خط التربة إلى سوق السبت، مركزه الموثق في OSM',
         centre=(13.18092, 44.016334), spawnAr='سوق السبت — المركز'),
]


def main():
    d = json.loads(DATA.read_text())
    turbah = next(r for r in d['roads'] if r['id'] == 'turbah')
    d['roads'] = [r for r in d['roads'] if r['id'] not in ('mansoura', 'souqsabt')]
    # drop the old not-ready placeholders on the turbah line; the branch
    # roads now carry their own centre spawn points
    turbah['spawnPoints'] = [s for s in turbah['spawnPoints']
                             if 'المنصورة' not in s['nameAr'] and 'سوق السبت' not in s['nameAr']]
    for spec in BRANCHES:
        lat, lon = spec['centre']
        # junction = nearest point of the built Taiz-Turbah line
        j = min(turbah['points'], key=lambda p: (p[0] - lon) ** 2 + (p[1] - lat) ** 2)
        print(f"{spec['id']}: junction {j[0]},{j[1]} -> centre {lon},{lat}", flush=True)
        raw, osrm_km, names = F.osrm_route([(j[1], j[0]), (lat, lon)])
        pts = F.resample(raw, 60)
        ele = F.smooth(F.elevations(pts), 5)
        length_km = osrm_km
        corr = F.Corridor(raw)
        pois_raw, blds_raw = F.fetch_osm_pois_buildings(raw, 500, 180)
        pois, seen = [], set()
        for p in pois_raw:
            if p['_osm'] in seen:
                continue
            seen.add(p['_osm'])
            dist, along, side = corr.nearest(p['lon'], p['lat'], 500)
            if dist <= 500:
                pois.append({'name': p['name'], 'type': p['type'], 'lon': p['lon'],
                             'lat': p['lat'], 'distM': round(along), 'side': side})
        blds = []
        for b in blds_raw:
            dist, along, side = corr.nearest(b['lon'], b['lat'], 180)
            if dist <= 180:
                blds.append({**b, 'distM': round(along), 'side': side, '_offM': round(dist)})
        length_m = length_km * 1000
        road = {
            'id': spec['id'], 'region': 'taiz', 'nameAr': spec['nameAr'],
            'descAr': spec['descAr'],
            'lengthKm': round(length_km, 3),
            'descentM': round(max(ele) - min(ele)),
            'eleStartM': round(ele[0]), 'eleEndM': round(ele[-1]),
            'eleMaxM': round(max(ele)), 'eleMinM': round(min(ele)),
            'hairpinsCounted': F.count_hairpins(F.resample(raw, 25)),
            'sampleStepM': 60,
            'points': [[round(lo, 6), round(la, 6), round(e)] for (lo, la), e in zip(pts, ele)],
            'verification': {'method': 'OSRM driving route from Taiz-Turbah junction to documented OSM centre',
                             'junctionLonLat': [j[0], j[1]], 'centreLatLon': [lat, lon],
                             'osrmLengthKm': round(osrm_km, 3), 'streetNamesFromSteps': names},
            'pois': sorted(pois, key=lambda p: p['distM']),
            'buildings': blds,
            'buildingStats': {'osm': len(blds), 'microsoft': 0,
                              'note': 'OSM buildings only on branch roads; market frontage is template fill'},
            'spawnPoints': [{
                'nameAr': spec['spawnAr'], 'kind': 'market', 'lon': lon, 'lat': lat,
                'distM': round(length_m - 260), 'offM': 0, 'ready': True,
                'source': 'OSM/Nominatim centre; spawn 260 m before route end, inside the market street',
            }],
        }
        d['roads'].append(road)
        print(f"  {length_km:.2f} km, {len(pts)} pts, ele {ele[0]:.0f}->{ele[-1]:.0f}, "
              f"{len(pois)} POIs ({sum(1 for p in pois if p['name'])} named), {len(blds)} OSM buildings",
              flush=True)
    note = ('v1.2: branch roads mansoura/souqsabt fetched with tools/fetch_branches.py '
            '(OSRM junction->documented centre, SRTM30, OSM POIs/buildings)')
    if note not in d['meta']['notes']:
        d['meta']['notes'].append(note)
    DATA.write_text(json.dumps(d, ensure_ascii=False, separators=(',', ':')))
    print('routes.json updated:', DATA.stat().st_size, 'bytes,', len(d['roads']), 'roads')


if __name__ == '__main__':
    main()
