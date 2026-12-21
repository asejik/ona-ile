"""Fetches the open data that makes a zone look like the real place, and writes it in a small file the zone
build reads with the standard library alone (no extra packages in CI).

    python -I tools/fetch_zone_data.py data/enrich/<zone>.json[.gz] [--cache <folder>]
    python -I tools/fetch_zone_data.py data/enrich/<zone>.json[.gz] --cover-only   (land cover alone)
    python -I tools/fetch_zone_data.py data/enrich/ilorin.json.gz --fill-heights-from data/enrich/zone1-post-office.json

The zone (and its box) is picked by the output file's name, as in tools/build_zone.py: `zone1-post-office` or
`ilorin` (Map C3a: the whole city box). A name ending in .gz is written gzipped.

Needs, on the developer's machine only (not game dependencies, not used by CI):
    pip install overturemaps==2.1.2 rasterio==1.5.2 shapely==2.2.0

What it reads, for the zone's box only:
- Overture Maps buildings (release 2026-11-18.0): OpenStreetMap footprints, plus Google Open Buildings and
  Microsoft ML Buildings where OpenStreetMap has none.
- Google Open Buildings 2.5D Temporal (2023): building height, matched to each footprint.
- Meta/WRI high-resolution canopy height (1 m): where trees stand and how tall they are.
- ESA WorldCover 2021 (10 m): grass, bush, trees, farmland, built-up and bare ground, for the ground's colour.

Heights are read one stored block at a time (busiest first, up to HEIGHT_BLOCKS) and canopy in strips
(CANOPY_BAND), so the city box fits in memory and each part of the source files is downloaded once.

Licences and credits: see data/enrich/README.md.
"""
import argparse
import gzip
import heapq
import json
import math
import os
import subprocess
import sys
import time
import urllib.request

import numpy as np
import pyarrow.parquet as pq
import rasterio
import shapely
from rasterio.warp import transform, transform_bounds
from rasterio.windows import Window, from_bounds

# The zones' boxes (left, bottom, right, top), as in tools/build_zone.py.
BOXES = {
    "zone1-post-office": (4.550, 8.476, 4.572, 8.494),
    "ilorin": (4.45, 8.40, 4.64, 8.56),
}
OVERTURE_RELEASE = "2026-11-18.0"
HEIGHT_MANIFEST = ("https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/"
                   "11_EPSG_32631_2023_06_30.json")
CANOPY_LEVEL = 9  # the canopy map's tiles are Bing quadkeys of this level
CANOPY_URL = "/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{}.tif"
HEIGHT_RES = 2.0  # metres: the height data is only sharp to about 4 m
HEIGHT_TILE = 12500  # metres: each height file's side (25,000 pixels of 0.5 m)
HEIGHT_BLOCK = 256  # metres: each file's stored blocks (512 pixels); the files' overviews are unusable (their
# averaging mixed in the -99 no-data value), so full-detail blocks are read
# Blocks with data read at most (None: all). Owner (2026-12-20) chose the 1,000 busiest for the city, but a block
# costs about 2.5 MB (float32 barely compresses), so the read stopped within the approved download at 143 with
# data (200 read, about 0.5 GB): the dense centre. Zone 1 keeps its own real heights (--fill-heights-from).
HEIGHT_BLOCKS = {"zone1-post-office": None, "ilorin": 143}
TREE_CELL = 6  # canopy pixels (about 6 m) per tree
TREE_MIN = 3  # metres: lower canopy is bushes and grass
# Map C3a (owner, 2026-12-20): trees at full density in town; in bush and farmland one tree per THIN x THIN
# tree cells (the tallest), so the city's tiles stay in budget. Town is any ground within TOWN_REACH of a
# built-up land-cover cell.
THIN = 3
TOWN_REACH = 6  # land-cover cells (about 60 m)
# The canopy files are stored in rows one pixel tall across the whole 78 km tile, so canopy is read in strips
# the full width of the box, each row once.
CANOPY_BAND = 0.01  # degrees of latitude per strip
COVER_URL = ("/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
             "ESA_WorldCover_10m_2021_v200_N06E003_Map.tif")
