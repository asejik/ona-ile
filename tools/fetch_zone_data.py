"""Fetches the open data that makes a zone look like the real place, and writes it in a small file the zone
build reads with the standard library alone (no extra packages in CI).

    python -I tools/fetch_zone_data.py <out.json> [--cache <folder>]
    python -I tools/fetch_zone_data.py <out.json> --cover-only   (adds or refreshes land cover alone)

Needs, on the developer's machine only (not game dependencies, not used by CI):
    pip install overturemaps==2.1.2 rasterio==1.5.2

What it reads, for the zone's box only:
- Overture Maps buildings (release 2026-11-18.0): OpenStreetMap footprints, plus Google Open Buildings and
  Microsoft ML Buildings where OpenStreetMap has none.
- Google Open Buildings 2.5D Temporal (2023): building height, matched to each footprint.
- Meta/WRI high-resolution canopy height (1 m): where trees stand and how tall they are.
- ESA WorldCover 2021 (10 m): grass, bush, trees, farmland, built-up and bare ground, for the ground's colour.

Licences and credits: see data/enrich/README.md.
"""
import argparse
import json
import os
import subprocess
import sys
import urllib.request

import numpy as np
import rasterio
from rasterio.warp import transform, transform_bounds
from rasterio.windows import from_bounds

# Zone 1 (Post Office and Unity Road), as in tools/build_zone.py.
BOX = (4.550, 8.476, 4.572, 8.494)
OVERTURE_RELEASE = "2026-11-18.0"
HEIGHT_MANIFEST = ("https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/"
                   "11_EPSG_32631_2023_06_30.json")
CANOPY_TILES = ["122220132", "122220310"]
CANOPY_URL = "/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{}.tif"
HEIGHT_RES = 2.0  # metres: the height data is only sharp to about 4 m
TREE_CELL = 6  # canopy pixels (about 6 m) per tree
TREE_MIN = 3  # metres: lower canopy is bushes and grass
COVER_URL = ("/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
             "ESA_WorldCover_10m_2021_v200_N06E003_Map.tif")
COVER_MARGIN = 0.004  # degrees (about 440 m) past the box, under the hazy edge of the ground
# WorldCover classes as one letter each: trees, shrub, grass, crops, built-up, bare, water, wetland.
COVER_CODES = {10: "t", 20: "s", 30: "g", 40: "c", 50: "b", 60: "e", 80: "w", 90: "m", 95: "m"}
GDAL = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
            GDAL_HTTP_MULTIRANGE="YES")
SOURCE = {"OpenStreetMap": "o", "Google Open Buildings": "g", "Microsoft ML Buildings": "m"}


def overture_buildings(cache):
    path = os.path.join(cache, "buildings.geojson")
    if not os.path.exists(path):
        bbox = ",".join(str(v) for v in BOX)
        subprocess.run(["overturemaps", "download", f"--bbox={bbox}", "-r", OVERTURE_RELEASE, "-f", "geojson",
                        "-t", "building", "-o", path], check=True)
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]


def height_grid():
    """Google's 2023 building height and presence on a 2 m grid over the box, in UTM zone 31N."""
    m = json.load(urllib.request.urlopen(HEIGHT_MANIFEST, timeout=60))
    base = m["uriPrefix"].replace("gs://", "/vsicurl/https://storage.googleapis.com/")
    x0, y0, x1, y1 = transform_bounds("EPSG:4326", "EPSG:32631", *BOX)
    w, h = int((x1 - x0) / HEIGHT_RES) + 1, int((y1 - y0) / HEIGHT_RES) + 1
    height, presence = np.zeros((h, w), "float32"), np.zeros((h, w), "float32")
    for s in m["tilesets"][0]["sources"]:
        t, d = s["affineTransform"], s["dimensions"]
        tx0, ty1 = t["translateX"], t["translateY"]
        tx1, ty0 = tx0 + d["width"] * t["scaleX"], ty1 + d["height"] * t["scaleY"]
        ix0, iy0, ix1, iy1 = max(x0, tx0), max(y0, ty0), min(x1, tx1), min(y1, ty1)
        if ix0 >= ix1 or iy0 >= iy1:
            continue
        with rasterio.open(base + s["uris"][0]) as ds:
            shape = (2, max(1, round((iy1 - iy0) / HEIGHT_RES)), max(1, round((ix1 - ix0) / HEIGHT_RES)))
            a = ds.read([2, 3], window=from_bounds(ix0, iy0, ix1, iy1, ds.transform), out_shape=shape)
        col, row = round((ix0 - x0) / HEIGHT_RES), round((y1 - iy1) / HEIGHT_RES)
        hh, pp = np.nan_to_num(a[0][: h - row, : w - col]), np.nan_to_num(a[1][: h - row, : w - col])
        sl = (slice(row, row + hh.shape[0]), slice(col, col + hh.shape[1]))
        better = pp > presence[sl]
        height[sl] = np.where(better, hh, height[sl])
        presence[sl] = np.where(better, pp, presence[sl])
    return height, presence, (x0, y1)


