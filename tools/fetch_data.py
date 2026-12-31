#!/usr/bin/env python3
"""Fetch real, documented road data for the Yemen driving game.

Sources (all open, no scraping of any game site):
  * OpenStreetMap via Nominatim (place verification), OSRM
    (router.project-osrm.org, driving profile) and Overpass
    (named road ways, POIs, OSM buildings).  ODbL 1.0, (c) OSM contributors.
  * Elevation: OpenTopoData `srtm30m` (NASA SRTM 30 m) public API.
  * Building footprints: Microsoft Global ML Building Footprints
    (CDLA Permissive 2.0), streamed per zoom-9 quadkey tile and filtered
    to a corridor around each route.  Overture Maps was not used: its
    buildings theme is Parquet on S3 and neither duckdb nor pyarrow is
    available in this environment; Microsoft footprints cover Yemen and
    were fetched successfully instead (see data/DATA_SOURCES.md).

Output: data/routes.json  (see DATA_SOURCES.md for definitions/limits).

Road definitions were verified against OSM before pinning:
  hayjat   OSM way 118255772, alt_name "هيجة العبد", 9.06 km full pass road
           (خط الجاهلي - طور الباحة).  OSRM routes it end to end.
  taizcity OSRM via عصيفرة -> التحرير -> جمال عبد الناصر -> وادي القاضي;
           street names confirmed from OSRM step names + Overpass ways.
  sabr     OSRM Taiz -> summit area; every step named "طريق جبل صبر"
           (longest single named way 87173165 is 15.17 km of it).
  turbah   OSRM Taiz -> التربة (الشمايتين); steps named "خط تعز - التربة".
  thirah   OSM way chain of "طريق أبين البيضاء" (ref 500).  OSRM cannot
           route it (way 1242227258 has access=no, plus a construction
           segment), detouring >100 km, so the geometry is taken directly
           from the OSM ways and sliced to the steep descent section
           (km 12.30-21.52 of the chain, ~9.22 km).
  dhamar   OSRM حزيز (hamlet, Nominatim) -> جامعة ذمار (Nominatim),
           85.38 km.
"""
import csv
import datetime
import gzip
import io
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

UA = {"User-Agent": "yemen-driving-game-data/1.0 (open-data research)"}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "routes.json")

# ---------------------------------------------------------------- helpers

def http_json(url, data=None, timeout=120):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def hav(a, b):
    """Distance in metres between (lon, lat) pairs."""
    R = 6371000.0
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dp, dl = p2 - p1, math.radians(b[0] - a[0])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def cumdist(pts):
    out = [0.0]
    for a, b in zip(pts, pts[1:]):
        out.append(out[-1] + hav(a, b))
    return out


def resample(pts, step_m):
    """Interpolate points every step_m along the polyline (keeps endpoints)."""
    out = [pts[0]]
    carry = 0.0
    for a, b in zip(pts, pts[1:]):
        d = hav(a, b)
        if d == 0:
            continue
        t = step_m - carry
        while t <= d:
            f = t / d
            out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
            t += step_m
        carry = (carry + d) % step_m
    if hav(out[-1], pts[-1]) > 1:
        out.append(pts[-1])
    return out


def slice_by_distance(pts, start_m, end_m):
    cum = cumdist(pts)
    out = []
    for (a, b), ca, cb in zip(zip(pts, pts[1:]), cum, cum[1:]):
        for target in (start_m, end_m):
            if ca <= target <= cb and cb > ca:
                f = (target - ca) / (cb - ca)
                p = (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)
                if target == start_m and not out:
                    out.append(p)
                elif target == end_m:
                    out.append(p)
                    return out
        if start_m < cb < end_m:
            out.append(b)
    return out


def bearing(a, b):
    return math.degrees(math.atan2((b[0] - a[0]) * math.cos(math.radians(a[1])),
                                   b[1] - a[1]))


def count_hairpins(pts25):
    """Count cumulative heading reversals >=110 deg (pts resampled ~25 m)."""
    if len(pts25) < 6:
        return 0
    heads = [bearing(pts25[i], pts25[i + 4]) for i in range(len(pts25) - 4)]
    n, acc = 0, 0.0
    for a, b in zip(heads, heads[1:]):
        acc += (b - a + 180) % 360 - 180
        if abs(acc) >= 110:
            n += 1
            acc = 0.0
    return n