COVER_MARGIN = 0.004  # degrees (about 440 m) past the box, under the hazy edge of the ground
# WorldCover classes as one letter each: trees, shrub, grass, crops, built-up, bare, water, wetland.
COVER_CODES = {10: "t", 20: "s", 30: "g", 40: "c", 50: "b", 60: "e", 80: "w", 90: "m", 95: "m"}
GDAL = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
            GDAL_HTTP_MULTIRANGE="YES")
SOURCE = {"OpenStreetMap": "o", "Google Open Buildings": "g", "Microsoft ML Buildings": "m"}


def zone_of(out):
    name = os.path.basename(out).split(".")[0]
    if name not in BOXES:
        sys.exit(f"unknown zone {name!r}: expected one of {', '.join(BOXES)}")
    return name


def overture_buildings(box, cache):
    """Footprints as (source letter, [rings of (lon, lat)]), in Overture's order."""
    path = os.path.join(cache, "buildings.parquet")
    if not os.path.exists(path):
        bbox = ",".join(str(v) for v in box)
        subprocess.run(["overturemaps", "download", f"--bbox={bbox}", "-r", OVERTURE_RELEASE, "-f", "geoparquet",
                        "-t", "building", "-o", path], check=True)
    t = pq.read_table(path, columns=["geometry", "sources"])
    out = []
    for wkb, sources in zip(t.column("geometry").to_pylist(), t.column("sources").to_pylist()):
        g = shapely.from_wkb(wkb)
        polys = [g] if g.geom_type == "Polygon" else list(g.geoms)
        src = SOURCE.get(((sources or [{}])[0] or {}).get("dataset"), "?")
        out.append((src, [list(p.exterior.coords) for p in polys]))
    return out


def retry(read, tries=4):
    """A read over the network, tried again when a connection drops part-way."""
    for k in range(tries):
        try:
            return read()
        except rasterio.errors.RasterioIOError as e:
            if k == tries - 1:
                raise
            print(f"read failed ({e}); trying again", file=sys.stderr)
            time.sleep(5 * (k + 1))


def height_sources(manifest, box):
    """The height files over the box: (uri, left, top) in UTM zone 31N, each 12.5 km square of 0.5 m pixels."""
    base = manifest["uriPrefix"].replace("gs://", "/vsicurl/https://storage.googleapis.com/")
    x0, y0, x1, y1 = transform_bounds("EPSG:4326", "EPSG:32631", *box)
    out = []
    for s in manifest["tilesets"][0]["sources"]:
        t, d = s["affineTransform"], s["dimensions"]
        tx0, ty1 = t["translateX"], t["translateY"]
        tx1, ty0 = tx0 + d["width"] * t["scaleX"], ty1 + d["height"] * t["scaleY"]
        if tx0 < x1 and tx1 > x0 and ty0 < y1 and ty1 > y0:
            out.append((base + s["uris"][0], tx0, ty1))
    return out