def trees():
    """One tree per 6 m cell where the canopy is at least 3 m tall: [lon, lat, height]."""
    out = []
    for tile in CANOPY_TILES:
        with rasterio.open(CANOPY_URL.format(tile)) as ds:
            b = transform_bounds("EPSG:4326", ds.crs, *BOX)
            l, bo, r, t = ds.bounds
            if b[2] <= l or b[0] >= r or b[3] <= bo or b[1] >= t:
                continue
            win = from_bounds(max(b[0], l), max(b[1], bo), min(b[2], r), min(b[3], t), ds.transform)
            win = win.round_offsets().round_lengths()
            canopy = ds.read(1, window=win)
            tf = ds.window_transform(win)
            crs = ds.crs
        xs, ys, hs = [], [], []
        for row in range(0, canopy.shape[0] - TREE_CELL + 1, TREE_CELL):
            for col in range(0, canopy.shape[1] - TREE_CELL + 1, TREE_CELL):
                block = canopy[row:row + TREE_CELL, col:col + TREE_CELL]
                top = int(block.max())
                if TREE_MIN <= top < 60:
                    i, j = divmod(int(block.argmax()), TREE_CELL)
                    x, y = tf * (col + j + 0.5, row + i + 0.5)
                    xs.append(x)
                    ys.append(y)
                    hs.append(top)
        if xs:
            lons, lats = transform(crs, "EPSG:4326", xs, ys)
            out += [[round(a, 6), round(b, 6), hgt] for a, b, hgt in zip(lons, lats, hs)]
    return out


def cover():
    """ESA WorldCover classes on its own 10 m grid (1/12000 degree), rows from the north, one letter a cell."""
    w, s, e, n = BOX[0] - COVER_MARGIN, BOX[1] - COVER_MARGIN, BOX[2] + COVER_MARGIN, BOX[3] + COVER_MARGIN
    with rasterio.open(COVER_URL) as ds:
        win = from_bounds(w, s, e, n, ds.transform).round_offsets().round_lengths()
        a = ds.read(1, window=win)
        tf = ds.window_transform(win)
    cells = "".join(COVER_CODES.get(int(v), "e") for row in a for v in row)
    return {"west": round(tf.c, 7), "north": round(tf.f, 7), "step": tf.a, "cols": int(a.shape[1]),
            "rows": int(a.shape[0]), "cells": cells}


def cover_only(out):
    with open(out, encoding="utf-8") as f:
        doc = json.load(f)
    with rasterio.Env(**GDAL):
        doc["cover"] = cover()
    doc["sources"]["cover"] = "ESA WorldCover 10 m 2021 v200"
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))
        f.write("\n")
    c = doc["cover"]
    counts = {k: c["cells"].count(k) for k in sorted(set(c["cells"]))}
    print(f"cover {c['cols']}x{c['rows']} {counts}", file=sys.stderr)


def main(out, cache):
    os.makedirs(cache, exist_ok=True)
    with rasterio.Env(**GDAL):
        feats = overture_buildings(cache)
        height, presence, (gx, gy) = height_grid()
        canopy_trees = trees()
        land = cover()
    buildings = []
    for f in feats:
        g = f["geometry"]
        rings = [g["coordinates"][0]] if g["type"] == "Polygon" else [p[0] for p in g["coordinates"]]
        src = SOURCE.get(((f["properties"].get("sources") or [{}])[0]).get("dataset"), "?")
        for ring in rings:
            # Height: the median of confident height pixels around the footprint's middle.
            cx = sum(p[0] for p in ring[:-1]) / (len(ring) - 1)
            cy = sum(p[1] for p in ring[:-1]) / (len(ring) - 1)
            (ux,), (uy,) = transform("EPSG:4326", "EPSG:32631", [cx], [cy])
            c, r = int((ux - gx) / HEIGHT_RES), int((gy - uy) / HEIGHT_RES)
            win = (slice(max(r - 2, 0), r + 3), slice(max(c - 2, 0), c + 3))
            ok = presence[win] > 0.35
            hgt = round(float(np.median(height[win][ok])), 1) if ok.any() else None
            flat = []
            for lon, lat in ring:
                flat += [round(lon, 6), round(lat, 6)]
            buildings.append([src, hgt] + flat)
    doc = {
        "box": BOX,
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
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))
        f.write("\n")
    counts = {k: sum(b[0] == k for b in buildings) for k in "ogm"}
    print(f"buildings {len(buildings)} {counts}, with height {sum(b[1] is not None for b in buildings)}, "
          f"trees {len(canopy_trees)}", file=sys.stderr)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--cache", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".cache"))
    ap.add_argument("--cover-only", action="store_true")
    a = ap.parse_args()
    if a.cover_only:
        cover_only(a.out)
    else:
        main(a.out, a.cache)