# ---------------------------------------------------------------- sources

def nominatim(q):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q, "format": "jsonv2", "limit": 3})
    res = http_json(url, timeout=30)
    time.sleep(1.1)  # Nominatim usage policy: max 1 req/s
    return [{"name": r["display_name"], "lat": float(r["lat"]),
             "lon": float(r["lon"]), "type": r.get("type")} for r in res]


def osrm_route(waypoints_latlon):
    coords = ";".join(f"{lon},{lat}" for lat, lon in waypoints_latlon)
    url = (f"https://router.project-osrm.org/route/v1/driving/{coords}"
           "?overview=full&geometries=geojson&steps=true")
    d = http_json(url, timeout=60)
    rt = d["routes"][0]
    names = []
    for leg in rt["legs"]:
        for s in leg["steps"]:
            n = s.get("name") or "(unnamed)"
            if names and names[-1][0] == n:
                names[-1][1] += round(s["distance"])
            else:
                names.append([n, round(s["distance"])])
    pts = [(c[0], c[1]) for c in rt["geometry"]["coordinates"]]
    return pts, rt["distance"] / 1000.0, names


def overpass(query):
    data = urllib.parse.urlencode({"data": query}).encode()
    return http_json("https://overpass-api.de/api/interpreter", data=data,
                     timeout=180)


def overpass_way_chain(way_ids):
    d = overpass("[out:json][timeout:90];way(id:%s);out tags geom;"
                 % ",".join(map(str, way_ids)))
    by_id = {e["id"]: e for e in d["elements"]}
    pts, meta = [], []
    for wid in way_ids:
        e = by_id[wid]
        g = [(p["lon"], p["lat"]) for p in e["geometry"]]
        if pts and hav(pts[-1], g[0]) > hav(pts[-1], g[-1]):
            g = g[::-1]
        gap = hav(pts[-1], g[0]) if pts else 0.0
        meta.append({"way": wid, "name": e["tags"].get("name"),
                     "alt_name": e["tags"].get("alt_name"),
                     "highway": e["tags"].get("highway"),
                     "access": e["tags"].get("access"),
                     "lengthKm": round(cumdist(g)[-1] / 1000, 3),
                     "gapFromPrevM": round(gap)})
        pts += g[1:] if pts and gap < 10 else g
    return pts, meta


def elevations(pts):
    """OpenTopoData srtm30m, batches of 100, ~1 req/s (public API limits)."""
    out = []
    for i in range(0, len(pts), 100):
        locs = "|".join(f"{lat:.6f},{lon:.6f}" for lon, lat in pts[i:i + 100])
        url = ("https://api.opentopodata.org/v1/srtm30m?locations="
               + urllib.parse.quote(locs))
        d = http_json(url, timeout=60)
        out += [r["elevation"] for r in d["results"]]
        time.sleep(1.05)
    return out


def smooth(vals, win=5):
    if len(vals) < win:
        return vals
    half = win // 2
    out = []
    for i in range(len(vals)):
        lo, hi = max(0, i - half), min(len(vals), i + half + 1)
        out.append(sum(vals[lo:hi]) / (hi - lo))
    return out

# ------------------------------------------------------- corridor matching