def heights(manifest, box, middles, limit, cache_path=None):
    """Each footprint's height from Google's 2023 data: the median of confident height pixels within about 5 m
    of its middle, or None. The files are read one stored block (HEIGHT_BLOCK m square) at a time, the block
    holding the most footprints still without a height first, until `limit` blocks with data have been read
    (see HEIGHT_BLOCKS)."""
    sources = height_sources(manifest, box)
    xs, ys = transform("EPSG:4326", "EPSG:32631", [m[0] for m in middles], [m[1] for m in middles])
    blocks = {}
    for i, (ux, uy) in enumerate(zip(xs, ys)):
        for si, (_, tx0, ty1) in enumerate(sources):
            bc, br = int((ux - tx0) // HEIGHT_BLOCK), int((ty1 - uy) // HEIGHT_BLOCK)
            if 0 <= bc < -(-HEIGHT_TILE // HEIGHT_BLOCK) and 0 <= br < -(-HEIGHT_TILE // HEIGHT_BLOCK):
                blocks.setdefault((si, bc, br), []).append(i)
    out = [None] * len(middles)
    done = set()
    read = with_data = 0
    # Blocks already read are kept in the cache folder, so a run that stops doesn't read them again.
    if cache_path and os.path.exists(cache_path):
        c = read_doc(cache_path)
        done = {tuple(k) for k in c["done"]}
        for i, h in c["heights"].items():
            out[int(i)] = h
        read, with_data = c["read"], c["with_data"]

    def save():
        if cache_path:
            write_doc(cache_path, {"done": sorted(done), "read": read, "with_data": with_data,
                                   "heights": {str(i): h for i, h in enumerate(out) if h is not None}})
    heap = [(-len(v), k) for k, v in blocks.items() if k not in done]
    heapq.heapify(heap)
    step = round(HEIGHT_RES / 0.5)
    while heap and (limit is None or with_data < limit):
        _, key = heapq.heappop(heap)
        todo = [i for i in blocks[key] if out[i] is None]
        if not todo:
            continue
        if heap and len(todo) < -heap[0][0]:
            heapq.heappush(heap, (-len(todo), key))  # others now need it more
            continue
        uri, tx0, ty1 = sources[key[0]]
        bx0, by1 = tx0 + key[1] * HEIGHT_BLOCK, ty1 - key[2] * HEIGHT_BLOCK
        size = round(HEIGHT_BLOCK / 0.5)

        def read_block():
            with rasterio.open(uri) as ds:  # the last blocks of a file are cut short at its edge
                c0, r0 = key[1] * size, key[2] * size
                return ds.read([2, 3], window=Window(c0, r0, min(size, ds.width - c0), min(size, ds.height - r0)))
        a = retry(read_block)
        read += 1
        # Every 4th 0.5 m pixel: a 2 m grid, as the height data is only sharp to about 4 m.
        hh = np.nan_to_num(a[0][step // 2::step, step // 2::step])
        pp = np.nan_to_num(a[1][step // 2::step, step // 2::step])
        got = False
        for i in todo:
            c, r = int((xs[i] - bx0) / HEIGHT_RES), int((by1 - ys[i]) / HEIGHT_RES)
            win = (slice(max(r - 2, 0), r + 3), slice(max(c - 2, 0), c + 3))
            ok = pp[win] > 0.35
            if ok.any():
                out[i] = round(float(np.median(hh[win][ok])), 1)
                got = True
        with_data += got
        done.add(key)
        if read % 50 == 0:
            save()
            print(f"height blocks read {read}, with data {with_data}, footprints with height "
                  f"{sum(h is not None for h in out)}", file=sys.stderr)
    save()
    return out


def quadkey(lon, lat, level=CANOPY_LEVEL):
    """The Bing quadkey of the tile holding a point."""
    n = 2 ** level
    x = int((lon + 180) / 360 * n)
    s = math.sin(math.radians(lat))
    y = int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)
    return "".join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(level - 1, -1, -1))


def canopy_tiles(box):
    return sorted({quadkey(lon, lat) for lon in (box[0], box[2]) for lat in (box[1], box[3])})


class Town:
    """Whether a point is in town: within TOWN_REACH cells of built-up land cover."""

    def __init__(self, land):
        rows, cols = land["rows"], land["cols"]
        built = np.frombuffer(land["cells"].encode(), "u1").reshape(rows, cols) == ord("b")
        r = TOWN_REACH
        c = np.pad(built.astype("int32"), r).cumsum(0).cumsum(1)
        c = np.pad(c, ((1, 0), (1, 0)))
        k = 2 * r + 1
        self.near = (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) > 0
        self.west, self.north, self.step = land["west"], land["north"], land["step"]

    def __call__(self, lon, lat):
        i, j = int((self.north - lat) / self.step), int((lon - self.west) / self.step)
        if 0 <= i < self.near.shape[0] and 0 <= j < self.near.shape[1]:
            return bool(self.near[i, j])
        return True


def trees(box, tiles, town):
    """One tree per 6 m cell where the canopy is at least 3 m tall, thinned outside town: [lon, lat, height]."""
    out = []
    for tile in tiles:
        with rasterio.open(CANOPY_URL.format(tile)) as ds:
            b = transform_bounds("EPSG:4326", ds.crs, *box)
            l, bo, r, t = ds.bounds
            if b[2] <= l or b[0] >= r or b[3] <= bo or b[1] >= t:
                continue
            win = from_bounds(max(b[0], l), max(b[1], bo), min(b[2], r), min(b[3], t), ds.transform)
            win = win.round_offsets().round_lengths()
            canopy = ds.read(1, window=win)
            tf = ds.window_transform(win)
            crs = ds.crs
        # The tallest pixel of each 6 m cell.
        rows, cols = canopy.shape[0] // TREE_CELL, canopy.shape[1] // TREE_CELL
        if rows == 0 or cols == 0:
            continue
        blocks = canopy[: rows * TREE_CELL, : cols * TREE_CELL].reshape(rows, TREE_CELL, cols, TREE_CELL)
        blocks = blocks.transpose(0, 2, 1, 3).reshape(rows, cols, TREE_CELL * TREE_CELL)
        top = blocks.max(axis=2)
        arg = blocks.argmax(axis=2)
        ok = (top >= TREE_MIN) & (top < 60)
        # Outside town only the tallest cell of each THIN x THIN group stays.
        tr, tc = -(-rows // THIN), -(-cols // THIN)
        grouped = np.full((tr * THIN, tc * THIN), -1.0, "float32")
        grouped[:rows, :cols] = np.where(ok, top, -1.0)
        g = grouped.reshape(tr, THIN, tc, THIN).transpose(0, 2, 1, 3).reshape(tr, tc, THIN * THIN)
        best = np.zeros((tr * THIN, tc * THIN), bool)
        gi = g.argmax(axis=2)
        gr, gc = np.indices((tr, tc))
        best[gr * THIN + gi // THIN, gc * THIN + gi % THIN] = True
        best = best[:rows, :cols]
        rr, cc = np.nonzero(ok)
        if len(rr) == 0:
            continue
        i, j = np.divmod(arg[rr, cc], TREE_CELL)
        px, py = tf * (cc * TREE_CELL + j + 0.5, rr * TREE_CELL + i + 0.5)
        lons, lats = transform(crs, "EPSG:4326", list(px), list(py))
        hs = top[rr, cc].astype(int)
        keep_best = best[rr, cc]
        for lon, lat, hgt, kb in zip(lons, lats, hs, keep_best):
            if not (box[0] <= lon < box[2] and box[1] <= lat < box[3]):
                continue  # the next piece has it
            if kb or town(lon, lat):
                out.append([round(lon, 6), round(lat, 6), int(hgt)])
    return out


def cover(box):
    """ESA WorldCover classes on its own 10 m grid (1/12000 degree), rows from the north, one letter a cell."""
    w, s, e, n = box[0] - COVER_MARGIN, box[1] - COVER_MARGIN, box[2] + COVER_MARGIN, box[3] + COVER_MARGIN
    with rasterio.open(COVER_URL) as ds:
        win = from_bounds(w, s, e, n, ds.transform).round_offsets().round_lengths()
        a = ds.read(1, window=win)
        tf = ds.window_transform(win)
    cells = "".join(COVER_CODES.get(int(v), "e") for row in a for v in row)
    return {"west": round(tf.c, 7), "north": round(tf.f, 7), "step": tf.a, "cols": int(a.shape[1]),
            "rows": int(a.shape[0]), "cells": cells}


def read_doc(path):
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as f:
        return json.load(f)


def write_doc(path, doc):
    if path.endswith(".gz"):
        # mtime 0, so the same data gives the same file.
        with open(path, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as gz:
            gz.write((json.dumps(doc, separators=(",", ":")) + "\n").encode("utf-8"))
    else:
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            json.dump(doc, f, separators=(",", ":"))
            f.write("\n")


def cover_only(out):
    box = BOXES[zone_of(out)]
    doc = read_doc(out) if os.path.exists(out) else {"box": box, "sources": {}}
    with rasterio.Env(**GDAL):
        doc["cover"] = cover(box)
    doc["sources"]["cover"] = "ESA WorldCover 10 m 2021 v200"
    write_doc(out, doc)
    c = doc["cover"]
    counts = {k: c["cells"].count(k) for k in sorted(set(c["cells"]))}
    print(f"cover {c['cols']}x{c['rows']} {counts}", file=sys.stderr)


def fill_heights(out, src):
    """Gives footprints with no height the height another zone's file has for the same footprint (same
    Overture release, so the same corners): zone 1's real heights carry into the city's file at no cost."""
    doc, other = read_doc(out), read_doc(src)
    known = {tuple(b[2:]): b[1] for b in other["buildings"] if b[1] is not None}
    filled = 0
    for b in doc["buildings"]:
        if b[1] is None and tuple(b[2:]) in known:
            b[1] = known[tuple(b[2:])]
            filled += 1
    write_doc(out, doc)
    print(f"heights filled from {os.path.basename(src)}: {filled}; with height now "
          f"{sum(b[1] is not None for b in doc['buildings'])} of {len(doc['buildings'])}", file=sys.stderr)


def main(out, cache):
    box = BOXES[zone_of(out)]
    os.makedirs(cache, exist_ok=True)
    with rasterio.Env(**GDAL):
        feats = overture_buildings(box, cache)
        land = cover(box)
        town = Town(land)
        manifest = json.load(urllib.request.urlopen(HEIGHT_MANIFEST, timeout=60))
        tiles = canopy_tiles(box)
        middles = []
        for _, rings in feats:
            ring = rings[0]
            middles.append((sum(p[0] for p in ring[:-1]) / (len(ring) - 1),
                            sum(p[1] for p in ring[:-1]) / (len(ring) - 1)))
        # Each canopy strip is kept in the cache folder, so a run that stops doesn't read it again.
        canopy_trees = []
        bands = max(1, round((box[3] - box[1]) / CANOPY_BAND))
        for k in range(bands):
            strip_cache = os.path.join(cache, f"trees-{zone_of(out)}-{k}.json")
            if not os.path.exists(strip_cache):
                print(f"canopy strip {k + 1}/{bands}", file=sys.stderr)
                lat0, lat1 = box[1] + (box[3] - box[1]) * k / bands, box[1] + (box[3] - box[1]) * (k + 1) / bands
                write_doc(strip_cache, retry(lambda: trees((box[0], lat0, box[2], lat1), tiles, town)))
            canopy_trees += read_doc(strip_cache)
        found = heights(manifest, box, middles, HEIGHT_BLOCKS.get(zone_of(out)),
                        os.path.join(cache, f"heights-{zone_of(out)}.json"))
    buildings = []
    for (src, rings), hgt in zip(feats, found):
        for ring in rings:
            flat = []
            for lon, lat in ring:
                flat += [round(lon, 6), round(lat, 6)]
            buildings.append([src, hgt] + flat)
    doc = {
        "box": box,
        "sources": {
            "buildings": f"Overture Maps {OVERTURE_RELEASE}",
            "heights": "Google Open Buildings 2.5D Temporal, 2023",
            "trees": "Meta/WRI high-resolution canopy height v1",
            "cover": "ESA WorldCover 10 m 2021 v200",
        },
        "buildings": buildings,
        "trees": canopy_trees,
        "cover": land,
    }
    write_doc(out, doc)
    counts = {k: sum(b[0] == k for b in buildings) for k in "ogm"}
    print(f"buildings {len(buildings)} {counts}, with height {sum(b[1] is not None for b in buildings)}, "
          f"trees {len(canopy_trees)}", file=sys.stderr)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--cache", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".cache"))
    ap.add_argument("--cover-only", action="store_true")
    ap.add_argument("--fill-heights-from", metavar="OTHER_ZONE_FILE")
    a = ap.parse_args()
    if a.cover_only:
        cover_only(a.out)
    elif a.fill_heights_from:
        fill_heights(a.out, a.fill_heights_from)
    else:
        main(a.out, a.cache)
