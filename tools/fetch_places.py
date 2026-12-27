"""Places the game's map adds to OpenStreetMap's: worship places, filling stations, markets, banks, eateries and
neighbourhood names in the Ilorin box. Writes data/places/ilorin.json, which tools/build_zone.py reads.

    python tools/fetch_places.py data/places/ilorin.json [--report names.csv]

Sources (licences in data/places/README.md):
- GRID3 Nigeria points of interest and settlement names, surveyed on the ground.
- Overture Maps places, mostly from businesses' own pages, so only well-supported ones are kept: a confidence of
  MIN_CONFIDENCE or more, and not a spot that several places share (that is an address looked up, not a location).

The file holds what each place is, never what it is called: businesses in the game carry no real names. Only the
neighbourhoods have names. `--report` writes the names to a separate file for a person to check.

Needs pyarrow and shapely (Overture is read straight from its public store).
"""
import argparse
import collections
import csv
import json
import math
import os
import re
import urllib.parse
import urllib.request

BOX = (4.45, 8.40, 4.64, 8.56)
KX, KY = math.cos(math.radians(8.485)) * 111320, 110540
OVERTURE = "overturemaps-us-west-2/release/2026-11-18.0/theme=places/type=place/"
GRID3 = "https://services3.arcgis.com/BU6Aadhn6tbBEdyk/arcgis/rest/services/{}/FeatureServer/0/query?"
GRID3_LAYERS = [("mosque", "Mosques_in_Nigeria"), ("church", "Churches_in_Nigeria"), ("fuel", "Map"),
                ("market", "Markets_in_Nigeria"), ("area", "Settlements_in_Nigeria")]
MIN_CONFIDENCE = 0.6
SHARED = 3  # this many places on one spot: an address lookup
MERGE = 40.0  # metres: two of a kind this close are one place
CATEGORY = {"gas_station": "fuel", "bank_or_credit_union": "bank", "restaurant": "eatery", "casual_eatery": "eatery",
            "fast_food_restaurant": "eatery", "cafe": "eatery"}
CHURCH = re.compile(r"\b(church|chapel|cathedral|parish|assembly|tabernacle|rccg|cac|ecwa|baptist|anglican)\b", re.I)
MOSQUE = re.compile(r"mosque|masjid", re.I)
# Offices, schools and groups that are not a building people pray in.
NOT_WORSHIP = re.compile(r"school|academy|college|province|region|youth|choir|fellowship|student|foundation|welfare"
                         r"|radio|media|ministries international|campus|court", re.I)
# Wards and numbered parts of them, and names of the whole city: not what people call their neighbourhood.
NOT_AREA = re.compile(r"\d|\b(I|II|III)$|^(Ilorin|Are|Akanbi|Balogun Fulani|Okorin|Egbegila)$")
AREA_PART = re.compile(r" (Ilorin (West|South|East))$")  # the council area's name, tacked on
NOT_EATERY = re.compile(r"hotel|filling station|courtyard", re.I)


def grid3(layer):
    q = urllib.parse.urlencode({"where": "1=1", "geometry": ",".join(map(str, BOX)), "geometryType": "esriGeometryEnvelope",
                                "inSR": 4326, "outSR": 4326, "outFields": "*", "f": "geojson"})
    with urllib.request.urlopen(GRID3.format(layer) + q, timeout=60) as r:
        return json.load(r)["features"]


def overture():
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import shapely
    f, b = pc.field, BOX
    inside = ((f("bbox", "xmin") < b[2]) & (f("bbox", "xmax") > b[0]) & (f("bbox", "ymin") < b[3]) & (f("bbox", "ymax") > b[1]))
    store = fs.S3FileSystem(anonymous=True, region="us-west-2")
    rows = ds.dataset(OVERTURE, filesystem=store).to_table(
        filter=inside, columns=["names", "basic_category", "confidence", "operating_status", "geometry"]).to_pylist()
    for r in rows:
        p = shapely.from_wkb(r["geometry"])
        yield p.x, p.y, (r["names"] or {}).get("primary") or "", r["basic_category"], r["confidence"], r["operating_status"]


def kind_of(name, category):
    if MOSQUE.search(name):
        return None if NOT_WORSHIP.search(name) else "mosque"
    if category in ("christian_place_of_worship", "religious_organization"):
        return "church" if CHURCH.search(name) and not NOT_WORSHIP.search(name) else None
    kind = CATEGORY.get(category)
    return None if kind == "eatery" and NOT_EATERY.search(name) else kind


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--report")
    a = ap.parse_args()
    found = []
    for kind, layer in GRID3_LAYERS:
        for f in grid3(layer):
            p = f["properties"]
            name = (p.get("name") or p.get("set_name") or p.get("market_nam") or p.get("poi_name") or "").strip()
            if kind == "area":
                if NOT_AREA.search(name):
                    continue
                name = AREA_PART.sub("", name)
            found.append((kind, *f["geometry"]["coordinates"][:2], "grid3", name))
    rows = list(overture())
    spots = collections.Counter((round(x, 5), round(y, 5)) for x, y, *_ in rows)
    for x, y, name, category, confidence, status in sorted(rows, key=lambda r: (-r[4], r[0], r[1])):
        kind = kind_of(name, category)
        if not kind or confidence < MIN_CONFIDENCE or spots[(round(x, 5), round(y, 5))] >= SHARED or status == "permanently_closed":
            continue
        found.append((kind, x, y, "overture", name))
    kept = []
    for p in found:
        # A neighbourhood listed twice shares its name; other places share only their spot.
        if not any(q[0] == p[0] and (q[4] == p[4] if p[0] == "area" else
                                     math.hypot((q[1] - p[1]) * KX, (q[2] - p[2]) * KY) < MERGE) for q in kept):
            kept.append(p)
    kept.sort(key=lambda p: (p[0], p[3], p[1], p[2]))
    # One line each, so a change shows as a line.
    lines = [json.dumps([k, round(x, 6), round(y, 6), s] + ([n] if k == "area" else []), ensure_ascii=False) for k, x, y, s, n in kept]
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8", newline="\n") as fh:
        fh.write('{"box": %s, "places": [\n%s\n]}\n' % (json.dumps(BOX), ",\n".join(lines)))
    if a.report:
        with open(a.report, "w", encoding="utf-8-sig", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["kind", "name", "latitude", "longitude", "source"])
            w.writerows([k, n, round(y, 6), round(x, 6), s] for k, x, y, s, n in kept)
    print(collections.Counter((p[0], p[3]) for p in kept))


if __name__ == "__main__":
    main()