class Corridor:
    """Nearest-point-on-route lookup with a uniform grid over segments."""

    def __init__(self, pts):
        self.pts = pts
        self.cum = cumdist(pts)
        self.lat0 = math.radians(pts[0][1])
        self.kx = 111320.0 * math.cos(self.lat0)
        self.ky = 110540.0
        self.xy = [(lon * self.kx, lat * self.ky) for lon, lat in pts]
        self.cell = 250.0
        self.grid = {}
        for i, (a, b) in enumerate(zip(self.xy, self.xy[1:])):
            for cx in range(int(min(a[0], b[0]) // self.cell),
                            int(max(a[0], b[0]) // self.cell) + 1):
                for cy in range(int(min(a[1], b[1]) // self.cell),
                                int(max(a[1], b[1]) // self.cell) + 1):
                    self.grid.setdefault((cx, cy), []).append(i)
        # dilated cell sets for fast rejection beyond a search radius
        self.near_cells = {}
        for rad_cells in (1, 2, 3):
            cells = set()
            for (cx, cy) in self.grid:
                for dx in range(-rad_cells, rad_cells + 1):
                    for dy in range(-rad_cells, rad_cells + 1):
                        cells.add((cx + dx, cy + dy))
            self.near_cells[rad_cells] = cells

    def nearest(self, lon, lat, max_dist=2000.0):
        """Return (dist_m, dist_along_route_m, side) side=+1 right, -1 left.

        dist_m is inf when nothing lies within max_dist."""
        x, y = lon * self.kx, lat * self.ky
        if max_dist > 1000:
            # few callers (spawn points): brute force over all segments
            best = None
            for i, ((ax, ay), (bx, by)) in enumerate(
                    zip(self.xy, self.xy[1:])):
                dx, dy = bx - ax, by - ay
                L2 = dx * dx + dy * dy
                t = 0.0 if L2 == 0 else max(0.0, min(1.0,
                                            ((x - ax) * dx + (y - ay) * dy) / L2))
                d = math.hypot(x - (ax + t * dx), y - (ay + t * dy))
                if best is None or d < best[0]:
                    side = 1 if dx * (y - ay) - dy * (x - ax) < 0 else -1
                    best = (d, self.cum[i] + t * (self.cum[i + 1]
                                                  - self.cum[i]), side)
            return best
        rad_cells = min(3, int(max_dist // self.cell) + 1)
        if (int(x // self.cell), int(y // self.cell)) not in \
                self.near_cells[rad_cells]:
            return (float("inf"), 0.0, 1)
        best = None
        r = 1
        while (best is None or best[0] > r * self.cell) and \
                r * self.cell <= max_dist + self.cell:
            cand = set()
            cx, cy = int(x // self.cell), int(y // self.cell)
            for gx in range(cx - r, cx + r + 1):
                for gy in range(cy - r, cy + r + 1):
                    cand.update(self.grid.get((gx, gy), ()))
            for i in cand:
                ax, ay = self.xy[i]
                bx, by = self.xy[i + 1]
                dx, dy = bx - ax, by - ay
                L2 = dx * dx + dy * dy
                t = 0.0 if L2 == 0 else max(0.0, min(1.0,
                                            ((x - ax) * dx + (y - ay) * dy) / L2))
                px, py = ax + t * dx, ay + t * dy
                d = math.hypot(x - px, y - py)
                if best is None or d < best[0]:
                    seg_len = self.cum[i + 1] - self.cum[i]
                    side = 1 if dx * (y - ay) - dy * (x - ax) < 0 else -1
                    best = (d, self.cum[i] + t * seg_len, side)
            r += 1
        return best if best is not None else (float("inf"), 0.0, 1)

# ------------------------------------------------------------ POI / OSM bld

POI_KEYS = ("amenity", "shop", "tourism", "leisure", "office", "healthcare")


def fetch_osm_pois_buildings(route_pts, poi_radius, bld_radius):
    # corridor anchor points every ~800 m for the Overpass `around` filter
    anchors = resample(route_pts, 800)
    around = lambda rad: "around:%d,%s" % (
        rad, ",".join(f"{lat:.5f},{lon:.5f}" for lon, lat in anchors))
    poi_sel = "".join(
        f'node({around(poi_radius)})["{k}"];way({around(poi_radius)})["{k}"];'
        for k in POI_KEYS)
    q = ("[out:json][timeout:170];(" + poi_sel
         + f'way({around(bld_radius)})["building"];'
         + f'relation({around(bld_radius)})["building"];'
         + ");out center tags;")
    d = overpass(q)
    pois, buildings = [], []
    for e in d["elements"]:
        tags = e.get("tags", {})
        if "lat" in e:
            lon, lat = e["lon"], e["lat"]
        elif "center" in e:
            lon, lat = e["center"]["lon"], e["center"]["lat"]
        else:
            continue
        if "building" in tags and not any(k in tags for k in POI_KEYS):
            lvl = tags.get("building:levels")
            buildings.append({
                "lon": round(lon, 6), "lat": round(lat, 6),
                "levels": int(float(lvl)) if lvl and lvl.replace(".", "", 1).isdigit() else None,
                "name": tags.get("name"), "source": "osm"})
        else:
            typ = next((tags[k] for k in POI_KEYS if k in tags), None)
            if typ is None:
                continue
            pois.append({"name": tags.get("name"), "type": typ,
                         "lon": round(lon, 6), "lat": round(lat, 6),
                         "_osm": f"{e['type']}/{e['id']}"})
    return pois, buildings

# ------------------------------------------------- Microsoft footprints

MS_LINKS = ("https://minedbuildings.z5.web.core.windows.net/global-buildings/"
            "dataset-links.csv")


def quadkeys_for_bbox(bbox, z=9):
    def tile(lon, lat):
        x = int((lon + 180) / 360 * 2 ** z)
        latr = math.radians(lat)
        y = int((1 - math.log(math.tan(latr) + 1 / math.cos(latr)) / math.pi)
                / 2 * 2 ** z)
        return x, y

    def qk(x, y):
        s = ""
        for i in range(z, 0, -1):
            d, m = 0, 1 << (i - 1)
            if x & m:
                d += 1
            if y & m:
                d += 2
            s += str(d)
        return s

    x0, y1 = tile(bbox[0], bbox[1])
    x1, y0 = tile(bbox[2], bbox[3])
    return [qk(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]


def fetch_microsoft_buildings(roads):
    """Stream Yemen quadkey tiles once; keep footprints near any route.

    roads: list of dicts with 'corridor' and 'bldRadiusM'.  Mutates each
    road's '_ms' list and '_msStats'.  Returns per-tile provenance.
    """
    pad = 0.01
    bboxes = []
    for r in roads:
        lons = [p[0] for p in r["_rawPts"]]
        lats = [p[1] for p in r["_rawPts"]]
        bboxes.append((min(lons) - pad, min(lats) - pad,
                       max(lons) + pad, max(lats) + pad))
    wanted = {}
    for bb in bboxes:
        for qk in quadkeys_for_bbox(bb):
            wanted[qk] = None
    req = urllib.request.Request(MS_LINKS, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as resp:
        text = resp.read().decode()
    for row in csv.DictReader(io.StringIO(text)):
        if row["QuadKey"] in wanted and row["Location"] == "RepublicofYemen":
            wanted[row["QuadKey"]] = row
    provenance = []
    for qk, row in sorted(wanted.items()):
        if row is None:
            provenance.append({"quadkey": qk, "status": "no Yemen tile in index"})
            continue
        kept = scanned = 0
        req = urllib.request.Request(row["Url"], headers=UA)
        with urllib.request.urlopen(req, timeout=300) as resp:
            with gzip.GzipFile(fileobj=resp) as gz:
                for line in gz:
                    scanned += 1
                    feat = json.loads(line)
                    ring = feat["geometry"]["coordinates"][0]
                    lon = sum(p[0] for p in ring) / len(ring)
                    lat = sum(p[1] for p in ring) / len(ring)
                    for r, bb in zip(roads, bboxes):
                        if not (bb[0] <= lon <= bb[2] and bb[1] <= lat <= bb[3]):
                            continue
                        dist, along, side = r["corridor"].nearest(lon, lat, r["bldRadiusM"])
                        if dist <= r["bldRadiusM"]:
                            h = feat["properties"].get("height", -1)
                            r["_ms"].append({
                                "lon": round(lon, 6), "lat": round(lat, 6),
                                "distM": round(along), "side": side,
                                "levels": None, "name": None,
                                "source": "microsoft-mlbf",
                                **({"heightM": round(h, 1)} if h and h > 0 else {}),
                                "_offM": round(dist)})
                            kept += 1
        provenance.append({"quadkey": qk, "size": row["Size"],
                           "uploadDate": row["UploadDate"],
                           "footprintsScanned": scanned, "keptNearRoutes": kept})
        print(f"  MS tile {qk}: scanned {scanned}, kept {kept}", flush=True)
    return provenance

# ------------------------------------------------------- spawn / regions
# Candidate fast-travel points: (display name, kind, Nominatim query).
# Coordinates come only from the Nominatim/OSM result; offM is measured
# against the built route, and "ready" requires offM <= 300 m.
SPAWN_CANDIDATES = {
    "hayjat": [
        ("هيجة العبد", "landmark", "هيجة العبد اليمن"),
        ("المقاطرة", "town", "المقاطرة لحج اليمن"),
        ("طور الباحة", "town", "طور الباحة لحج اليمن"),
    ],
    "taizcity": [
        ("عصيفرة", "neighborhood", "عصيفرة تعز اليمن"),
        ("التحرير", "neighborhood", "شارع التحرير تعز اليمن"),
        ("شارع جمال عبد الناصر", "landmark", "شارع جمال عبد الناصر تعز اليمن"),
        ("جولة وادي القاضي", "landmark", "جولة وادي القاضي تعز اليمن"),
        ("الروضة", "neighborhood", "الروضة تعز اليمن"),
        ("حوض الأشراف", "neighborhood", "حوض الأشراف تعز اليمن"),
        ("باب موسى", "landmark", "باب موسى تعز اليمن"),
        ("بير باشا", "neighborhood", "بير باشا تعز اليمن"),
        ("الحصب", "neighborhood", "الحصب تعز اليمن"),
        ("الجحملية", "neighborhood", "الجحملية تعز اليمن"),
    ],
    "sabr": [
        ("قلعة القاهرة", "landmark", "قلعة القاهرة تعز اليمن"),
        ("الحوبان", "neighborhood", "الحوبان تعز اليمن"),
        ("صبر الموادم", "district", "مديرية صبر الموادم تعز اليمن"),
        ("جبل العروس — صبر", "landmark", "جبل العروس صبر تعز اليمن"),
        ("مشرعة وحدنان", "district", "مديرية مشرعة وحدنان تعز اليمن"),
    ],
    "turbah": [
        ("تعز — المركز", "town", "تعز اليمن"),
        ("النشمة", "town", "النشمة تعز اليمن"),
        ("ذبحان", "town", "ذبحان الشمايتين تعز اليمن"),
        ("شرجب", "town", "شرجب الشمايتين تعز اليمن"),
        ("العزاعز", "town", "العزاعز الشمايتين تعز اليمن"),
        ("التربة — المركز", "market", "التربة الشمايتين تعز اليمن"),
        ("المنصورة — الشمايتين", "market", "المنصورة الشمايتين تعز اليمن"),
        ("السمسرة — الشمايتين", "market", "السمسرة الشمايتين تعز اليمن"),
        ("الصافية — الشمايتين", "market", "الصافية الشمايتين تعز اليمن"),
        ("سوق السبت — الشمايتين", "market", "سوق السبت الشمايتين تعز اليمن"),
    ],
    "thirah": [
        ("عقبة ثرة", "landmark", "عقبة ثرة اليمن"),
        ("لودر", "town", "لودر أبين اليمن"),
        ("مكيراس", "town", "مكيراس البيضاء اليمن"),
    ],
    "dhamar": [
        ("حزيز", "town", "حزيز صنعاء اليمن"),
        ("معبر", "town", "معبر ذمار اليمن"),
        ("جامعة ذمار", "landmark", "جامعة ذمار اليمن"),
        ("مدينة ذمار", "town", "مدينة ذمار اليمن"),
    ],
}

# The 23 districts of Taiz governorate: (name, linked road id or None).
# status "ready" only where a built route + near-route spawn exist;
# everything else is "planned" with a documented centre coordinate.
TAIZ_DISTRICTS = [
    ("القاهرة", ("taizcity", "عصيفرة")),
    ("المظفر", ("taizcity", "شارع جمال عبد الناصر")), ("صالة", None),
    ("التعزية", None), ("صبر الموادم", ("sabr", "جبل العروس — صبر")),
    ("مشرعة وحدنان", None),
    ("المسراخ", None), ("الشمايتين", ("turbah", "التربة — المركز")),
    ("المواسط", None),
    ("المعافر", ("turbah", "النشمة")), ("جبل حبشي", None), ("مقبنة", None),
    ("شرعب السلام", None), ("شرعب الرونة", None), ("ماوية", None),
    ("دمنة خدير", None), ("الصلو", None), ("حيفان", None),
    ("سامع", None), ("الوازعية", None), ("موزع", None),
    ("المخا", None), ("ذباب", None),
]


def fetch_spawn_points(roads):
    for road in roads:
        spawns = []
        for name, kind, query in SPAWN_CANDIDATES.get(road["id"], []):
            hits = nominatim(query)
            if not hits:
                spawns.append({"nameAr": name, "kind": kind, "lon": None,
                               "lat": None, "distM": None, "offM": None,
                               "ready": False, "source": "OSM/Nominatim",
                               "note": f"no Nominatim result for: {query}"})
                continue
            core = name.split("—")[0].strip()
            h = next((x for x in hits
                      if core in x["name"].split(",")[0]), hits[0])
            off, along, _side = road["corridor"].nearest(
                h["lon"], h["lat"], max_dist=200000.0)
            spawns.append({
                "nameAr": name, "kind": kind,
                "lon": round(h["lon"], 6), "lat": round(h["lat"], 6),
                "distM": round(along), "offM": round(off),
                "ready": bool(off <= 300),
                "source": "OSM/Nominatim",
                "osmName": h["name"]})
        road["spawnPoints"] = spawns
        ready = [s["nameAr"] for s in spawns if s["ready"]]
        print(f"  {road['id']}: spawns ready {len(ready)}/{len(spawns)} "
              f"{ready}", flush=True)


def fetch_regions(roads):
    by_id = {r["id"]: r for r in roads}
    regions = []
    for name, link in TAIZ_DISTRICTS:
        road_id, spawn_name = link if link else (None, None)
        hits = nominatim(f"مديرية {name} تعز اليمن")
        centre = None
        if hits:
            centre = {"lon": round(hits[0]["lon"], 6),
                      "lat": round(hits[0]["lat"], 6),
                      "osmName": hits[0]["name"]}
        spawn = None
        if road_id and road_id in by_id:
            ready = [s for s in by_id[road_id]["spawnPoints"]
                     if s["ready"] and s["nameAr"] == spawn_name]
            if ready:
                spawn = {"roadId": road_id, "spawnNameAr": ready[0]["nameAr"],
                         "distM": ready[0]["distM"]}
        regions.append({
            "nameAr": name, "governorate": "تعز", "centre": centre,
            "status": "ready" if spawn else "planned",
            "roadId": road_id if spawn else None,
            "spawn": spawn,
            "source": "OSM/Nominatim"})
    return regions


# ------------------------------------------------------------------- roads

ROADS = [
    {"id": "hayjat", "region": "taiz", "nameAr": "هيجة العبد — تعز/لحج",
     "kind": "overpass", "wayIds": [118255772], "stepM": 30,
     "poiRadiusM": 500, "bldRadiusM": 180},
    {"id": "taizcity", "region": "taiz",
     "nameAr": "شوارع تعز — عصيفرة والتحرير وجمال ووادي القاضي",
     "kind": "osrm", "stepM": 25, "poiRadiusM": 300, "bldRadiusM": 150,
     "waypoints": [(13.59515, 44.01354), (13.58841, 44.01639),
                   (13.57760, 44.01270), (13.57799, 43.99876)]},
    {"id": "sabr", "region": "taiz", "nameAr": "طريق جبل صبر — تعز",
     "kind": "osrm", "stepM": 30, "poiRadiusM": 500, "bldRadiusM": 180,
     "waypoints": [(13.57483, 44.01482), (13.51907, 44.05240)]},
    {"id": "turbah", "region": "taiz", "nameAr": "خط تعز – التربة",
     "kind": "osrm", "stepM": 100, "poiRadiusM": 500, "bldRadiusM": 180,
     "waypoints": [(13.57522, 44.02153), (13.21270, 44.12415)]},
    {"id": "thirah", "region": "abyan-albayda",
     "nameAr": "عقبة ثرة — أبين/البيضاء",
     "kind": "overpass", "stepM": 30, "poiRadiusM": 500, "bldRadiusM": 180,
     "wayIds": [56125040, 1271999672, 1271999671, 1242227258, 27054535],
     "sliceM": [12300, 21520]},
    {"id": "dhamar", "region": "sanaa-dhamar", "nameAr": "حزيز – ذمار",
     "kind": "osrm", "stepM": 100, "poiRadiusM": 500, "bldRadiusM": 180,
     "waypoints": [(15.26210, 44.25504), (14.58076, 44.37536)]},
]

NOMINATIM_CHECKS = ["هيجة العبد اليمن", "عقبة ثرة اليمن", "تعز اليمن",
                    "شارع التحرير تعز", "التربة تعز اليمن",
                    "حزيز صنعاء اليمن", "جامعة ذمار"]


def main():
    fetched = datetime.datetime.now(datetime.timezone.utc).isoformat()
    print("Nominatim verification...")
    checks = {q: nominatim(q) for q in NOMINATIM_CHECKS}

    roads = []
    for spec in ROADS:
        print(f"Road {spec['id']}...", flush=True)
        verify = {}
        if spec["kind"] == "osrm":
            raw, osrm_km, names = osrm_route(spec["waypoints"])
            verify = {"method": "OSRM driving route",
                      "waypointsLatLon": spec["waypoints"],
                      "osrmLengthKm": round(osrm_km, 3),
                      "streetNamesFromSteps": names}
        else:
            raw, way_meta = overpass_way_chain(spec["wayIds"])
            verify = {"method": "Overpass OSM way geometry (chain)",
                      "ways": way_meta,
                      "chainLengthKm": round(cumdist(raw)[-1] / 1000, 3)}
            if "sliceM" in spec:
                raw = slice_by_distance(raw, *spec["sliceM"])
                verify["sliceOfChainM"] = spec["sliceM"]
            # OSRM cross-check on the same endpoints (documents detours)
            try:
                _, km, _ = osrm_route([(raw[0][1], raw[0][0]),
                                       (raw[-1][1], raw[-1][0])])
                verify["osrmEndpointCheckKm"] = round(km, 3)
            except Exception as exc:  # noqa: BLE001
                verify["osrmEndpointCheckError"] = str(exc)
        pts = resample(raw, spec["stepM"])
        ele = smooth(elevations(pts), 5)
        length_km = cumdist(raw)[-1] / 1000
        if spec["kind"] == "osrm":
            verify["geometryLengthKm"] = round(length_km, 3)
            length_km = verify["osrmLengthKm"]
        road = {
            "id": spec["id"], "region": spec["region"],
            "nameAr": spec["nameAr"],
            "lengthKm": round(length_km, 3),
            "descentM": round(max(ele) - min(ele)),
            "eleStartM": round(ele[0]), "eleEndM": round(ele[-1]),
            "eleMaxM": round(max(ele)), "eleMinM": round(min(ele)),
            "hairpinsCounted": count_hairpins(resample(raw, 25)),
            "sampleStepM": spec["stepM"],
            "points": [[round(lon, 6), round(lat, 6), round(e)]
                       for (lon, lat), e in zip(pts, ele)],
            "verification": verify,
            "_rawPts": raw, "_ms": [],
            "bldRadiusM": spec["bldRadiusM"],
            "corridor": Corridor(raw),
        }
        roads.append(road)
        print(f"  {length_km:.2f} km, {len(pts)} pts, ele "
              f"{ele[0]:.0f}->{ele[-1]:.0f}, descent(max-min) "
              f"{max(ele)-min(ele):.0f} m, hairpins {road['hairpinsCounted']}",
              flush=True)

    print("Overpass POIs + OSM buildings per road...", flush=True)
    for spec, road in zip(ROADS, roads):
        pois, blds = fetch_osm_pois_buildings(
            road["_rawPts"], spec["poiRadiusM"], spec["bldRadiusM"])
        corr = road["corridor"]
        kept_pois, seen = [], set()
        for p in pois:
            if p["_osm"] in seen:
                continue
            seen.add(p["_osm"])
            dist, along, side = corr.nearest(p["lon"], p["lat"], spec["poiRadiusM"])
            if dist <= spec["poiRadiusM"]:
                kept_pois.append({"name": p["name"], "type": p["type"],
                                  "lon": p["lon"], "lat": p["lat"],
                                  "distM": round(along), "side": side})
        road["pois"] = sorted(kept_pois, key=lambda p: p["distM"])
        osm_b = []
        for b in blds:
            dist, along, side = corr.nearest(b["lon"], b["lat"], spec["bldRadiusM"])
            if dist <= spec["bldRadiusM"]:
                osm_b.append({**b, "distM": round(along), "side": side,
                              "_offM": round(dist)})
        road["_osmBuildings"] = osm_b
        print(f"  {road['id']}: {len(road['pois'])} POIs, "
              f"{len(osm_b)} OSM buildings", flush=True)

    print("Spawn points + Taiz districts (Nominatim)...", flush=True)
    fetch_spawn_points(roads)
    regions = fetch_regions(roads)

    print("Microsoft building footprints (streaming quadkey tiles)...",
          flush=True)
    ms_provenance = fetch_microsoft_buildings(roads)

    for road in roads:
        # merge: OSM first (names/levels), drop MS footprints within 8 m
        merged = list(road["_osmBuildings"])
        grid = {}
        for b in merged:
            grid.setdefault((round(b["lon"] * 10000), round(b["lat"] * 10000)),
                            []).append(b)
        ms_kept = 0
        for b in road["_ms"]:
            gx, gy = round(b["lon"] * 10000), round(b["lat"] * 10000)
            dup = any(hav((b["lon"], b["lat"]), (o["lon"], o["lat"])) < 8
                      for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                      for o in grid.get((gx + dx, gy + dy), ()))
            if not dup:
                merged.append(b)
                ms_kept += 1
        merged.sort(key=lambda b: b["distM"])
        road["buildings"] = merged
        road["buildingStats"] = {
            "osm": len(road["_osmBuildings"]),
            "microsoftNearRoute": len(road["_ms"]),
            "microsoftKeptAfterDedupe": ms_kept,
            "total": len(merged),
            "corridorRadiusM": road["bldRadiusM"]}
        print(f"  {road['id']}: buildings total {len(merged)} "
              f"(OSM {len(road['_osmBuildings'])}, MS kept {ms_kept})",
              flush=True)
        for k in ("_rawPts", "_ms", "_osmBuildings", "corridor", "bldRadiusM"):
            road.pop(k, None)

    doc = {
        "meta": {
            "fetched": fetched,
            "sources": [
                "OpenStreetMap (Nominatim, OSRM router.project-osrm.org, "
                "Overpass API) — road geometry, street names, POIs, "
                "OSM buildings",
                "OpenTopoData srtm30m (NASA SRTM 30m) — elevations",
                "Microsoft Global ML Building Footprints "
                "(dataset-links.csv, RepublicofYemen quadkey tiles) — "
                "building footprint centroids near routes",
            ],
            "licenses": [
                "OpenStreetMap data: ODbL 1.0, (c) OpenStreetMap "
                "contributors — attribution required, share-alike for "
                "derived databases",
                "SRTM elevation via OpenTopoData: NASA SRTM is public "
                "domain; OpenTopoData API terms apply to the service",
                "Microsoft Global ML Building Footprints: CDLA "
                "Permissive 2.0 — attribution to Microsoft required",
            ],
            "notes": [
                "points are [lon, lat, eleM], resampled by interpolation "
                "along the real OSM/OSRM geometry; ele is SRTM30 smoothed "
                "with a 5-point moving average (cliff faces make raw SRTM "
                "noisy at 25-30 m spacing)",
                "descentM = eleMaxM - eleMinM over the segment; "
                "eleStartM/eleEndM give the direction of travel as stored",
                "distM = metres along the route from its first point; "
                "side = +1 right / -1 left of travel direction; "
                "_offM = perpendicular distance from route centreline",
                "hairpinsCounted = cumulative heading reversals >=110 "
                "degrees on 25 m resampling (a reproducible proxy, not an "
                "official count)",
                "building levels/name only where OSM has them; Microsoft "
                "heightM only where height > 0 (Yemen tiles mostly -1 = "
                "unknown, so heightM is usually absent)",
                "Overture Maps buildings not fetched: Parquet on S3 needs "
                "duckdb/pyarrow, unavailable here; Microsoft footprints "
                "used instead",
            ],
            "nominatimChecks": checks,
            "microsoftTiles": ms_provenance,
        },
        "regions": regions,
        "roads": roads,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {OUT} ({os.path.getsize(OUT)} bytes)")
    for r in roads:
        named = sum(1 for p in r["pois"] if p["name"])
        print(f"{r['id']:9s} region={r['region']:14s} "
              f"{r['lengthKm']:7.2f} km pts={len(r['points']):4d} "
              f"descent={r['descentM']:4d} m hairpins={r['hairpinsCounted']:3d} "
              f"pois={len(r['pois']):4d} (named {named}) "
              f"buildings={len(r['buildings'])} {r['buildingStats']}")


if __name__ == "__main__":
    sys.exit(main())
