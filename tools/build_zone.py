"""
Build a compact, game-ready zone file from an OpenStreetMap JSON export.

Usage:
    python build_zone.py <osm map.json> <output zone.json | zone.js> [overrides.json]

The optional overrides file holds hand-checked fixes (road names, area names); see
content/zones/<id>.overrides.json. Junctions, name plates and signposts (NAV-2, NAV-3) are
computed only when an overrides file is given.

The zone is picked by the output's file name (see ZONES): zone1-post-office.json or ilorin.json. The OSM
export may be gzipped (.json.gz).

Zone 1's OSM export can be downloaded with:
    https://api.openstreetmap.org/api/0.6/map.json?bbox=LEFT,BOTTOM,RIGHT,TOP
The city's comes from the Overpass API; data/osm/README.md has the query.

Map data (c) OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
The game must show that credit wherever this data is used.
"""
import array
import difflib
import gzip
import hashlib
import json
import math
import os
import random
import re
import sys
from collections import defaultdict

# ---- Zone settings (Prologue / Stage 1: Post Office + Unity Road) ----------
BBOX = (4.550, 8.476, 4.572, 8.494)  # zone 1's box: left, bottom, right, top (lon/lat)
# Map C2b: the zones this tool builds, picked by the output file's name. Every zone keeps zone 1's centre as
# (0, 0), so positions, saves and story places line up between them. `furnish` is the box that gets buildings,
# trees, shop fronts, walls, worship, canopies and stalls (Map C3a: the whole city box). `also` names more
# OSM extracts in data/osm whose elements join the first (the first wins where both have one); story places are
# looked up in the last of them, zone 1's, so they stay where zone 1 has them. `compact` writes the index's road
# points compactly (see encode_index). `places` names a file in data/places (tools/fetch_places.py) with worship
# places, filling stations, markets, banks and eateries OpenStreetMap lacks, and neighbourhood names.
CITY_BOX = (4.45, 8.40, 4.64, 8.56)
ZONES = {
    "zone1-post-office": {"title": "Post Office & Unity Road", "box": BBOX, "furnish": BBOX,
                          "enrich": "zone1-post-office", "cover": "zone1-post-office", "also": [], "compact": False,
                          "places": None},
    "ilorin": {"title": "Ilorin", "box": CITY_BOX, "furnish": CITY_BOX, "enrich": "ilorin", "cover": "ilorin",
               "also": ["ilorin-landmarks_2026-12-20.json.gz", "zone1-post-office_2026-11-07.json"],
               "compact": True, "places": "ilorin"},
}
SCALE = 1.0  # true size (owner, 2026-12-14): at 0.65, roads drawn at game width crushed real buildings
FLOOR_H = 2.9  # metres per storey in game units

ROAD_TYPES = {
    "trunk": 12.0, "trunk_link": 7.5,
    "primary": 10.5, "primary_link": 7.0,
    "secondary": 9.0, "secondary_link": 6.5,
    "tertiary": 8.0, "tertiary_link": 6.0,
    "unclassified": 6.5, "residential": 6.0, "living_street": 5.5,
}

# Pickup / drop-off spots. Public places and areas only (no brand chains).
# Each entry: game label -> substring to find in the OSM name.
SPOTS = [
    ("Post Office Terminus", "Post office terminal car park"),
    ("General Post Office", "General Post Office"),
    ("Unity Road Bus Park", "Kasmag Bus Pack"),
    ("Sadiku Hospital", "Sadiku Hospital"),
    ("Yoruba Road Market", "Yoruba Road Market"),
    ("Obo Market", "Obo Market"),
    ("Computer Village", "Computer Village"),
    ("Radio Kwara", "Radio Kwara"),
    ("High Court", "High Court of Justice"),
    ("NYSC Secretariat", "NYSC Kwara State Secretariat"),
    ("A Division Police", "A Division Police Station"),
    ("St Joseph's College", "St. Joseph Centenary"),
    ("Maraba", "Maraba"),
    ("Lajorin Junction", "Lajonrin Junction"),
    ("Ita Amodu Mosque", "Ita Amodu General Mosque, Old Yidi Road"),
    ("Circular Hotel", "Circular Hotel"),
    ("Olalomi Hospital", "Olalomi Hospital"),
    ("Challenge Shopping Complex", "Challenge shopping complex"),
    ("Charis Shopping Complex", "Charis Shopping Complex"),
    ("Balogun Fulani Road", "Balogun Fulani Microfinance"),
]

# Places for Baba's notebook (the Memory Book). Label, OSM match, Baba's note.
NOTEBOOK = [
    ("General Post Office", "General Post Office",
     "Before phones, the whole city came here to send letters. I carried many of them. Some I never delivered."),
    ("Radio Kwara", "Radio Kwara",
     "Every morning Tafa and I listened to Radio Kwara in the 504. He sang along. Badly."),
    ("Yoruba Road Market", "Yoruba Road Market Ilorin",
     "Iya Basira sold the best ewa here. She gave me credit when nobody else would."),
]


# ---- Junctions and signposts (NAV-2, NAV-3) --------------------------------
# A signpost blade names the first place a road leads to: follow the road from the junction (same
# name first, else the straightest way on) for up to WALK_MAX and take the first named place, area or
# roundabout passed. Distances here are real metres times SCALE: they were tuned at SCALE 0.65 (the
# reviewed signposts), and the zone is now true size, so each keeps its real-world meaning.
REAL = SCALE / 0.65
WALK_MAX = 800.0 * REAL
TURN_MAX = math.radians(70)  # a bend sharper than this ends the walk (the road has ended at a T)
NEAR_PLACE = 45.0 * REAL  # passing within this of a place counts as reaching it
NEAR_AREA = 90.0 * REAL
NOT_HERE = 60.0 * REAL  # a place this close to the junction is where you already are, not where it leads
CLUSTER = 25.0 * REAL  # junction points closer than this are one junction
CLEAR = 30.0 * REAL  # an exit's direction is measured where the road is this far from the junction centre
MERGE_DEG = 35  # exits closer in direction than this are the same way out


# ---- Street-name check from addresses -----------------------------------
# Shops, banks and offices often carry their street in an address ("Union Bank, Challenge Road, ...").
# Those clues confirm or dispute the names on OSM road lines, and name streets OSM left unnamed.
CLUE_NEAR = 60.0 * REAL  # a clue this close to a road can be about that road (addresses sit back from it)
INFER_NEAR = 30.0 * REAL  # an unnamed street takes a name only from clues this close
SAME_NAME = 0.82  # spelling similarity above which two names are the same street
SUFFIX = {"rd": "Road", "road": "Road", "way": "Way", "st": "Street", "street": "Street", "close": "Close",
          "avenue": "Avenue", "ave": "Avenue", "crescent": "Crescent", "lane": "Lane"}
STREET_RE = re.compile(
    r"^(?:no\.?\s*\d+[a-z]?\s+|[a-z]?\d+[a-z]?\s+)?([a-z][a-z'\-]*(?:\s+[a-z][a-z'\-]*){0,3})\s+"
    r"(rd|road|way|st|street|close|avenue|ave|crescent|lane)\.?$", re.I)


def street_clues(els, proj, nodes):
    """(street name, x, y) for every address-like mention of a street on a non-road feature."""
    out = []
    for e in els:
        t = e.get("tags", {})
        if not t or t.get("highway"):
            continue
        texts = [t.get("addr:street", "")]
        for k in ("name", "addr:full", "description"):
            texts += [p for p in t.get(k, "").replace(";", ",").split(",")]
        found = set()
        for part in texts:
            part = part.strip()
            if not part or "+" in part:
                continue
            m = STREET_RE.match(part)
            if not m:
                continue
            words = m.group(1)
            if re.search(r"\b(opp|opposite|beside|behind|near|along|by)\b", words, re.I):
                continue
            found.add(" ".join(w[:1].upper() + w[1:] for w in words.split()) + " " + SUFFIX[m.group(2).lower()])
        if not found:
            continue
        if e["type"] == "node":
            x, y = proj(e)
        else:
            ps = [proj(nodes[n]) for n in e.get("nodes", []) if n in nodes]
            if not ps:
                continue
            x, y = sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps)
        out += [(n, x, y) for n in sorted(found)]
    return out


def name_key(name):
    return re.sub(r"[^a-z ]", "", name.lower().replace("'", "")).strip()


def same_street(a, b):
    return difflib.SequenceMatcher(None, name_key(a), name_key(b)).ratio() >= SAME_NAME


def seg_dist(px, py, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0.0, min(1.0, ((px - a[0]) * dx + (py - a[1]) * dy) / L))
    return math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy))


# R3b: a road on a bridge (OSM bridge=yes, layer >= 1) that passes over other roads is a flyover. Its deck rises
# on ramps to clear the roads it crosses, and the ground roads running alongside it are moved out so they pass
# beside its ramps. Keep FLY_MARGIN in step with src/world/flyovers.ts.
FLY_CLEAR = 5.5  # metres the deck stands above the ground where it crosses roads
FLY_GRADE = 0.07  # the ramps' steepest grade
FLY_STEP = 10.0  # metres between the deck's points
FLY_MARGIN = 1.6  # the deck's width past the road's edge (shoulder, drains, parapet)
FLY_GAP = 0.8  # between the deck's edge and a ground road's edge
FLY_CROSS = 30.0  # degrees: a road meeting the flyover at less than this runs alongside it, not under it
FLY_LOW = 0.6  # metres: below this rise the ramp's foot is shared with the ground (keep in step with flyovers.ts)
FLY_LEAD = 50.0  # metres before the ramp reaches FLY_LOW over which the ground roads alongside move out
FLY_GRADE_MAX = 0.10  # a ramp that has to be steeper than this leaves the bridge on the ground
FLY_JOIN_GAP = 10.0  # metres between a ramp's foot and the next road that joins the road it runs on
# GERI-1: an underpass is a flyover the other way up: a main road sinks into a walled cutting and passes under a
# roundabout, which stays on the ground, on bridges. Its `rise` is below 0. Keep in step with src/world/underpass.ts.
UNDER_DEPTH = 5.5  # metres the road lies below the ground where the roundabout crosses it
UNDER_MARGIN = 1.0  # the cutting's width past the road's edge
UNDER_RAIL = 0.3  # the rail's thickness, along the top of the cutting's walls
UNDER_REACH = 60.0  # metres from the underpass's point to every part of its roundabout
UNDER_AROUND = 700.0  # roads within this of it may be moved or cut, so their potholes are worked out as before


def _cross_t(a, b, c, d):
    """Where segment a-b crosses segment c-d, as a fraction along a-b (None if it doesn't)."""
    def cr(o, p, q):
        return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
    d1, d2, d3, d4 = cr(c, d, a), cr(c, d, b), cr(a, b, c), cr(a, b, d)
    if (d1 > 0) != (d2 > 0) and (d3 > 0) != (d4 > 0):
        return d1 / (d1 - d2)
    return None


def _angle(u, v):
    """The angle between two directions, 0 to 90 degrees (direction of travel ignored)."""
    a = abs(math.degrees(math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])))
    return min(a, 180 - a)


def _densify(r, out_nodes, step, where=lambda a, b: True):
    """Adds nodes along the road's segments (those `where` picks) so none is longer than `step`."""
    ids = [r["p"][0]]
    for i, j in zip(r["p"], r["p"][1:]):
        a, b = out_nodes[i], out_nodes[j]
        n = max(1, math.ceil(math.dist(a, b) / step)) if where(a, b) else 1
        for k in range(1, n):
            out_nodes.append([round(a[0] + (b[0] - a[0]) * k / n, 1), round(a[1] + (b[1] - a[1]) * k / n, 1)])
            ids.append(len(out_nodes) - 1)
        ids.append(j)
    r["p"] = ids


def _layer(t):
    try:
        return int(t.get("layer", "1"))
    except ValueError:
        return 1


def add_flyovers(roads, out_nodes, entries, proj):
    """Flyovers OSM doesn't have yet, from the overrides' `flyovers`. Each half is a one-way line of (lat, lon)
    points, in the direction of travel, whose ends lie on the one-way roads it leaves and joins. It becomes three
    roads, as OSM would map it: a way off, the bridge, and a way back on. Returns the new roads' indices."""
    def join(p, u):
        """The node where a half meets the nearest road running its way, put into that road if it isn't there."""
        best = None
        for r in roads:
            if not r.get("ow") or r.get("rb") or r.get("br"):
                continue
            for k, (i, j) in enumerate(zip(r["p"], r["p"][1:])):
                a, b = out_nodes[i], out_nodes[j]
                dx, dy = b[0] - a[0], b[1] - a[1]
                L2 = dx * dx + dy * dy
                if not L2 or dx * u[0] + dy * u[1] <= 0:
                    continue
                t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
                q = (a[0] + dx * t, a[1] + dy * t)
                if best is None or math.dist(p, q) < best[0]:
                    best = (math.dist(p, q), q, r, k)
        if best is None or best[0] > 5.0:
            raise SystemExit(f"flyovers: no one-way road within 5 m of {p}")
        _, q, r, k = best
        for i in (r["p"][k], r["p"][k + 1]):
            if math.dist(q, out_nodes[i]) < 1.0:
                return i
        out_nodes.append([round(q[0], 1), round(q[1], 1)])
        r["p"].insert(k + 1, len(out_nodes) - 1)
        return len(out_nodes) - 1

    added = []
    for entry in entries:
        for half in entry["halves"]:
            P = [proj({"lat": lat, "lon": lon}) for lat, lon in half]
            first = join(P[0], (P[1][0] - P[0][0], P[1][1] - P[0][1]))
            last = join(P[-1], (P[-1][0] - P[-2][0], P[-1][1] - P[-2][1]))
            deck = []
            for x, y in P[1:-1]:
                out_nodes.append([round(x, 1), round(y, 1)])
                deck.append(len(out_nodes) - 1)
            for ids, bridge in (([first, deck[0]], 0), (deck, 1), ([deck[-1], last], 0)):
                added.append(len(roads))
                roads.append({"n": entry["name"], "w": entry["w"], "p": ids, "ow": 1, **({"br": 1} if bridge else {})})
    return added


def _ramps_ahead(roads, out_nodes, flyovers):
    """Map C2b: OSM often marks only a bridge's span, and its ramps are the roads that carry on from its ends.
    Where a bridge is too short for its ramps, each runs on along the road straight ahead (taken into the bridge's
    road), up to FLY_JOIN_GAP before the next road that joins it. A ramp that would still be steeper than
    FLY_GRADE_MAX leaves the bridge, and the other half of a dual one, on the ground. Returns the flyovers kept,
    with their crossings measured along the longer roads."""
    ramp = 1.5 * FLY_CLEAR / FLY_GRADE
    shortest = 1.5 * FLY_CLEAR / FLY_GRADE_MAX
    at = defaultdict(set)
    for ri, r in enumerate(roads):
        for i in r["p"]:
            at[i].add(ri)

    def pts(r):
        return [out_nodes[i] for i in r["p"]]

    def length(P):
        return sum(math.dist(a, b) for a, b in zip(P, P[1:]))

    def ahead(fi, start):
        """The road straight on from one end of road fi: (its index, the metres of it a ramp may use), or None."""
        f = roads[fi]
        joint, prev = (f["p"][0], f["p"][1]) if start else (f["p"][-1], f["p"][-2])
        others = at[joint] - {fi}
        if len(others) != 1:
            return None
        gi = next(iter(others))
        g = roads[gi]
        if g.get("rb") or g.get("br") or g["p"].count(joint) != 1 or joint not in (g["p"][0], g["p"][-1]):
            return None
        at_end = g["p"][-1] == joint
        # A one-way road carries on only in the bridge's direction.
        if (f.get("ow") or g.get("ow")) and not (f.get("ow") and g.get("ow") and start == at_end):
            return None
        seq = g["p"][::-1] if at_end else g["p"]
        a, b, c = out_nodes[prev], out_nodes[joint], out_nodes[seq[1]]
        u, v = (b[0] - a[0], b[1] - a[1]), (c[0] - b[0], c[1] - b[1])
        if abs(math.degrees(math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]))) > 35:
            return None
        acc = 0.0
        for k in range(1, len(seq)):
            acc += math.dist(out_nodes[seq[k - 1]], out_nodes[seq[k]])
            if len(at[seq[k]]) > 1 or k == len(seq) - 1 or acc > ramp + 10:
                break
        return gi, max(0.0, acc - FLY_JOIN_GAP)

    plans = {}
    for fi, cover in flyovers:
        L = length(pts(roads[fi]))
        lo = min(s - h for s, h in cover)
        hi = max(s + h for s, h in cover)
        plan = {}
        for start, room in ((True, lo), (False, L - hi)):
            need = ramp + 5.0 - room
            if need <= 0:
                continue
            got = ahead(fi, start)
            take = min(need, got[1]) if got else 0.0
            if room + take - 5.0 < shortest:
                plan = None
                break
            if take > 0.5:
                plan[start] = (got[0], take)
        plans[fi] = plan
    # The other half of a dual flyover stays down with it.
    down = {fi for fi, plan in plans.items() if plan is None}
    for fi in list(plans):
        if fi not in down and any(
                seg_dist(p[0], p[1], a, b) < 12.0
                for d in down for p in pts(roads[fi]) for a, b in zip(pts(roads[d]), pts(roads[d])[1:])):
            plans[fi] = None
    kept = []
    for fi, cover in flyovers:
        plan = plans[fi]
        if plan is None:
            continue
        f = roads[fi]
        for start in (True, False):
            if start not in plan:
                continue
            gi, take = plan[start]
            g = roads[gi]
            joint = f["p"][0] if start else f["p"][-1]
            at_end = g["p"][-1] == joint
            seq = g["p"][::-1] if at_end else list(g["p"])
            acc = 0.0
            for k in range(1, len(seq)):
                a, b = out_nodes[seq[k - 1]], out_nodes[seq[k]]
                d = math.dist(a, b)
                if acc + d >= take:
                    if acc + d - take > 0.5:  # a new node where the ramp's foot is
                        t = (take - acc) / d
                        out_nodes.append([round(a[0] + (b[0] - a[0]) * t, 1), round(a[1] + (b[1] - a[1]) * t, 1)])
                        seq.insert(k, len(out_nodes) - 1)
                    break
                acc += d
            piece, rest = seq[:k + 1], seq[k:]
            g["p"] = rest[::-1] if at_end else rest
            if start:
                f["p"] = piece[::-1][:-1] + f["p"]
                shift = length([out_nodes[i] for i in piece])
                cover = [(s + shift, h) for s, h in cover]
            else:
                f["p"] = f["p"] + piece[1:]
            if not f["n"]:
                f["n"] = g["n"]
        kept.append((fi, cover))
    return kept


def _join_ring(roads, out_nodes, roundabouts, big, at):
    """Joins the pieces OSM splits a roundabout into (its bridges are ways of their own) into one closed ring road
    and one roundabout. Returns the ring's index in `roads`, which closes up behind it, as does `big`."""
    def close(i):
        return math.dist(out_nodes[i], at) < UNDER_REACH
    pieces = [ri for ri, r in enumerate(roads) if r.get("rb") and all(close(i) for i in r["p"])]
    if not pieces:
        raise SystemExit(f"underpasses: no roundabout at {at}")
    first, left = pieces[0], pieces[1:]
    ring = roads[first]
    while left:
        nxt = next((k for k in left if roads[k]["p"][0] == ring["p"][-1]), None)
        if nxt is None:
            raise SystemExit(f"underpasses: the roundabout at {at} has a gap")
        ring["p"] = ring["p"] + roads[nxt]["p"][1:]
        left.remove(nxt)
    if ring["p"][0] != ring["p"][-1]:
        raise SystemExit(f"underpasses: the roundabout at {at} is not closed")
    ring.pop("br", None)
    gone = set(pieces[1:])
    keep = [ri for ri in range(len(roads)) if ri not in gone]
    kept_big = {k for k, ri in enumerate(keep) if ri in big}
    big.clear()
    big.update(kept_big)
    roads[:] = [roads[ri] for ri in keep]
    # The roundabout's middle is the middle of its area: its points are bunched up on some sides.
    P = [out_nodes[i] for i in ring["p"]]
    area = cx = cy = 0.0
    for a, b in zip(P, P[1:]):
        w = (a[0] - at[0]) * (b[1] - at[1]) - (b[0] - at[0]) * (a[1] - at[1])
        area += w
        cx += (a[0] + b[0] - 2 * at[0]) * w / 3
        cy += (a[1] + b[1] - 2 * at[1]) * w / 3
    cx, cy = at[0] + cx / area, at[1] + cy / area
    mine = [rb for rb in roundabouts if math.dist((rb["x"], rb["y"]), at) < UNDER_REACH]
    rb = mine[0]
    rb.update(x=round(cx, 1), y=round(cy, 1), r=round(sum(math.dist(p, (cx, cy)) for p in P[1:]) / (len(P) - 1), 1),
              ids=set().union(*(m["ids"] for m in mine)))
    roundabouts[:] = [r for r in roundabouts if r is rb or r not in mine]
    return roads.index(ring)


def _node_at(ids, out_nodes, s):
    """The place in a road's points `s` metres along it, with a new point put in there if there isn't one."""
    acc = 0.0
    for k in range(1, len(ids)):
        a, b = out_nodes[ids[k - 1]], out_nodes[ids[k]]
        d = math.dist(a, b)
        if acc + d >= s:
            if s - acc < 0.5:
                return k - 1
            if acc + d - s < 0.5:
                return k
            t = (s - acc) / d
            out_nodes.append([round(a[0] + (b[0] - a[0]) * t, 1), round(a[1] + (b[1] - a[1]) * t, 1)])
            ids.insert(k, len(out_nodes) - 1)
            return k
        acc += d
    return len(ids) - 1


def sink_roads(roads, out_nodes, roundabouts, big, entries, proj):
    """GERI-1: the overrides' `underpasses`. The roads that pass under the roundabout there without joining it sink
    into a cutting: down a ramp, level below the roundabout, and up again. Each is split a little before the ramps, and
    the sunk part has a `rise` below 0 at each of its points. Returns the sunk roads' indices."""
    sunk = []
    for entry in entries:
        at = proj({"lat": entry["at"][0], "lon": entry["at"][1]})
        for r in roads:
            P = [out_nodes[i] for i in r["p"]]
            if any(math.dist(p, at) < UNDER_AROUND for p in P):
                r["was"] = [tuple(p) for p in P]
        ring = roads[_join_ring(roads, out_nodes, roundabouts, big, at)]
        R = [out_nodes[i] for i in ring["p"]]
        on_ring = set(ring["p"])

        def crossings(P, w):
            """Where a road crosses the ring: how far along it, and how far each way the ring's bridge reaches."""
            out, acc = [], 0.0
            for a, b in zip(P, P[1:]):
                L = math.dist(a, b)
                for c, d in zip(R, R[1:]):
                    t = _cross_t(a, b, c, d)
                    if t is not None:
                        q = math.radians(max(FLY_CROSS, _angle((b[0] - a[0], b[1] - a[1]), (d[0] - c[0], d[1] - c[1]))))
                        out.append((acc + t * L, ring["w"] / 2 / math.sin(q) + w / 2 / math.tan(q) + 2.0))
                acc += L
            return out

        under = [ri for ri, r in enumerate(roads) if r is not ring and not on_ring.intersection(r["p"])
                 and any(math.dist(out_nodes[i], at) < 3 * UNDER_REACH for i in r["p"])
                 and crossings([out_nodes[i] for i in r["p"]], r["w"])]
        if not under:
            raise SystemExit(f"underpasses: no road passes under the roundabout at {entry['at']}")
        # OSM changes the road's name (so starts a new road) in the middle: follow each one right through.
        starts = {roads[ri]["p"][0]: ri for ri in under}
        ends = {roads[ri]["p"][-1] for ri in under}
        uses = defaultdict(int)
        for r in roads:
            for i in set(r["p"]):
                uses[i] += 1
        for head in [ri for ri in under if roads[ri]["p"][0] not in ends]:
            chain = [head]
            while roads[chain[-1]]["p"][-1] in starts:
                chain.append(starts[roads[chain[-1]]["p"][-1]])
            ids = [i for k, ri in enumerate(chain) for i in roads[ri]["p"][1 if k else 0:]]
            cover = crossings([out_nodes[i] for i in ids], roads[head]["w"])
            lo, hi = min(s - h for s, h in cover), max(s + h for s, h in cover)
            ramp = 1.5 * UNDER_DEPTH / FLY_GRADE
            feet = lo - 5.0 - ramp, hi + 5.0 + ramp

            def depth(s):
                t = (s - feet[0]) / ramp if s < lo else (feet[1] - s) / ramp
                t = max(0.0, min(1.0, t))
                return UNDER_DEPTH * t * t * (3 - 2 * t)
            # Where the road leaves the ground (its depth passes FLY_LOW), so the game's two levels meet at a point.
            # The sunk road takes in the stretch before that over which the roads alongside move out (FLY_LEAD).
            cut = feet[0] - FLY_LEAD - 2.0, feet[1] + FLY_LEAD + 2.0
            low = next(k / 100 for k in range(int(ramp * 100)) if depth(feet[0] + k / 100) >= FLY_LOW)
            start = 0.0
            for ri in list(chain):
                r = roads[ri]
                L = sum(math.dist(out_nodes[i], out_nodes[j]) for i, j in zip(r["p"], r["p"][1:]))
                a, b = max(0.0, cut[0] - start), min(L, cut[1] - start)
                if (ri == head and cut[0] < 0) or (ri == chain[-1] and cut[1] > start + L):
                    raise SystemExit(f"underpasses: no room for the ramps at {entry['at']}")
                p = r["p"]
                i0 = _node_at(p, out_nodes, a) if a > 0 else 0
                i1 = _node_at(p, out_nodes, b) if b < L else len(p) - 1
                before, part, after = p[:i0 + 1], p[i0:i1 + 1], p[i1:]
                joined = [i for i in part if uses[i] > (2 if i in (ids[0], p[0], p[-1]) else 1)]
                if joined:
                    raise SystemExit(f"underpasses: a road joins the ramps at {out_nodes[joined[0]]}")
                low_road = {k: v for k, v in r.items() if k != "was"}
                low_road["p"] = part
                _densify(low_road, out_nodes, FLY_STEP)
                for s in (feet[0] + low, feet[1] - low):
                    if start + a < s < start + b:
                        _node_at(low_road["p"], out_nodes, s - start - a)
                S = [start + a]
                for i, j in zip(low_road["p"], low_road["p"][1:]):
                    S.append(S[-1] + math.dist(out_nodes[i], out_nodes[j]))
                low_road["rise"] = [
                    -(FLY_LOW - 0.01) if min(abs(s - feet[0] - low), abs(s - feet[1] + low)) < 0.6
                    else -round(depth(s), 2) or 0 for s in S]
                rest = [q for q in (before, after) if len(q) > 1]
                pieces = [{**r, "p": q} for q in rest] + [low_road]
                for q in pieces[1:]:
                    q.pop("was", None)
                    q["part"] = 1
                roads[ri] = pieces[0]
                for q in pieces[1:]:
                    if ri in big:
                        big.add(len(roads))
                    roads.append(q)
                sunk.append(len(roads) - 1 if len(pieces) > 1 else ri)
                start += L
    return sunk


def raise_flyovers(roads, out_nodes, sunk=()):
    """Marks each flyover's deck height ("rise", metres above the ground at each of its points) and moves the
    ground roads alongside it, and alongside the `sunk` roads of underpasses, out from under its ramps. Returns how
    many flyovers there are."""
    def pts(r):
        return [out_nodes[i] for i in r["p"]]

    def box(P, m=0.0):
        xs, ys = [p[0] for p in P], [p[1] for p in P]
        return min(xs) - m, min(ys) - m, max(xs) + m, max(ys) + m

    def overlap(a, b):
        return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]

    # Map C2b: roads whose boxes don't overlap can't cross, so they are skipped (the city has 17,700 roads).
    boxes = [box(pts(r)) for r in roads]
    flyovers = []
    for fi, f in enumerate(roads):
        if not f.get("br"):
            continue
        own = set(f["p"])
        P = pts(f)
        cover = []
        for gi, g in enumerate(roads):
            if gi == fi or g.get("br") or not overlap(boxes[fi], boxes[gi]) or own.intersection(g["p"]):
                continue
            Q = pts(g)
            acc = 0.0
            for a, b in zip(P, P[1:]):
                L = math.dist(a, b)
                for c, d in zip(Q, Q[1:]):
                    t = _cross_t(a, b, c, d)
                    if t is None:
                        continue
                    ang = _angle((b[0] - a[0], b[1] - a[1]), (d[0] - c[0], d[1] - c[1]))
                    if ang < FLY_CROSS:
                        continue
                    r = math.radians(ang)
                    half = g["w"] / 2 / math.sin(r) + f["w"] / 2 / math.tan(r) + 2.0
                    cover.append((acc + t * L, half))
                acc += L
        if cover:
            flyovers.append((fi, cover))
    flyovers = _ramps_ahead(roads, out_nodes, flyovers)
    for fi, cover in flyovers:
        f = roads[fi]
        _densify(f, out_nodes, FLY_STEP)
        P = pts(f)
        S = [0.0]
        for a, b in zip(P, P[1:]):
            S.append(S[-1] + math.dist(a, b))
        lo = min(s - h for s, h in cover)
        hi = max(s + h for s, h in cover)
        ramp = 1.5 * FLY_CLEAR / FLY_GRADE
        left = min(ramp, max(10.0, lo - 5.0))
        right = min(ramp, max(10.0, S[-1] - hi - 5.0))

        def rise(s):
            if lo <= s <= hi:
                return FLY_CLEAR
            t = (s - (lo - left)) / left if s < lo else ((hi + right) - s) / right
            t = max(0.0, min(1.0, t))
            return FLY_CLEAR * t * t * (3 - 2 * t)
        f["rise"] = [round(rise(s), 2) for s in S]

    decks = []
    for fi in [fi for fi, _ in flyovers] + list(sunk):
        f = roads[fi]
        P = pts(f)
        S = [0.0]
        for a, b in zip(P, P[1:]):
            S.append(S[-1] + math.dist(a, b))
        decks.append((f, P, S))
    if not decks:
        return 0
    under = {id(roads[fi]) for fi in sunk}
    # How far an underpass's or a flyover's edge is past its road's.
    margin = {id(f): UNDER_MARGIN + UNDER_RAIL if id(f) in under else FLY_MARGIN for f, _, _ in decks}
    # The two halves of a dual flyover share one deck: each point takes the higher of the two rises there (the
    # deeper of the two in an underpass's cutting).
    raw = [list(f["rise"]) for f, _, _ in decks]
    for k, (f, P, S) in enumerate(decks):
        for j, p in enumerate(P):
            for m, (g, Q, _) in enumerate(decks):
                if m == k or (id(f) in under) != (id(g) in under):
                    continue
                d, q = min((seg_dist(p[0], p[1], a, b), i) for i, (a, b) in enumerate(zip(Q, Q[1:])))
                if d < 12.0:
                    a, b = Q[q], Q[q + 1]
                    L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 or 1.0
                    t = max(0.0, min(1.0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2))
                    pick = min if id(f) in under else max
                    f["rise"][j] = pick(f["rise"][j], round(raw[m][q] + (raw[m][q + 1] - raw[m][q]) * t, 2))
        if id(f) in under:
            # The point where the road leaves the ground stays just short of FLY_LOW (see sink_roads).
            f["rise"] = [FLY_LOW * -1 + 0.01 if 0 <= -h - FLY_LOW < 0.06 else h for h in f["rise"]]
    # How far the ground roads alongside have moved out, by distance along each flyover: fully out wherever
    # the ramp stands FLY_LOW or more above the ground, easing in over FLY_LEAD metres before that. Beside an
    # underpass they are out from where its road first sinks: the ground is open from there.
    ease = []
    for f, P, S in decks:
        up = [s for s, h in zip(S, f["rise"]) if h >= FLY_LOW or h < 0]
        ease.append((up[0], up[-1]))

    def nearest(x, y):
        """Per deck: (distance, foot point, unit direction, rise there)."""
        out = []
        for f, P, S in decks:
            best = None
            for k in range(1, len(P)):
                a, b = P[k - 1], P[k]
                dx, dy = b[0] - a[0], b[1] - a[1]
                L2 = dx * dx + dy * dy or 1.0
                t = max(0.0, min(1.0, ((x - a[0]) * dx + (y - a[1]) * dy) / L2))
                fx, fy = a[0] + t * dx, a[1] + t * dy
                d = math.hypot(x - fx, y - fy)
                if best is None or d < best[0]:
                    L = math.sqrt(L2)
                    s = S[k - 1] + L * t
                    lo, hi = ease[len(out)]
                    e = max(0.0, min(1.0, min(s - (lo - FLY_LEAD), (hi + FLY_LEAD) - s) / FLY_LEAD))
                    best = (d, (fx, fy), (dx / L, dy / L), e * e * (3 - 2 * e), f)
            out.append(best)
        return sorted(out, key=lambda q: q[0])

    fly_nodes = {i for f, _, _ in decks for i in f["p"]}
    ring_nodes = {i for r in roads if r.get("rb") for i in r["p"]}
    reach = max(f["w"] for f, _, _ in decks) + FLY_MARGIN + 14.0 + 10.0
    deck_boxes = [box(P, reach) for _, P, _ in decks]
    ends = {f["p"][k] for f, _, _ in decks for k in (0, -1)}
    for g in roads:
        if g.get("br") or g.get("rb") or id(g) in under:
            continue
        # Map C2b: a road nowhere within reach of a deck has nothing to move.
        if not any(overlap(box(pts(g)), b) for b in deck_boxes):
            continue
        _densify(g, out_nodes, 8.0, lambda a, b: min(nearest((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)[0][0],
                                                     nearest(*a)[0][0], nearest(*b)[0][0]) < reach)
        # Map C2b: a road carrying on from a deck's end isn't alongside it.
        if ends.intersection(g["p"]):
            continue
        moves = []
        for k, ni in enumerate(g["p"]):
            if ni in fly_nodes or ni in ring_nodes:
                continue
            x, y = out_nodes[ni]
            near = nearest(x, y)
            d, foot, u, h, f = near[0]
            if h < 0.01 or d > reach:
                continue
            a = out_nodes[g["p"][max(0, k - 1)]]
            b = out_nodes[g["p"][min(len(g["p"]) - 1, k + 1)]]
            if _angle((b[0] - a[0], b[1] - a[1]), u) > 40:
                continue
            # The middle of the flyover here: both halves of a dual one.
            group = [q for q in near if math.dist(q[1], foot) < 10.0]
            cx = sum(q[1][0] for q in group) / len(group)
            cy = sum(q[1][1] for q in group) / len(group)
            spread = max(math.dist(q[1], foot) for q in group)
            nx, ny = -u[1], u[0]
            need = spread / 2 + f["w"] / 2 + margin[id(f)] + g["w"] / 2 + FLY_GAP
            moves.append((ni, cx, cy, nx, ny, (x - cx) * nx + (y - cy) * ny, need * h))
        if not moves:
            continue
        # A road keeps to one side of the flyover (the side it is mostly on), so it can't zigzag under it.
        side = 1.0 if sum(m[5] for m in moves) >= 0 else -1.0
        for ni, cx, cy, nx, ny, off, want in moves:
            if off * side >= want:
                continue
            out_nodes[ni] = [round(cx + nx * side * want, 1), round(cy + ny * side * want, 1)]
    return len(flyovers)


def road_dist(r, out_nodes, x, y):
    pts = [out_nodes[i] for i in r["p"]]
    return min(seg_dist(x, y, a, b) for a, b in zip(pts, pts[1:]))


def check_names(roads, out_nodes, clues, owner_names):
    """Names unnamed streets from nearby addresses (marking them "ns": "a") and returns a report per name."""
    # Map C2b: a road's box is tried before its distance (the city has 17,700 roads); the answers are the same.
    boxes = {}

    def close(r, x, y, m):
        b = boxes.get(id(r))
        if b is None:
            xs = [out_nodes[i][0] for i in r["p"]]
            ys = [out_nodes[i][1] for i in r["p"]]
            b = boxes[id(r)] = (min(xs), min(ys), max(xs), max(ys))
        if x < b[0] - m or x > b[2] + m or y < b[1] - m or y > b[3] + m:
            return False
        return road_dist(r, out_nodes, x, y) < m

    named = [r for r in roads if r["n"]]
    near_named = []  # for each clue: is it explained by a named road close by?
    for name, x, y in clues:
        near_named.append(any(same_street(name, r["n"]) and close(r, x, y, CLUE_NEAR) for r in named))

    # Unnamed streets: a name needs 2+ agreeing clues close by that no named road already explains.
    inferred = defaultdict(int)
    for r in roads:
        if r["n"] or r.get("rb"):
            continue
        votes = [c[0] for c, explained in zip(clues, near_named)
                 if not explained and close(r, c[1], c[2], INFER_NEAR)]
        if len(votes) < 2:
            continue
        best = max(votes, key=lambda v: sum(same_street(v, w) for w in votes))
        agree = sum(same_street(best, w) for w in votes)
        if agree >= 2 and agree * 3 >= len(votes) * 2:
            # A spelling variant of a road OSM already names ("Emirs Road") is that road.
            best = next((o["n"] for o in named if same_street(best, o["n"])), best)
            r["n"] = best
            r["ns"] = "a"
            inferred[best] += 1

    report = []
    for name in sorted({r["n"] for r in roads if r["n"]}):
        mine = [r for r in roads if r["n"] == name]
        near_clues = [c for c in clues if any(close(r, c[1], c[2], CLUE_NEAR) for r in mine)]
        agree = sum(same_street(name, c[0]) for c in near_clues)
        others = defaultdict(int)
        for c in near_clues:
            # A clue for another street that runs close by (the main road at a corner) is no dispute.
            if not same_street(name, c[0]) and not any(
                    r2["n"] != name and same_street(c[0], r2["n"]) and close(r2, c[1], c[2], CLUE_NEAR)
                    for r2 in roads if r2["n"]):
                others[c[0]] += 1
        rival, rival_n = max(others.items(), key=lambda kv: kv[1]) if others else ("", 0)
        if name in owner_names:
            verdict = "owner"
        elif name in inferred and not any(r.get("ns") is None for r in mine):
            verdict = "inferred"
        elif rival_n >= 3 and rival_n >= 2 * agree:
            verdict = "disputed"
        elif agree:
            verdict = "confirmed"
        else:
            verdict = "unconfirmed"
        entry = {"name": name, "verdict": verdict, "agree": agree}
        if rival_n:
            entry["rival"], entry["rivalCount"] = rival, rival_n
        report.append(entry)
    return report


def build_junctions(out_nodes, roads, roundabouts, targets, hub_rbs=()):
    """`hub_rbs`: the roundabouts at places people know by name (GERI-1). Where a road out of one leads to no named
    place, its sign says the road itself, or the first named road that a slip road joins."""
    adj = defaultdict(list)
    wrong_way = set()
    for ri, r in enumerate(roads):
        for a, b in zip(r["p"], r["p"][1:]):
            if a != b:
                if r.get("ow"):
                    wrong_way.add((b, a))
                adj[a].append((b, ri))
                adj[b].append((a, ri))
    ring = {i for r in roads if r.get("rb") for i in r["p"]}

    def dist(a, b):
        return math.hypot(a[0] - b[0], a[1] - b[1])

    def rb_of(i):
        return min(range(len(roundabouts)), key=lambda k: dist(out_nodes[i], (roundabouts[k]["x"], roundabouts[k]["y"])))

    ring_rb = {i: rb_of(i) for i in ring} if roundabouts else {}

    def head(a, b):
        return math.atan2(b[1] - a[1], b[0] - a[0])

    def turn(h1, h2):
        return abs((h2 - h1 + math.pi) % (2 * math.pi) - math.pi)

    def walk(centre, members, start, nxt, ri, home_rb):
        """Follows the road out of a junction. Returns (heading out, place it leads to, distance)."""
        name = roads[ri]["n"]
        prev, cur, d, seen = start, nxt, dist(out_nodes[start], centre), set(members)
        out_h = None
        # The road for a hub's sign: never one that only comes in.
        joins = home_rb in hub_rbs and (start, nxt) not in wrong_way
        road, road_d = (name, 0) if joins else ("", 0)
        while True:
            p = out_nodes[cur]
            d += dist(p, out_nodes[prev])
            if out_h is None and dist(p, centre) >= CLEAR:
                out_h = head(centre, p)
            if d > WALK_MAX:
                break
            if cur in ring_rb and ring_rb[cur] != home_rb:
                # An unnamed roundabout says nothing on a sign; name it in the overrides file.
                rb = roundabouts[ring_rb[cur]]
                rb_name = rb["name"]
                if rb_name != "Roundabout" and dist(centre, (rb["x"], rb["y"])) > NOT_HERE:
                    return out_h if out_h is not None else head(centre, p), rb_name, d
                break
            for t in targets:
                if dist(p, (t["x"], t["y"])) < t["r"] and dist(centre, (t["x"], t["y"])) > NOT_HERE:
                    return out_h if out_h is not None else head(centre, p), t["name"], d
            seen.add(cur)
            h = head(out_nodes[prev], p)
            options = [(nb, r2) for nb, r2 in adj[cur] if nb not in seen]
            if not options:
                break
            same = [o for o in options if name and roads[o[1]]["n"] == name]
            nb, r2 = min(same or options, key=lambda o: turn(h, head(p, out_nodes[o[0]])))
            if turn(h, head(p, out_nodes[nb])) > TURN_MAX:
                break
            prev, cur = cur, nb
            if roads[r2]["n"]:
                name = roads[r2]["n"]
                if joins and not road:
                    road, road_d = name, d
        if out_h is None:
            out_h = head(centre, out_nodes[cur])
        return out_h, road, road_d

    def exits_of(centre, members, home_rb):
        raw = []
        for i in sorted(members):
            for nb, ri in adj[i]:
                if nb in members or (home_rb >= 0 and nb in ring):
                    continue
                h, to, d = walk(centre, members, i, nb, ri, home_rb)
                raw.append({"h": round(math.degrees(h)) % 360, "road": roads[ri]["n"], "to": to, "d": round(d)})
        # One exit per direction: the two carriageways of a divided road, and links that lead back out
        # through a neighbouring part of the same junction, collapse into one.
        merged = []
        for e in sorted(raw, key=lambda e: (e["to"] == "", e["road"] == "", e["d"])):
            def apart(m):
                return abs((e["h"] - m["h"] + 180) % 360 - 180)

            if any(apart(m) < MERGE_DEG or (e["to"] and m["to"] == e["to"] and m["road"] == e["road"] and apart(m) < 60)
                   for m in merged):
                continue
            merged.append(e)
        out = []
        for e in sorted(merged, key=lambda e: e["h"]):
            x = {"h": e["h"], "road": e["road"]}
            if e["to"]:
                x["to"], x["d"] = e["to"], e["d"]
            out.append(x)
        return out

    # Ordinary junctions: three or more ways meet. Points closer than CLUSTER are one junction
    # (divided roads draw each carriageway, so one real crossing is several points).
    points = [i for i in sorted(adj) if i not in ring and len({nb for nb, _ in adj[i]}) >= 3]
    parent = {i: i for i in points}

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    # Map C2b: pairs are found through a grid of CLUSTER cells, not by trying every pair (22,000 points in the
    # city); the groups come out the same.
    cells = defaultdict(list)
    for a in points:
        cells[(math.floor(out_nodes[a][0] / CLUSTER), math.floor(out_nodes[a][1] / CLUSTER))].append(a)
    for a in points:
        gx, gy = math.floor(out_nodes[a][0] / CLUSTER), math.floor(out_nodes[a][1] / CLUSTER)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for b in cells.get((gx + dx, gy + dy), ()):
                    if b > a and dist(out_nodes[a], out_nodes[b]) < CLUSTER:
                        parent[root(a)] = root(b)
    groups = defaultdict(list)
    for i in points:
        groups[root(i)].append(i)

    junctions = []
    for members in sorted(groups.values(), key=lambda g: min(g)):
        plates = sorted({roads[ri]["n"] for i in members for _, ri in adj[i] if roads[ri]["n"]})
        if not plates:
            continue
        cx = sum(out_nodes[i][0] for i in members) / len(members)
        cy = sum(out_nodes[i][1] for i in members) / len(members)
        exits = exits_of((cx, cy), set(members), -1)
        if len(exits) < 3:
            continue
        junctions.append({"x": round(cx, 1), "y": round(cy, 1), "plates": plates, "exits": exits})
    # Roundabouts: one junction each, with an exit for every road leaving the ring.
    for k, rb in enumerate(roundabouts):
        members = {n for n, kk in ring_rb.items() if kk == k}
        plates = sorted({roads[ri]["n"] for i in members for nb, ri in adj[i] if nb not in ring and roads[ri]["n"]})
        exits = exits_of((rb["x"], rb["y"]), members, k)
        if exits:
            junctions.append({"x": rb["x"], "y": rb["y"], "rb": k, "plates": plates, "exits": exits})
    return junctions


# ---------------- Terrain (M4c) ------------------------------------------
ENRICH_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "enrich")
TRIM_GAP = 0.7  # metres kept between a building's wall and the road edge
RIVER_W = {"river": 8.0, "stream": 3.0}
SHOP_ROAD_W = 8.0  # roads this wide or wider (tertiary and up) are lined with shops
SHOP_NEAR = 14.0  # a wall whose middle is this close to such a road's edge (forecourt included), and runs along it, is a shop front
WALL_OFF = 1.6  # compound walls stand this far from the road's edge, clear of the dusty shoulder
WALL_SETBACK = (2.5, 14.0)  # houses set back this far from their road get a compound wall
WALL_GATE = 2.6  # width of the metal gate facing each house


def load_json(path):
    """A JSON file, gzipped or not."""
    if path.endswith(".gz"):
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_enrich(zone_id):
    """Buildings, heights and trees from tools/fetch_zone_data.py, if the zone has them."""
    for ext in (".json", ".json.gz"):
        path = os.path.join(ENRICH_DIR, zone_id + ext)
        if os.path.exists(path):
            return load_json(path)
    return None


def shop_fronts_and_walls(buildings, roads, nodes, grid, cell, in_building):
    """Which building walls are shop fronts, and where compound walls stand.

    No source says which buildings are shops or have a compound, so both follow the street: walls that run
    along a main road close to it are shop fronts, and houses of one or two floors set back from their road
    get a low wall along the road with a metal gate facing the house. Returns one bit mask per building (bit i:
    wall from corner i to i + 1 is a shop front), wall pieces [x0, y0, x1, y1] and gates [x0, y0, x1, y1].
    """
    seg_lists = {}

    def near_segments(x, y):
        """The road segments in the 3 x 3 cells around a point, each once (listed once per cell, Map C3a)."""
        gx, gy = int(math.floor(x / cell)), int(math.floor(y / cell))
        out = seg_lists.get((gx, gy))
        if out is None:
            seen, out = set(), []
            for i in (gx - 1, gx, gx + 1):
                for j in (gy - 1, gy, gy + 1):
                    for s in grid.get((i, j), []):
                        if id(s) not in seen:
                            seen.add(id(s))
                            out.append(s)
            seg_lists[(gx, gy)] = out
        return out

    def seg_dist(x, y, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = dx * dx + dy * dy
        t = 0 if L == 0 else max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L))
        qx, qy = a[0] + t * dx, a[1] + t * dy
        return math.hypot(x - qx, y - qy), qx, qy

    near_cache = {}

    def road_within(x, y, gap):
        """Whether a road's edge is closer than `gap` (the same answer as the nearest edge's distance < gap).
        Map C3a: each cell's 3 x 3 segments are listed once, each with its box widened by its half width and
        the gap, so the city's millions of wall points skip most segments without measuring them."""
        gx, gy = int(math.floor(x / cell)), int(math.floor(y / cell))
        segs = near_cache.get((gx, gy, gap))
        if segs is None:
            r = gap + 0.01
            segs = [(a, b, hw2, min(a[0], b[0]) - hw2 - r, max(a[0], b[0]) + hw2 + r, min(a[1], b[1]) - hw2 - r,
                     max(a[1], b[1]) + hw2 + r) for a, b, hw2 in near_segments(x, y)]
            near_cache[(gx, gy, gap)] = segs
        for a, b, hw2, x0, x1, y0, y1 in segs:
            if x0 <= x <= x1 and y0 <= y <= y1 and seg_dist(x, y, a, b)[0] - hw2 < gap:
                return True
        return False

    fronts = []
    for b in buildings:
        xs, ys = b[1::2], b[2::2]
        n = len(xs)
        mask = 0
        for i in range(min(n, 31)):
            ax, ay, bx, by = xs[i], ys[i], xs[(i + 1) % n], ys[(i + 1) % n]
            el = math.hypot(bx - ax, by - ay)
            if el < 2.5:
                continue
            ux, uy = (bx - ax) / el, (by - ay) / el
            mx, my = (ax + bx) / 2, (ay + by) / 2
            for a, c, hw2 in near_segments(mx, my):
                if hw2 * 2 < SHOP_ROAD_W:
                    continue
                sl = math.hypot(c[0] - a[0], c[1] - a[1])
                if sl < 0.5 or abs(((c[0] - a[0]) * ux + (c[1] - a[1]) * uy) / sl) < 0.85:
                    continue
                d, qx, qy = seg_dist(mx, my, a, c)
                # Close to the road and facing it (outward normal of a counter-clockwise wall is (uy, -ux)).
                if d - hw2 <= SHOP_NEAR and (qx - mx) * uy - (qy - my) * ux > 0:
                    mask |= 1 << i
                    break
        fronts.append(mask)

    # Junctions stay open: no wall within a road's half width plus 6 m of a node where three roads meet.
    deg, wid = {}, {}
    for r in roads:
        for k, i in enumerate(r["p"]):
            deg[i] = deg.get(i, 0) + (k > 0) + (k < len(r["p"]) - 1) + (2 if r.get("rb") else 0)
            wid[i] = max(wid.get(i, 0), r["w"])
    keep_out = {}
    for i, d in deg.items():
        if d >= 3:
            x, y = nodes[i]
            keep_out.setdefault((int(x // cell), int(y // cell)), []).append((x, y, wid[i] / 2 + 6))

    def near_junction(x, y):
        gx, gy = int(x // cell), int(y // cell)
        return any(math.hypot(x - jx, y - jy) < jr
                   for i in (gx - 1, gx, gx + 1) for j in (gy - 1, gy, gy + 1)
                   for jx, jy, jr in keep_out.get((i, j), []))

    spans = {}
    for bi, b in enumerate(buildings):
        if b[0] > 2 or fronts[bi]:
            continue
        xs, ys = b[1::2], b[2::2]
        cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
        best = None
        for a, c, hw2 in near_segments(cx, cy):
            d = seg_dist(cx, cy, a, c)[0] - hw2
            if best is None or d < best[0]:
                best = (d, a, c, hw2)
        if best is None:
            continue
        _, a, c, hw2 = best
        L = math.hypot(c[0] - a[0], c[1] - a[1])
        if L < 3:
            continue
        ux, uy = (c[0] - a[0]) / L, (c[1] - a[1]) / L
        nx, ny = -uy, ux
        side = 1 if (cx - a[0]) * nx + (cy - a[1]) * ny > 0 else -1
        offs = [((x - a[0]) * nx + (y - a[1]) * ny) * side for x, y in zip(xs, ys)]
        if min(offs) <= 0 or not WALL_SETBACK[0] <= min(offs) - hw2 <= WALL_SETBACK[1]:
            continue
        ts = [(x - a[0]) * ux + (y - a[1]) * uy for x, y in zip(xs, ys)]
        t0, t1 = max(0.0, min(ts) - 2.5), min(L, max(ts) + 2.5)
        if t1 - t0 < 3:
            continue
        key = (a[0], a[1], c[0], c[1], side)
        s = spans.setdefault(key, {"a": a, "u": (ux, uy), "n": (nx * side, ny * side), "hw2": hw2,
                                   "iv": [], "gates": []})
        s["iv"].append((t0, t1))
        s["gates"].append(min(t1, max(t0, (cx - a[0]) * ux + (cy - a[1]) * uy)))

    walls, gates = [], []
    for s in spans.values():
        ivs = sorted(s["iv"])
        merged = [list(ivs[0])]
        for t0, t1 in ivs[1:]:
            if t0 <= merged[-1][1] + 2.0:  # neighbours' walls join up
                merged[-1][1] = max(merged[-1][1], t1)
            else:
                merged.append([t0, t1])
        off = s["hw2"] + WALL_OFF
        (ax, ay), (ux, uy), (nx, ny) = s["a"], s["u"], s["n"]

        def at(t):
            return ax + ux * t + nx * off, ay + uy * t + ny * off

        def ok(t):
            x, y = at(t)
            return not road_within(x, y, WALL_OFF - 0.3) and not in_building(x, y) and not near_junction(x, y)

        last = None
        for g in sorted(s["gates"]):
            # A gate where the wall stands on both sides of it, not too close to the last one.
            if (last is None or g - last >= WALL_GATE + 1.5) and all(
                    any(t0 <= t <= t1 for t0, t1 in merged) and ok(t)
                    for t in (g - WALL_GATE / 2 - 0.5, g, g + WALL_GATE / 2 + 0.5)):
                (x0, y0), (x1, y1) = at(g - WALL_GATE / 2), at(g + WALL_GATE / 2)
                gates.append([round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1)])
                last = g

        for t0, t1 in merged:
            steps = int((t1 - t0) / 0.5)
            run = None
            for k in range(steps + 1):
                t = t0 + k * 0.5
                good = ok(t)
                if good:
                    run = [t, t] if run is None else [run[0], t]
                if run is not None and (not good or k == steps):
                    if run[1] - run[0] >= 1.5:
                        (x0, y0), (x1, y1) = at(run[0]), at(run[1])
                        walls.append([round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1)])
                    run = None
    return fronts, walls, gates


# ---------------- Landmarks (Map B2b) -----------------------------------
# Places of worship, filling stations and markets come from OpenStreetMap and, in the city, data/places: no mosque,
# church, station or market is placed where neither shows one.
WORSHIP_REACH = 25.0  # a point this close to a building's wall is that building
WORSHIP_MIN_AREA = 40.0  # m2: smaller footprints are a gatehouse or shed, not the hall
CANOPY = (7.0, 4.5)  # filling-station canopy half length (along the road) and half depth
CANOPY_SMALL = (5.0, 3.5)
CANOPY_APRON = 3.0  # open forecourt between the road's edge and the canopy
CANOPY_SLIDE = (0, 4, -4, 8, -8, 12, -12, 16, -16)  # metres along the road to find a clear spot
CANOPY_REACH = 40.0  # a fuel point further than this from a road of 6 m or more gets no canopy
CANOPY_CLEARS = 150.0  # m2: footprints this small under a canopy are the canopy or a kiosk, and go
CANOPY_TRACED = 450.0  # m2: a larger footprint touching the fuel point itself is the canopy, traced as a building
CANOPY_TRACED_NEAR = 12.0
MARKET_MERGE = 60.0  # market points this close together are one market
MARKET_REACH = 30.0  # stalls stand within this square around the market's point
STALL = (1.5, 1.4)  # stall half length (along the aisle) and half depth
STALL_STEP = (3.4, 4.4)  # stall spacing along and across the aisles
STALLS_MAX = 48


def _poly_hit(xs, ys, x, y):
    hit = False
    for i in range(len(xs)):
        j = i - 1
        if (ys[i] > y) != (ys[j] > y) and x < (xs[j] - xs[i]) * (y - ys[i]) / (ys[j] - ys[i]) + xs[i]:
            hit = not hit
    return hit


def _seg_dist(x, y, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / L))
    return math.hypot(x - (ax + t * dx), y - (ay + t * dy)), t


def _rect_points(cx, cy, ux, uy, a, b, step=1.0):
    """Points over a rectangle (centre, unit axis u, half sizes a along u and b across), edges included."""
    vx, vy = -uy, ux
    na, nb = max(1, int(math.ceil(2 * a / step))), max(1, int(math.ceil(2 * b / step)))
    for i in range(na + 1):
        for j in range(nb + 1):
            s, t = -a + 2 * a * i / na, -b + 2 * b * j / nb
            yield cx + ux * s + vx * t, cy + uy * s + vy * t


def _in_rect(x, y, cx, cy, ux, uy, a, b):
    dx, dy = x - cx, y - cy
    return abs(dx * ux + dy * uy) <= a and abs(-dx * uy + dy * ux) <= b


def _near_segs(grid, cell, x, y, reach=1):
    gx, gy = int(math.floor(x / cell)), int(math.floor(y / cell))
    for i in range(gx - reach, gx + reach + 1):
        for j in range(gy - reach, gy + reach + 1):
            yield from grid.get((i, j), [])


def _nearest_road(grid, cell, x, y, min_w=0.0, reach=1):
    best = None
    for a, b, hw2 in _near_segs(grid, cell, x, y, reach):
        if 2 * hw2 < min_w:
            continue
        d, t = _seg_dist(x, y, a[0], a[1], b[0], b[1])
        if best is None or d - hw2 < best[0]:
            best = (d - hw2, a, b, hw2, t)
    return best


def _poly_area(b):
    xs, ys = b[1::2], b[2::2]
    return abs(sum(xs[i] * ys[i - 1] - xs[i - 1] * ys[i] for i in range(len(xs)))) / 2


def _corner_grid(buildings, size=60.0):
    """Buildings by the cell of their first corner (Map C3a): a search within `size` of a point looks in the
    3 x 3 cells around it instead of every building in the city. Indices come out in ascending order."""
    g = {}
    for bi, b in enumerate(buildings):
        g.setdefault((math.floor(b[1] / size), math.floor(b[2] / size)), []).append(bi)

    def near(x, y):
        gx, gy = math.floor(x / size), math.floor(y / size)
        return sorted(bi for i in (gx - 1, gx, gx + 1) for j in (gy - 1, gy, gy + 1) for bi in g.get((i, j), []))
    return near


def forecourt(c, grid, cell):
    """The open ground in front of a canopy, from the road's edge to 1 m behind it, as a rectangle."""
    cx, cy, ux, uy, a, b = c
    road = _nearest_road(grid, cell, cx, cy, reach=2)
    d = road[0] if road else CANOPY_APRON
    nx, ny = -uy, ux
    # Which way is the road: the side where the edge distance shrinks.
    if road:
        _, ra, rb, hw2, t = road
        qx, qy = ra[0] + (rb[0] - ra[0]) * t, ra[1] + (rb[1] - ra[1]) * t
        if (qx - cx) * nx + (qy - cy) * ny > 0:
            nx, ny = -nx, -ny
    # From d - b (the road's edge, measured from the centre) out to b + 1 behind the canopy.
    near, far = -(d + b) + 0.5, b + 1
    mid = (near + far) / 2
    return cx + nx * mid, cy + ny * mid, ux, uy, a + 2, (far - near) / 2


def place_canopies(points, buildings, grid, cell):
    """Filling-station canopies [cx, cy, ux, uy, a, b] beside the road at each OSM fuel point.

    Footprint data often traces a canopy or forecourt kiosk as a building: footprints of one or two floors
    under the chosen canopy are removed if they are small (CANOPY_CLEARS) or, up to CANOPY_TRACED, stand at
    the fuel point itself. Returns canopies and how many footprints went.
    """
    def clearable(bi, x, y):
        b = buildings[bi]
        if b[0] > 2:
            return False
        area = _poly_area(b)
        if area <= CANOPY_CLEARS:
            return True
        xs, ys = b[1::2], b[2::2]
        d = 0.0 if _poly_hit(xs, ys, x, y) else min(
            _seg_dist(x, y, xs[i - 1], ys[i - 1], xs[i], ys[i])[0] for i in range(len(xs)))
        return area <= CANOPY_TRACED and d <= CANOPY_TRACED_NEAR

    canopies = []
    removed = set()
    near = _corner_grid(buildings)
    for kind, x, y in points:
        if kind != "fuel":
            continue
        road = _nearest_road(grid, cell, x, y, 6.0, reach=3)
        if road is None or road[0] > CANOPY_REACH:
            continue
        _, ra, rb, hw2, t = road
        L = math.hypot(rb[0] - ra[0], rb[1] - ra[1])
        ux, uy = (rb[0] - ra[0]) / L, (rb[1] - ra[1]) / L
        qx, qy = ra[0] + (rb[0] - ra[0]) * t, ra[1] + (rb[1] - ra[1]) * t
        side = 1 if (x - qx) * -uy + (y - qy) * ux >= 0 else -1
        best = None
        # The point's own side of the road first; a point in a dual road's median may mean either side.
        for a, b, nx, ny, slide in [(a, b, -uy * sd, ux * sd, sl) for a, b in (CANOPY, CANOPY_SMALL)
                                    for sd in (side, -side) for sl in CANOPY_SLIDE]:
            off = hw2 + CANOPY_APRON + b
            cx, cy = qx + ux * slide + nx * off, qy + uy * slide + ny * off
            ok, hits = True, set()
            for px, py in _rect_points(cx, cy, ux, uy, a + 0.5, b + 0.5):
                if min((_seg_dist(px, py, s0[0], s0[1], s1[0], s1[1])[0] - h for s0, s1, h in
                        _near_segs(grid, cell, px, py)), default=1e9) < CANOPY_APRON - 1.0:
                    ok = False
                    break
            if not ok:
                continue
            for bi in near(cx, cy):
                bld = buildings[bi]
                xs, ys = bld[1::2], bld[2::2]
                if bi in removed or abs(xs[0] - cx) > 60 or abs(ys[0] - cy) > 60:
                    continue
                if (any(_in_rect(xs[i], ys[i], cx, cy, ux, uy, a + 0.5, b + 0.5) for i in range(len(xs)))
                        or any(_poly_hit(xs, ys, px, py) for px, py in _rect_points(cx, cy, ux, uy, a + 0.5, b + 0.5))):
                    hits.add(bi)
            if not all(clearable(bi, x, y) for bi in hits):
                continue
            cost = sum(_poly_area(buildings[bi]) for bi in hits)
            if best is None or cost < best[0]:
                best = (cost, [round(cx, 1), round(cy, 1), round(ux, 4), round(uy, 4), a, b], hits)
            if cost == 0:
                break
        if best is not None:
            canopies.append(best[1])
            removed |= best[2]
    for bi in sorted(removed, reverse=True):
        buildings.pop(bi)
    return canopies, len(removed)


EXTRA_NEAR = 60.0  # a place from data/places this close to one of its kind in OpenStreetMap is the same place
SHOP_REACH = 40.0  # a bank or eatery is the building with a shop front this close to its point
SHOP_KINDS = {"bank": 0, "eatery": 1}


def extra_places(name, project, points):
    """The places in data/places/<name>.json that `points` [(kind, x, y)] lacks, in the same form, and the
    neighbourhood names [[name, x, y]]."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "places", f"{name}.json")
    extra, areas = [], []
    for kind, lon, lat, _, *named in load_json(path)["places"]:
        x, y = project({"lon": lon, "lat": lat})
        if kind == "area":
            areas.append([named[0], round(x), round(y)])
        elif not any(k == kind and math.hypot(px - x, py - y) < EXTRA_NEAR for k, px, py in points):
            extra.append((kind, x, y))
    return extra, areas


def place_shops(points, buildings, fronts, worship):
    """Banks and eateries: [[building index, 0 bank / 1 eatery]], the nearest building with a shop front."""
    taken = {bi for bi, _ in worship}
    out = {}
    boxes = [(bi, min(b[1::2]), min(b[2::2]), max(b[1::2]), max(b[2::2]))
             for bi, b in enumerate(buildings) if fronts[bi] and bi not in taken]
    for kind, x, y in points:
        if kind not in SHOP_KINDS:
            continue
        best = None
        for bi, x0, y0, x1, y1 in boxes:
            d = math.hypot(max(x0 - x, 0, x - x1), max(y0 - y, 0, y - y1))
            if d <= SHOP_REACH and bi not in out and (best is None or d < best[0]):
                best = (d, bi)
        if best is not None:
            out[best[1]] = SHOP_KINDS[kind]
    return [[bi, k] for bi, k in sorted(out.items())]


# Hand-made models (REAL-1), by the name the overrides' `places` use. src/render/world.ts draws them.
MODELS = {"post-office": 0, "security-post": 1}


def place_models(places, proj, buildings, fronts, worship):
    """Buildings drawn as a hand-made model: [[building index, [model, front wall]]]. The building is the one the
    place stands in; its front is the longest wall turned towards the `faces` point. The front loses its shop front,
    and a building that never was a shop loses them all."""
    out = []
    for p in places:
        if "model" in p:
            bi, front = _model_front(p, proj, buildings)
            fronts[bi] = fronts[bi] & ~(1 << front) if p["model"] == "post-office" else 0
            out.append([bi, [MODELS[p["model"]], front]])
    if {bi for bi, _ in out} & {bi for bi, _ in worship}:
        raise SystemExit("A building with a model is also a place of worship")
    return out


def _model_front(p, proj, buildings):
    """The building a model's place stands in, and the wall that is its front."""
    x, y = proj(p)
    fx, fy = proj({"lat": p["faces"][0], "lon": p["faces"][1]})
    for bi, b in enumerate(buildings):
        xs, ys = b[1::2], b[2::2]
        if not (min(xs) <= x <= max(xs) and min(ys) <= y <= max(ys)) or not _inside(x, y, xs, ys):
            continue

        def turned(i):
            j = (i + 1) % len(xs)  # outward is to the right of i -> j
            return (ys[j] - ys[i]) * (fx - x) - (xs[j] - xs[i]) * (fy - y)
        return bi, max(range(len(xs)), key=turned)
    raise SystemExit(f"No building at {p['name']} for its model")


def clear_yards(places, proj, buildings):
    """Takes out the buildings whose middle is in the open yard before a model's front. Returns how many."""
    gone = 0
    for p in places:
        if "yard" not in p:
            continue
        bi, i = _model_front(p, proj, buildings)
        b = buildings[bi]
        n = len(b) // 2
        ax, ay, bx, by = b[1 + 2 * i], b[2 + 2 * i], b[1 + 2 * ((i + 1) % n)], b[2 + 2 * ((i + 1) % n)]
        size = math.hypot(bx - ax, by - ay)
        ux, uy = (bx - ax) / size, (by - ay) / size

        def before(o):
            x, y = sum(o[1::2]) / (len(o) // 2) - ax, sum(o[2::2]) / (len(o) // 2) - ay
            return 0 < x * ux + y * uy < size and 0 < x * uy - y * ux < p["yard"]
        keep = [o for o in buildings if not before(o)]
        gone += len(buildings) - len(keep)
        buildings[:] = keep
    return gone


def _inside(x, y, xs, ys):
    hit = False
    for i in range(len(xs)):
        j = i - 1
        if (ys[i] > y) != (ys[j] > y) and x < (xs[j] - xs[i]) * (y - ys[i]) / (ys[j] - ys[i]) + xs[i]:
            hit = not hit
    return hit


def place_landmarks(points, buildings, fronts, walls, gates, trees, canopies, grid, cell, in_building):
    """Mosques and churches (which building) and market stalls, around the canopies already placed.

    `points` is [(kind, x, y)] with kind "mosque", "church", "fuel" or "market". Returns worship
    [[building index, 0 mosque / 1 church]] and stalls as [cx, cy, ux, uy, a, b] rectangles. Shop fronts on
    worship buildings are cleared, and compound walls and gates across a forecourt are cut away.
    """
    def segs(x, y):
        gx, gy = int(math.floor(x / cell)), int(math.floor(y / cell))
        for i in (gx - 1, gx, gx + 1):
            for j in (gy - 1, gy, gy + 1):
                yield from grid.get((i, j), [])

    def edge_dist(x, y):
        return min((_seg_dist(x, y, a[0], a[1], b[0], b[1])[0] - hw2 for a, b, hw2 in segs(x, y)), default=1e9)

    def nearest_road(x, y, min_w=0.0):
        best = None
        for a, b, hw2 in segs(x, y):
            if 2 * hw2 < min_w:
                continue
            d, t = _seg_dist(x, y, a[0], a[1], b[0], b[1])
            if best is None or d - hw2 < best[0]:
                best = (d - hw2, a, b, hw2, t)
        return best

    def area(b):
        xs, ys = b[1::2], b[2::2]
        return abs(sum(xs[i] * ys[i - 1] - xs[i - 1] * ys[i] for i in range(len(xs)))) / 2

    # Map C3a: buildings by the cells their box (plus WORSHIP_REACH) covers, and by their first corner.
    boxes = {}
    for bi, b in enumerate(buildings):
        xs, ys = b[1::2], b[2::2]
        r = WORSHIP_REACH
        for i in range(math.floor((min(xs) - r) / 50), math.floor((max(xs) + r) / 50) + 1):
            for j in range(math.floor((min(ys) - r) / 50), math.floor((max(ys) + r) / 50) + 1):
                boxes.setdefault((i, j), []).append(bi)
    near = _corner_grid(buildings)

    def building_at(x, y):
        best = None
        for bi in boxes.get((math.floor(x / 50), math.floor(y / 50)), []):
            b = buildings[bi]
            xs, ys = b[1::2], b[2::2]
            if min(xs) - WORSHIP_REACH > x or max(xs) + WORSHIP_REACH < x:
                continue
            if min(ys) - WORSHIP_REACH > y or max(ys) + WORSHIP_REACH < y:
                continue
            if area(b) < WORSHIP_MIN_AREA:
                continue
            d = 0.0 if _poly_hit(xs, ys, x, y) else min(
                _seg_dist(x, y, xs[i - 1], ys[i - 1], xs[i], ys[i])[0] for i in range(len(xs)))
            if d <= WORSHIP_REACH and (best is None or d < best[0]):
                best = (d, bi)
        return None if best is None else best[1]

    worship = {}
    for kind, x, y in points:
        if kind in ("mosque", "church"):
            bi = building_at(x, y)
            if bi is not None and bi not in worship:
                worship[bi] = 0 if kind == "mosque" else 1
                fronts[bi] = 0

    # Open ground: off every road, outside buildings, away from walls and tree trunks.
    wall_list = walls + gates

    wall_cells = {}
    for w in wall_list:  # by the 20 m cells their box (plus 5 m, the most `wall_near` is asked for) covers
        for i in range(math.floor((min(w[0], w[2]) - 5) / 20), math.floor((max(w[0], w[2]) + 5) / 20) + 1):
            for j in range(math.floor((min(w[1], w[3]) - 5) / 20), math.floor((max(w[1], w[3]) + 5) / 20) + 1):
                wall_cells.setdefault((i, j), []).append(w)

    def wall_near(x, y, r):
        assert r <= 5
        return any(_seg_dist(x, y, w[0], w[1], w[2], w[3])[0] < r
                   for w in wall_cells.get((math.floor(x / 20), math.floor(y / 20)), [])
                   if min(w[0], w[2]) - r <= x <= max(w[0], w[2]) + r and min(w[1], w[3]) - r <= y <= max(w[1], w[3]) + r)

    def clear(cx, cy, ux, uy, a, b, road_gap):
        for px, py in _rect_points(cx, cy, ux, uy, a + 0.5, b + 0.5):
            if in_building(px, py) or edge_dist(px, py) < road_gap:
                return False
        for bi in near(cx, cy):
            xs, ys = buildings[bi][1::2], buildings[bi][2::2]
            if abs(xs[0] - cx) > 60 or abs(ys[0] - cy) > 60:
                continue
            if any(_in_rect(xs[i], ys[i], cx, cy, ux, uy, a + 0.5, b + 0.5) for i in range(len(xs))):
                return False
        return True

    def cut_walls(cx, cy, ux, uy, a, b):
        """Removes the parts of compound walls and gates inside a rectangle; pieces under 1.5 m go too."""
        reach = math.hypot(a, b) + 0.01  # no point further than this from the centre is inside the rectangle
        for lst in (walls, gates):
            kept = []
            for w in lst:
                L = math.hypot(w[2] - w[0], w[3] - w[1])
                if (min(w[0], w[2]) > cx + reach or max(w[0], w[2]) < cx - reach
                        or min(w[1], w[3]) > cy + reach or max(w[1], w[3]) < cy - reach):
                    # Map C3a: nowhere near, so whole, as the walk below would find (under 1.5 m, gone).
                    if L >= 1.5:
                        kept.append(w)
                    continue
                n = max(1, int(L / 0.25))
                run, out = None, []
                for k in range(n + 1):
                    t = k / n
                    x, y = w[0] + (w[2] - w[0]) * t, w[1] + (w[3] - w[1]) * t
                    inside_r = _in_rect(x, y, cx, cy, ux, uy, a, b)
                    if not inside_r:
                        run = [t, t] if run is None else [run[0], t]
                    if (inside_r or k == n) and run is not None:
                        if (run[1] - run[0]) * L >= 1.5:
                            out.append(run)
                        run = None
                if len(out) == 1 and out[0] == [0.0, 1.0]:
                    kept.append(w)
                    continue
                for t0, t1 in out:
                    kept.append([round(w[0] + (w[2] - w[0]) * t0, 1), round(w[1] + (w[3] - w[1]) * t0, 1),
                                 round(w[0] + (w[2] - w[0]) * t1, 1), round(w[1] + (w[3] - w[1]) * t1, 1)])
            lst[:] = kept

    for c in canopies:
        # The forecourt, from the road's edge to behind the canopy, stays open.
        cut_walls(*forecourt(c, grid, cell))

    markets = []
    for kind, x, y in points:
        if kind == "market" and all(math.hypot(x - mx, y - my) > MARKET_MERGE for mx, my in markets):
            markets.append((x, y))
    trunks = {}
    for tx, ty, _ in trees:
        trunks.setdefault((int(tx // 10), int(ty // 10)), []).append((tx, ty))

    def near_trunk(x, y, r):
        for i in (int(x // 10) - 1, int(x // 10), int(x // 10) + 1):
            for j in (int(y // 10) - 1, int(y // 10), int(y // 10) + 1):
                if any(math.hypot(x - tx, y - ty) < r for tx, ty in trunks.get((i, j), [])):
                    return True
        return False

    stalls = []
    for mx, my in markets:
        road = nearest_road(mx, my)
        if road is None:
            continue
        _, ra, rb, _, _ = road
        L = math.hypot(rb[0] - ra[0], rb[1] - ra[1])
        ux, uy = (rb[0] - ra[0]) / L, (rb[1] - ra[1]) / L
        vx, vy = -uy, ux
        cand = []
        n_u, n_v = int(MARKET_REACH / STALL_STEP[0]), int(MARKET_REACH / STALL_STEP[1])
        for i in range(-n_u, n_u + 1):
            for j in range(-n_v, n_v + 1):
                cx = mx + ux * i * STALL_STEP[0] + vx * j * STALL_STEP[1]
                cy = my + uy * i * STALL_STEP[0] + vy * j * STALL_STEP[1]
                cand.append((math.hypot(cx - mx, cy - my), cx, cy))
        cand.sort()
        placed = 0
        for _, cx, cy in cand:
            if placed >= STALLS_MAX:
                break
            a, b = STALL
            if not clear(cx, cy, ux, uy, a, b, 1.0):
                continue
            if wall_near(cx, cy, math.hypot(a, b) + 0.4) or near_trunk(cx, cy, math.hypot(a, b) + 0.4):
                continue
            if any(_in_rect(cx, cy, c[0], c[1], c[2], c[3], c[4] + a + 1, c[5] + b + 1) for c in canopies):
                continue
            stalls.append([round(cx, 1), round(cy, 1), round(ux, 4), round(uy, 4), a, b])
            placed += 1
    return [[bi, k] for bi, k in sorted(worship.items())], stalls


DEM_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "dem", "ilorin_glo30")
TERRAIN_STEP = 20.0  # game metres between height samples
TERRAIN_MARGIN = 300.0  # past the zone bounds, so the edge of the ground stays in the haze
DEM_SMOOTH = 2  # box blur radius in source cells (5 x 5 cells, about 150 m): the model includes buildings
# R3a (owner, 2026-12-18): the hills are drawn twice as tall as they are, so they can be seen from the keke
# (the slope pull in src/sim/vehicle.ts is halved to match, so they drive the same).
RELIEF = 2.0


def load_dem(path=DEM_PATH):
    with open(path + ".json", encoding="utf-8") as f:
        meta = json.load(f)
    raw = array.array("h")
    with open(path + ".i16", "rb") as f:
        raw.frombytes(f.read())
    if sys.byteorder != "little":
        raw.byteswap()
    assert len(raw) == meta["cols"] * meta["rows"], "height file and its .json disagree"
    return meta, raw


def build_terrain(bounds, to_lonlat, scale, dem=None):
    """Heights on a regular game-metre grid, smoothed, scaled like distances and measured from the lowest."""
    meta, raw = dem or load_dem()
    cols, rows, step = meta["cols"], meta["rows"], meta["step"]
    x0 = math.floor((bounds[0] - TERRAIN_MARGIN) / TERRAIN_STEP) * TERRAIN_STEP
    y0 = math.floor((bounds[1] - TERRAIN_MARGIN) / TERRAIN_STEP) * TERRAIN_STEP
    nx = int(math.ceil((bounds[2] + TERRAIN_MARGIN - x0) / TERRAIN_STEP)) + 1
    ny = int(math.ceil((bounds[3] + TERRAIN_MARGIN - y0) / TERRAIN_STEP)) + 1

    def cell(c, r):
        c = min(cols - 1, max(0, c))
        r = min(rows - 1, max(0, r))
        return raw[r * cols + c] / 10.0

    cache = {}

    def smooth(c, r):
        if (c, r) not in cache:
            k = DEM_SMOOTH
            vals = [cell(c + i, r + j) for i in range(-k, k + 1) for j in range(-k, k + 1)]
            cache[(c, r)] = sum(vals) / len(vals)
        return cache[(c, r)]

    def height(lon, lat):
        fc = (lon - meta["lon0"]) / step
        fr = (meta["lat0"] - lat) / step
        c, r = int(math.floor(fc)), int(math.floor(fr))
        tc, tr = fc - c, fr - r
        top = smooth(c, r) * (1 - tc) + smooth(c + 1, r) * tc
        bot = smooth(c, r + 1) * (1 - tc) + smooth(c + 1, r + 1) * tc
        return top * (1 - tr) + bot * tr

    hs = []
    for j in range(ny):
        for i in range(nx):
            lon, lat = to_lonlat(x0 + i * TERRAIN_STEP, y0 + j * TERRAIN_STEP)
            hs.append(height(lon, lat))
    base = min(hs)
    return {
        "x0": x0,
        "y0": y0,
        "step": TERRAIN_STEP,
        "cols": nx,
        "rows": ny,
        # Row by row from the south-west corner, in game metres above the lowest point.
        "h": [round((h - base) * scale * RELIEF, 1) for h in hs],
        "base": round(base, 1),
        "attribution": meta["attribution"],
    }


COVER_STEP = 10.0  # game metres per land-cover cell, about the source's 9 m


def build_cover(bounds, to_lonlat, src):
    """Land cover (ESA WorldCover classes as letters) on a game-metre grid over the terrain's area.

    Row by row from the south-west corner, one letter per cell; outside the source counts as built-up.
    """
    x0 = math.floor((bounds[0] - TERRAIN_MARGIN) / COVER_STEP) * COVER_STEP
    y0 = math.floor((bounds[1] - TERRAIN_MARGIN) / COVER_STEP) * COVER_STEP
    nx = int(math.ceil((bounds[2] + TERRAIN_MARGIN - x0) / COVER_STEP))
    ny = int(math.ceil((bounds[3] + TERRAIN_MARGIN - y0) / COVER_STEP))
    cells, cols, rows, step = src["cells"], src["cols"], src["rows"], src["step"]
    out = []
    for j in range(ny):
        for i in range(nx):
            lon, lat = to_lonlat(x0 + (i + 0.5) * COVER_STEP, y0 + (j + 0.5) * COVER_STEP)
            c = int(math.floor((lon - src["west"]) / step))
            r = int(math.floor((src["north"] - lat) / step))
            out.append(cells[r * cols + c] if 0 <= c < cols and 0 <= r < rows else "b")
    return {"x0": x0, "y0": y0, "step": COVER_STEP, "cols": nx, "rows": ny, "c": "".join(out),
            "attribution": "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021)"
                           " processed by ESA WorldCover consortium (CC BY 4.0)"}


# ---------------- Potholes (REAL-5) -------------------------------------
POTHOLE_SEED = 20261121
POTHOLE_EVERY_MINOR = 110.0  # game metres between potholes on side streets
POTHOLE_EVERY_MAJOR = 380.0  # main roads (10 m wide or more) are kept in better repair
POTHOLE_GAP = 18.0  # no two potholes closer than this
POTHOLE_CLEAR_JUNCTION = 22.0  # none in the middle of a junction
POTHOLE_CLEAR_ROUNDABOUT = 15.0  # none on or right beside a roundabout


def place_potholes(out_nodes, roads, roundabouts, junctions):
    """Potholes along the roads, the same on every build: [x, y, radius, deep (0 or 1)]."""
    rnd = random.Random(POTHOLE_SEED)
    out = []

    # Map C2b: junctions and potholes already placed are looked up in grids of the clearance's size (the same
    # answers as trying them all, which took minutes over the city).
    def cell(x, y, size):
        return math.floor(x / size), math.floor(y / size)

    def near(grid, x, y, size):
        gx, gy = cell(x, y, size)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                yield from grid.get((gx + dx, gy + dy), ())

    jgrid, pgrid = defaultdict(list), defaultdict(list)
    for j in junctions:
        jgrid[cell(j["x"], j["y"], POTHOLE_CLEAR_JUNCTION)].append(j)
    for r in roads:
        if r.get("rb") or r.get("part") or (r.get("rise") and "was" not in r):
            continue
        every = POTHOLE_EVERY_MAJOR if r["w"] >= 10 else POTHOLE_EVERY_MINOR
        # GERI-1: near an underpass, along the road as it was before it was cut and moved, so the potholes of every
        # road after it stay where they were; the ones that aren't on the road any more are left out.
        was = r.get("was")
        pts = was or [out_nodes[i] for i in r["p"]]
        nxt = rnd.uniform(0.3, 1.0) * every
        run = 0.0
        for a, b in zip(pts, pts[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            seg = math.hypot(dx, dy)
            while seg > 0 and run + seg >= nxt:
                t = (nxt - run) / seg
                nxt += every * rnd.uniform(0.7, 1.3)
                rad = rnd.uniform(0.7, 1.2)
                deep = 1 if rnd.random() < 0.3 else 0
                side = rnd.uniform(-1, 1)
                room = r["w"] / 2 - rad - 0.6
                if room <= 0:
                    continue
                ux, uy = dx / seg, dy / seg
                x = a[0] + dx * t - uy * side * room
                y = a[1] + dy * t + ux * side * room
                if was and (r.get("rise") or road_dist(r, out_nodes, x, y) > room + 0.3):
                    continue
                if any(math.hypot(x - j["x"], y - j["y"]) < POTHOLE_CLEAR_JUNCTION
                       for j in near(jgrid, x, y, POTHOLE_CLEAR_JUNCTION)):
                    continue
                if any(math.hypot(x - rb["x"], y - rb["y"]) < rb["r"] + POTHOLE_CLEAR_ROUNDABOUT for rb in roundabouts):
                    continue
                if any(math.hypot(x - q[0], y - q[1]) < POTHOLE_GAP for q in near(pgrid, x, y, POTHOLE_GAP)):
                    continue
                q = [round(x, 1), round(y, 1), round(rad, 2), deep]
                out.append(q)
                pgrid[cell(q[0], q[1], POTHOLE_GAP)].append(q)
            run += seg
    return out


# R4: kerbs on the main roads. A median runs between the two halves of a dual carriageway, and a low kerb runs
# along the outer edge of every trunk and primary road. Keep the widths in step with src/world/kerbs.ts.
KERB_W = 0.3  # a side kerb's width; it stands just outside the road's edge
MEDIAN_W = 1.75  # the median's width, 1.25 times the keke's (owner: the keke's width, at most 1.5 times)
MEDIAN_MAX = 2.1  # edge to edge: where the halves are further apart, each gets a kerb along its inner edge (owner)
MEDIAN_MIN = 1.0  # centre to centre: closer than this the halves are meeting, and the median has ended
PAIR_REACH = 30.0  # an opposite one-way main road within this of the centreline is the other half
KERB_STEP = 2.0  # metres between the points the kerbs are worked out at
KERB_CORNER = 3.5  # a side kerb stays open this far either side of a joining road, so the keke can turn in
MEDIAN_CORNER = 2.0  # likewise for the median where a road crosses between the halves
MEDIAN_RUN = 12.0  # a shorter stretch of median is left out
MEDIAN_JOIN = 5.0  # metres: a break in a median shorter than this is closed
KERB_RUN = 12.0  # the longest kerb piece, so each follows the ground and stays in one tile
KERB_OPEN_WAYS = ("service", "footway", "path", "pedestrian", "track", "cycleway", "steps")
PATH_HALF = 2.0  # half the width of a service road or path, for the openings


def _simplify(pts, tol=0.05):
    """Douglas-Peucker: drops points that lie within tol of the line through their neighbours."""
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    far, k = 0.0, 0
    for i in range(1, len(pts) - 1):
        d, _ = _seg_dist(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1])
        if d > far:
            far, k = d, i
    if far <= tol:
        return [a, b]
    return _simplify(pts[:k + 1], tol)[:-1] + _simplify(pts[k:], tol)


def _pieces(run):
    """A run of points as [x0, y0, x1, y1] pieces, none longer than KERB_RUN."""
    out = []
    pts = _simplify(run)
    for a, b in zip(pts, pts[1:]):
        n = max(1, math.ceil(math.dist(a, b) / KERB_RUN))
        for k in range(n):
            p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
            q = (a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n)
            out.append([round(p[0], 2), round(p[1], 2), round(q[0], 2), round(q[1], 2)])
    return out


def place_kerbs(roads, out_nodes, big, paths, canopies, grid, cell):
    """Side kerbs and medians as [x0, y0, x1, y1] pieces along their middle lines.

    Side kerbs open wherever another road, a service road or path, or a filling station's forecourt meets them,
    and never stand on a road. A median opens only where a road crosses between the two halves (it has points
    on both), which is where the road network lets the keke cross too. Up on a flyover's deck only the deck's
    own roads count, and the deck has parapets instead of side kerbs; an underpass's cutting is the same."""
    S = 20.0
    segs = []
    seg_grid = {}
    for ri, r in enumerate(roads):
        rise = r.get("rise")
        for i, (u, v) in enumerate(zip(r["p"], r["p"][1:])):
            a, b = out_nodes[u], out_nodes[v]
            if a == b:
                continue
            up = bool(rise) and max(abs(rise[i]), abs(rise[i + 1])) >= FLY_LOW
            segs.append((ri, a, b, r["w"] / 2, up))
            k = len(segs) - 1
            for gx in range(math.floor((min(a[0], b[0]) - 8) / S), math.floor((max(a[0], b[0]) + 8) / S) + 1):
                for gy in range(math.floor((min(a[1], b[1]) - 8) / S), math.floor((max(a[1], b[1]) + 8) / S) + 1):
                    seg_grid.setdefault((gx, gy), []).append(k)
    path_segs = []
    path_grid = {}
    for pts in paths:
        for a, b in zip(pts, pts[1:]):
            path_segs.append((a, b))
            k = len(path_segs) - 1
            for gx in range(math.floor((min(a[0], b[0]) - 8) / S), math.floor((max(a[0], b[0]) + 8) / S) + 1):
                for gy in range(math.floor((min(a[1], b[1]) - 8) / S), math.floor((max(a[1], b[1]) + 8) / S) + 1):
                    path_grid.setdefault((gx, gy), []).append(k)
    yards = [forecourt(c, grid, cell) for c in canopies]

    def near(g, x, y, reach=1):
        gx, gy = math.floor(x / S), math.floor(y / S)
        seen = set()
        for i in range(gx - reach, gx + reach + 1):
            for j in range(gy - reach, gy + reach + 1):
                for k in g.get((i, j), ()):
                    if k not in seen:
                        seen.add(k)
                        yield k

    node_roads = {}
    for ri, r in enumerate(roads):
        for n in r["p"]:
            node_roads.setdefault(n, set()).add(ri)

    def touches(ri):
        """The roads that share a node with road ri."""
        out = set()
        for n in roads[ri]["p"]:
            out |= node_roads[n]
        out.discard(ri)
        return out

    def rise_at(r, i, t):
        rise = r.get("rise")
        return abs(rise[i] + (rise[i + 1] - rise[i]) * t) if rise else 0.0

    def parallel(k, ux, uy):
        """A main road's piece running within 25 degrees of (ux, uy): the same carriageway or its other half."""
        ri, a, b, _, _ = segs[k]
        if ri not in big:
            return False
        dx, dy = b[0] - a[0], b[1] - a[1]
        return abs(dx * ux + dy * uy) / (math.hypot(dx, dy) or 1.0) > math.cos(math.radians(25))

    kerbs, medians = [], []
    done = {}  # median points so far, by 4 m cell: (x, y, the road that found it)
    for ri in sorted(big):
        r = roads[ri]
        P = [out_nodes[n] for n in r["p"]]
        hw = r["w"] / 2
        cross_of = {}
        # Points every KERB_STEP metres: position, direction, how far the edge is from the middle there (more
        # at a bend, so the kerb keeps its distance from both segments), rise there.
        samples = []
        last = None
        for i, (a, b) in enumerate(zip(P, P[1:])):
            L = math.dist(a, b)
            if L < 0.05:
                continue
            ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            n = max(1, math.ceil(L / KERB_STEP))
            for k in range(n + 1 if i == len(P) - 2 else n):
                t = k / n
                dx, dy, miter = ux, uy, 1.0
                if k == 0 and last:
                    bx, by = last[0] + ux, last[1] + uy
                    bl = math.hypot(bx, by)
                    if bl > 0.2:
                        dx, dy = bx / bl, by / bl
                        miter = 1.0 / max(0.5, dx * ux + dy * uy)
                samples.append(((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), (dx, dy), miter,
                                rise_at(r, i, t)))
            last = (ux, uy)
        runs = {1: [], -1: []}
        cur = {1: [], -1: []}
        mruns, mcur, mkey = [], [], None

        def close(side):
            if len(cur[side]) > 1:
                runs[side].append(cur[side])
            cur[side] = []

        for (px, py), (ux, uy), miter, rise in samples:
            up = rise >= FLY_LOW
            # The other half: the nearest opposite one-way main road beside this point.
            partner = None
            if r.get("ow"):
                for k in near(seg_grid, px, py, 2):
                    rj, a, b, phw, _ = segs[k]
                    # A flyover's halves pair with each other all along, never with the roads alongside.
                    if rj == ri or rj not in big or not roads[rj].get("ow") or (
                            bool(roads[rj].get("rise")) != bool(r.get("rise"))):
                        continue
                    dx, dy = b[0] - a[0], b[1] - a[1]
                    L = math.hypot(dx, dy)
                    if (dx * ux + dy * uy) / L > -0.85:
                        continue
                    d, t = _seg_dist(px, py, a[0], a[1], b[0], b[1])
                    if d < PAIR_REACH and (partner is None or d < partner[0]):
                        partner = (d, rj, (a[0] + dx * t, a[1] + dy * t), phw)
            side_of = 0
            gap = None
            if partner and partner[0] >= MEDIAN_MIN:
                d, rj, q, phw = partner
                side_of = 1 if ux * (q[1] - py) - uy * (q[0] - px) > 0 else -1
                gap = d - hw - phw
            # The median, from whichever half reaches it first (the other half finds it there).
            m = None
            if gap is not None and gap <= MEDIAN_MAX:
                rj = partner[1]
                if rj not in cross_of:
                    cross_of[rj] = touches(ri) & touches(rj)
                mx, my = (px + partner[2][0]) / 2, (py + partner[2][1]) / 2
                ok = True
                for k in near(seg_grid, mx, my):
                    sk, a, b, shw, sup = segs[k]
                    if sup != up or sk in (ri, rj):
                        continue
                    dd, t = _seg_dist(mx, my, a[0], a[1], b[0], b[1])
                    # A road crossing between the halves, or a third carriageway between them (where roads
                    # merge): no median here. Each half's own continuation, past a split in OSM, is beside
                    # its half, not between.
                    third = False
                    if parallel(k, ux, uy) and dd < shw - 1.5:
                        fx, fy = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
                        qx, qy = partner[2][0] - px, partner[2][1] - py
                        f = ((fx - px) * qx + (fy - py) * qy) / (qx * qx + qy * qy or 1.0)
                        third = 0.15 < f < 0.85
                    if third or (sk in cross_of[rj] and dd < shw + MEDIAN_W / 2 + MEDIAN_CORNER):
                        ok = False
                        break
                if ok and not any(o != ri and math.hypot(x - mx, y - my) < 1.0
                                  for i in range(math.floor(mx / 4) - 1, math.floor(mx / 4) + 2)
                                  for j in range(math.floor(my / 4) - 1, math.floor(my / 4) + 2)
                                  for x, y, o in done.get((i, j), ())):
                    m = (mx, my)
                    done.setdefault((math.floor(mx / 4), math.floor(my / 4)), []).append((mx, my, ri))
            key = up if m else None
            # A new run where the median stops or jumps (to another pair). Where the level changes (a ramp's
            # foot) it carries straight on, in a new run so that each piece is on one level.
            jump = bool(m and mcur and math.dist(m, mcur[-1]) > KERB_STEP * 1.5)
            if key != mkey or jump:
                if key is not None and mkey is not None and not jump:
                    mcur.append(m)
                if len(mcur) > 1:
                    mruns.append(mcur)
                mcur, mkey = [], key
            if m:
                mcur.append(m)
            # The side kerbs: on the outer side, and on the inner side too where the halves are far apart.
            for side in (1, -1):
                inner = side == side_of
                if up or (inner and gap is not None and gap <= MEDIAN_MAX):
                    close(side)
                    continue
                off = (hw + KERB_W / 2) * miter
                kx, ky = px - uy * off * side, py + ux * off * side
                ok = True
                for k in near(seg_grid, kx, ky):
                    sk, a, b, shw, sup = segs[k]
                    dd, _ = _seg_dist(kx, ky, a[0], a[1], b[0], b[1])
                    if sup:
                        # Not under a flyover's deck, whose parapets and ramp walls are there instead.
                        bad = dd < shw + FLY_MARGIN + KERB_W
                    elif sk == ri:
                        # Its own road elsewhere (a sharp bend).
                        bad = dd < shw + KERB_W / 2 - 0.05
                    else:
                        bad = dd < shw + KERB_W / 2 + 0.2 or (dd < shw + KERB_CORNER and not parallel(k, ux, uy))
                    if bad:
                        ok = False
                        break
                if ok:
                    for k in near(path_grid, kx, ky):
                        a, b = path_segs[k]
                        if _seg_dist(kx, ky, a[0], a[1], b[0], b[1])[0] < PATH_HALF + KERB_CORNER:
                            ok = False
                            break
                if ok:
                    for fx, fy, fux, fuy, fa, fb in yards:
                        if _in_rect(kx, ky, fx, fy, fux, fuy, fa + KERB_CORNER, fb + 1.0):
                            ok = False
                            break
                if ok:
                    cur[side].append((kx, ky))
                else:
                    close(side)
        if len(mcur) > 1:
            mruns.append(mcur)
        for side in (1, -1):
            close(side)
            for run in runs[side]:
                kerbs += _pieces(run)
        for run in mruns:
            # Scraps where carriageways merge are not medians.
            if sum(math.dist(a, b) for a, b in zip(run, run[1:])) >= MEDIAN_RUN:
                medians += _pieces(run)
    return kerbs, medians + _median_joins(medians)


def _median_joins(medians):
    """Pieces that carry a median on where one carriageway's stretch stops just short of the next one's (OSM
    splits a road into several). A real opening is much wider: it takes a road and its corners."""
    used = {}
    for m in medians:
        for p in (tuple(m[:2]), tuple(m[2:])):
            used[p] = used.get(p, 0) + 1
    ends = []
    for x0, y0, x1, y1 in medians:
        L = math.hypot(x1 - x0, y1 - y0) or 1.0
        u = ((x1 - x0) / L, (y1 - y0) / L)
        if used[(x0, y0)] == 1:
            ends.append((x0, y0, -u[0], -u[1]))
        if used[(x1, y1)] == 1:
            ends.append((x1, y1, u[0], u[1]))
    grid = {}
    for k, e in enumerate(ends):
        grid.setdefault((math.floor(e[0] / MEDIAN_JOIN), math.floor(e[1] / MEDIAN_JOIN)), []).append(k)
    out, taken = [], set()
    for k, (x, y, ux, uy) in enumerate(ends):
        if k in taken:
            continue
        best = None
        gx, gy = math.floor(x / MEDIAN_JOIN), math.floor(y / MEDIAN_JOIN)
        for i in range(gx - 1, gx + 2):
            for j in range(gy - 1, gy + 2):
                for m in grid.get((i, j), ()):
                    qx, qy, vx, vy = ends[m]
                    d = math.hypot(qx - x, qy - y)
                    # Straight ahead of this end, and pointing back at it.
                    if m == k or m in taken or not 0.05 < d <= MEDIAN_JOIN or ux * vx + uy * vy > -0.8 or (
                            (qx - x) * ux + (qy - y) * uy < 0.7 * d):
                        continue
                    if best is None or d < best[0]:
                        best = (d, m)
        if best:
            taken |= {k, best[1]}
            out.append([x, y, ends[best[1]][0], ends[best[1]][1]])
    return out


# Map C1: the game streams the per-area data in square tiles around the keke.
TILE = 250  # metres: at most a few hundred buildings a tile, so one tile's meshes build in one frame
TILE_PARTS = ("buildings", "fronts", "worship", "walls", "gates", "trees", "canopies", "stalls", "junctions",
              "potholes", "kerbs", "medians")
COVER_REACH = 30.0  # metres of land cover kept past a tile's ground, for the tint's blur at its edge


def _owned(lo, step, n, c):
    """Cells i of a grid (origin lo, n cells) whose origin lo + i * step lies in tile column c."""
    a = max(0, math.ceil((c * TILE - lo) / step))
    b = min(n, math.ceil(((c + 1) * TILE - lo) / step))
    return a, b


def terrain_patches(t):
    """Map C2a: each tile owns the ground cells whose south-west corner lies in it, and keeps the heights of
    their corners plus one more ring (for the normals at its edge): {i, j, w, h} in the whole grid's indices."""
    cells_x, cells_y = t["cols"] - 1, t["rows"] - 1
    cols = range(math.floor(t["x0"] / TILE), math.floor((t["x0"] + (cells_x - 1) * t["step"]) / TILE) + 1)
    rows = range(math.floor(t["y0"] / TILE), math.floor((t["y0"] + (cells_y - 1) * t["step"]) / TILE) + 1)
    out = {}
    for c in cols:
        ia, ib = _owned(t["x0"], t["step"], cells_x, c)
        for r in rows:
            ja, jb = _owned(t["y0"], t["step"], cells_y, r)
            if ia >= ib or ja >= jb:
                continue
            i0, i1 = max(0, ia - 1), min(t["cols"] - 1, ib + 1)
            j0, j1 = max(0, ja - 1), min(t["rows"] - 1, jb + 1)
            out[(c, r)] = {"i": i0, "j": j0, "w": i1 - i0 + 1,
                           "h": [t["h"][j * t["cols"] + i] for j in range(j0, j1 + 1) for i in range(i0, i1 + 1)]}
    return out


def cover_patch(cv, x0, y0, x1, y1):
    """The land-cover cells over the box (x0, y0)-(x1, y1) plus COVER_REACH: {i, j, w, c}."""
    i0 = max(0, math.floor((x0 - COVER_REACH - cv["x0"]) / cv["step"]))
    i1 = min(cv["cols"] - 1, math.floor((x1 + COVER_REACH - cv["x0"]) / cv["step"]))
    j0 = max(0, math.floor((y0 - COVER_REACH - cv["y0"]) / cv["step"]))
    j1 = min(cv["rows"] - 1, math.floor((y1 + COVER_REACH - cv["y0"]) / cv["step"]))
    return {"i": i0, "j": j0, "w": i1 - i0 + 1,
            "c": "".join(cv["c"][j * cv["cols"] + i0:j * cv["cols"] + i1 + 1] for j in range(j0, j1 + 1))}


def write_tiles(zone, folder, compact=False):
    """Moves the per-area data out of `zone` into `folder`/t<col>_<row>.json, one file per tile of TILE
    metres (col = floor(x / TILE), row = floor(y / TILE)). Each item belongs to the tile of its centre;
    worship keeps its building index, now counted within the tile. The index lists the tiles that exist.
    `compact` (Map C2b) writes each height patch as whole decimetres, each the step from the one before (`d`
    in place of `h`; src/world/zone.ts decodes it)."""
    def key(x, y):
        return (math.floor(x / TILE), math.floor(y / TILE))

    def centre(b):
        xs, ys = b[1::2], b[2::2]
        return sum(xs) / len(xs), sum(ys) / len(ys)

    tiles = {}

    def part(k, name):
        t = tiles.setdefault(k, {n: [] for n in TILE_PARTS})
        return t[name]

    worship, shops = dict(zone.get("worship", [])), dict(zone.pop("shops", []))
    models = dict(zone.pop("models", []))
    fronts = zone.get("fronts") or [0] * len(zone["buildings"])
    for bi, b in enumerate(zone["buildings"]):
        k = key(*centre(b))
        local = len(part(k, "buildings"))
        part(k, "buildings").append(b)
        part(k, "fronts").append(fronts[bi])
        if bi in worship:
            part(k, "worship").append([local, worship[bi]])
        if bi in shops:  # only in the tiles that have one, so the others' files stay as they are
            tiles[k].setdefault("shops", []).append([local, shops[bi]])
        if bi in models:
            tiles[k].setdefault("models", []).append([local, models[bi]])
    for name in ("walls", "gates", "kerbs", "medians"):
        for w in zone.get(name, []):
            part(key((w[0] + w[2]) / 2, (w[1] + w[3]) / 2), name).append(w)
    for name in ("trees", "canopies", "stalls", "potholes"):
        for item in zone.get(name, []):
            part(key(item[0], item[1]), name).append(item)
    for j in zone.get("junctions", []):
        part(key(j["x"], j["y"]), "junctions").append(j)
    # Map C2a: the ground's heights and land cover, a patch per tile (every tile under the ground has one).
    ground = zone.get("terrain")
    if ground:
        for k, patch in terrain_patches(ground).items():
            part(k, "buildings")
            tiles[k]["heights"] = compact_heights(patch) if compact else patch
            cv = zone.get("cover")
            if cv:
                x0 = ground["x0"] + patch["i"] * ground["step"]
                y0 = ground["y0"] + patch["j"] * ground["step"]
                x1 = ground["x0"] + (patch["i"] + patch["w"] - 1) * ground["step"]
                y1 = ground["y0"] + (patch["j"] + len(patch["h"]) // patch["w"] - 1) * ground["step"]
                tiles[k]["landCover"] = cover_patch(cv, x0, y0, x1, y1)

    os.makedirs(folder, exist_ok=True)
    for old in os.listdir(folder):
        if old.startswith("t") and old.endswith(".json"):
            os.remove(os.path.join(folder, old))
    version = hashlib.sha256()
    for (c, r), t in sorted(tiles.items()):
        text = json.dumps(t, separators=(",", ":")) + "\n"
        version.update(text.encode("utf-8"))
        with open(os.path.join(folder, f"t{c}_{r}.json"), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    for name in TILE_PARTS:
        zone[name] = []
    # The index keeps each grid's shape; the values are in the tiles.
    if ground:
        del ground["h"]
    if zone.get("cover"):
        del zone["cover"]["c"]
    # The version goes on each tile's URL, so a cached tile from an older build is never mixed with this index.
    zone["tiles"] = {"size": TILE, "v": version.hexdigest()[:12], "keys": [[c, r] for c, r in sorted(tiles)]}
    return len(tiles)


def compact_heights(patch):
    """A height patch {i, j, w, h} as {i, j, w, d}: whole decimetres, each the step from the one before."""
    d, prev = [], 0
    for v in patch["h"]:
        q = round(v * 10)
        d.append(q - prev)
        prev = q
    return {"i": patch["i"], "j": patch["j"], "w": patch["w"], "d": d}


def encode_index(zone):
    """Map C2b: the index's road points as whole decimetres, each the step from the one before, and each road's
    points as the step from its previous point index ("enc": "d1"; src/world/zone.ts decodes them). Positions
    are already rounded to 0.1 m, so nothing moves; the city's index halves gzipped. tools/junction_review.py
    decodes it too."""
    out = dict(zone)
    flat, px, py = [], 0, 0
    for x, y in zone["nodes"]:
        qx, qy = round(x * 10), round(y * 10)
        flat += [qx - px, qy - py]
        px, py = qx, qy
    out["enc"] = "d1"
    out["nodes"] = flat
    out["roads"] = [{**r, "p": [r["p"][0]] + [b - a for a, b in zip(r["p"], r["p"][1:])]} for r in zone["roads"]]
    return out


def main(src, dst, overrides_path=None):
    overrides = json.load(open(overrides_path, encoding="utf-8")) if overrides_path else {}
    name_fixes = overrides.get("roadNames", {})
    zone_id = os.path.basename(dst).split(".")[0]
    cfg = ZONES.get(zone_id, ZONES["zone1-post-office"])
    if zone_id not in ZONES:
        zone_id = "zone1-post-office"
    box, furnish = cfg["box"], cfg["furnish"]
    els = load_json(src)["elements"]
    story_els = els
    if cfg["also"]:
        seen = {(e["type"], e["id"]) for e in els}
        for extra in cfg["also"]:
            story_els = load_json(os.path.join(os.path.dirname(os.path.abspath(src)), extra))["elements"]
            for e in story_els:
                if (e["type"], e["id"]) not in seen:
                    seen.add((e["type"], e["id"]))
                    els.append(e)
    nodes = {e["id"]: e for e in els if e["type"] == "node"}
    ways = [e for e in els if e["type"] == "way"]

    lon0 = (BBOX[0] + BBOX[2]) / 2
    lat0 = (BBOX[1] + BBOX[3]) / 2
    kx = math.cos(math.radians(lat0)) * 111320.0 * SCALE
    ky = 110540.0 * SCALE

    def proj(n):
        return ((n["lon"] - lon0) * kx, (n["lat"] - lat0) * ky)

    def inside(n, m=0.0, b=box):
        return (b[0] - m <= n["lon"] <= b[2] + m) and (b[1] - m <= n["lat"] <= b[3] + m)

    def furnished(n):
        """Inside the box that gets buildings and the rest (the whole zone for zone 1)."""
        return inside(n, 0.0, furnish)

    # ---------------- Roads -----------------------------------------------
    node_index = {}
    out_nodes = []

    def idx(nid):
        if nid not in node_index:
            x, y = proj(nodes[nid])
            node_index[nid] = len(out_nodes)
            out_nodes.append([round(x, 1), round(y, 1)])
        return node_index[nid]

    def clean_name(name):
        if not name:
            return ""
        if "+" in name or "Mosque" in name:
            return ""
        name = name.split(",")[0].strip()
        fixes = {"Amadu Bello Way": "Ahmadu Bello Way", "Offa road": "Offa Road",
                 "Sulu Gambari road": "Sulu Gambari Road", "Sulu Gambari": "Sulu Gambari Road",
                 "Lajorin": "Lajorin Road", "Yoruba": "Yoruba Road"}
        name = fixes.get(name, name)
        return name_fixes.get(name, name)

    roads = []
    roundabouts = []
    big = set()  # R4: indices of the trunk and primary roads, which get kerbs
    paths = []  # R4: service roads and paths (not drawn), where the kerbs open
    for w in ways:
        t = w.get("tags", {})
        hw = t.get("highway")
        is_rb = t.get("junction") in ("roundabout", "circular")
        if hw in KERB_OPEN_WAYS and not is_rb:
            pts = [proj(nodes[n]) for n in w["nodes"] if n in nodes]
            if len(pts) > 1:
                paths.append(pts)
        if hw not in ROAD_TYPES and not (is_rb and hw):
            continue
        width = ROAD_TYPES.get(hw, 7.0)
        ids = [n for n in w["nodes"] if n in nodes]
        # split into pieces that stay inside the zone
        piece = []
        pieces = []
        for nid in ids:
            if inside(nodes[nid], 0.0005):
                piece.append(nid)
            else:
                if len(piece) > 1:
                    pieces.append(piece)
                piece = []
        if len(piece) > 1:
            pieces.append(piece)
        for p in pieces:
            if hw in ("trunk", "primary") and not is_rb:
                big.add(len(roads))
            roads.append({
                "n": clean_name(t.get("name")),
                "w": width,
                "p": [idx(n) for n in p],
                **({"rb": 1} if is_rb else {}),
                **({"ow": 1} if t.get("oneway") == "yes" else {}),
                **({"br": 1} if t.get("bridge", "no") != "no" and _layer(t) >= 1 else {}),
            })
        if is_rb and ids:
            pts = [proj(nodes[n]) for n in ids]
            cx = sum(p[0] for p in pts) / len(pts)
            cy = sum(p[1] for p in pts) / len(pts)
            r = sum(math.hypot(p[0] - cx, p[1] - cy) for p in pts) / len(pts)
            roundabouts.append({"x": round(cx, 1), "y": round(cy, 1), "r": round(r, 1), "ids": set(ids)})

    big.update(add_flyovers(roads, out_nodes, overrides.get("flyovers", []), proj))
    sunk = sink_roads(roads, out_nodes, roundabouts, big, overrides.get("underpasses", []), proj)
    flyover_count = raise_flyovers(roads, out_nodes, sunk)

    name_report = None
    if overrides_path:
        owner_names = set(name_fixes.values())
        name_report = check_names(roads, out_nodes, street_clues(els, proj, nodes), owner_names)

    # name roundabouts from the roads that touch them
    for rb in roundabouts:
        names = []
        for w in ways:
            t = w.get("tags", {})
            if t.get("highway") in ROAD_TYPES and t.get("junction") is None:
                if rb["ids"].intersection(w["nodes"]):
                    nm = clean_name(t.get("name"))
                    if nm and nm not in names:
                        names.append(nm)
        rb["roads"] = names[:3]
        del rb["ids"]
    # The roundabout next to the Post Office terminus is the Post Office Roundabout.
    term = None
    for e in els:
        if e["type"] == "node" and "Post office terminal car park" in e.get("tags", {}).get("name", ""):
            term = proj(e)
    if term:
        best = min(roundabouts, key=lambda r: math.hypot(r["x"] - term[0], r["y"] - term[1]))
        best["name"] = "Post Office Roundabout"
    # The places people know by name (GERI-1): the roundabout nearest to each takes its name.
    hubs = []
    for h in overrides.get("hubs", []):
        x, y = proj({"lat": h["at"][0], "lon": h["at"][1]})
        rb = min(roundabouts, key=lambda q: math.hypot(q["x"] - x, q["y"] - y))
        if math.hypot(rb["x"] - x, rb["y"] - y) > rb["r"]:
            raise SystemExit(f"hubs: no roundabout at {h['name']}")
        rb["name"] = h["name"] + " Roundabout"
        at = lambda p: [round(v, 1) for v in proj({"lat": p[0], "lon": p[1]})]
        hubs.append({"name": h["name"], "x": rb["x"], "y": rb["y"], "r": h["r"],
                     "stops": [[q["name"], *at(q["at"])] for q in h["stops"]],
                     "roadStops": [[q["name"], *at(q["at"])] for q in h["roadStops"]],
                     "workshop": at(h["workshop"])})
    for k, rb in enumerate(roundabouts):
        if str(k) in overrides.get("roundaboutNames", {}):
            rb["name"] = overrides["roundaboutNames"][str(k)]
        if "name" not in rb:
            rb["name"] = (" / ".join(rb["roads"][:2]) + " Roundabout") if rb["roads"] else "Roundabout"

    # spatial grid of road segments for clearance tests
    CELL = 20.0
    grid = {}
    for r in roads:
        hw2 = r["w"] / 2
        pts = [out_nodes[i] for i in r["p"]]
        for a, b in zip(pts, pts[1:]):
            x0, x1 = sorted((a[0], b[0]))
            y0, y1 = sorted((a[1], b[1]))
            for gx in range(int(math.floor((x0 - hw2) / CELL)), int(math.floor((x1 + hw2) / CELL)) + 1):
                for gy in range(int(math.floor((y0 - hw2) / CELL)), int(math.floor((y1 + hw2) / CELL)) + 1):
                    grid.setdefault((gx, gy), []).append((a, b, hw2))

    def road_dist(x, y):
        best = 1e9
        for a, b, hw2 in grid.get((int(math.floor(x / CELL)), int(math.floor(y / CELL))), []):
            dx, dy = b[0] - a[0], b[1] - a[1]
            L = dx * dx + dy * dy
            t = 0 if L == 0 else max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L))
            d = math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)) - hw2
            best = min(best, d)
        return best

    # ---------------- Buildings -------------------------------------------
    rnd = random.Random(7)
    buildings = []
    dropped = trimmed = 0
    enrich = load_enrich(cfg["enrich"]) if overrides_path else None
    cover_src = load_enrich(cfg["cover"]) if overrides_path else None

    def push_out(x, y):
        """Moves a corner that sits on a road back to TRIM_GAP from the road's edge."""
        best = None
        for a, b, hw2 in grid.get((int(math.floor(x / CELL)), int(math.floor(y / CELL))), []):
            dx, dy = b[0] - a[0], b[1] - a[1]
            L = dx * dx + dy * dy
            t = 0 if L == 0 else max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L))
            qx, qy = a[0] + t * dx, a[1] + t * dy
            d = math.hypot(x - qx, y - qy)
            if d - hw2 < TRIM_GAP and (best is None or d - hw2 < best[0]):
                best = (d - hw2, qx, qy, d, hw2)
        if best is None:
            return (x, y), False
        _, qx, qy, d, hw2 = best
        if d < 0.05:
            return (x, y), True
        k = (hw2 + TRIM_GAP) / d
        return (qx + (x - qx) * k, qy + (y - qy) * k), True

    def crosses_road(pts):
        """A wall can lie across a road with every corner off it (a long building, or a moved road): the road
        crosses the wall, or one of its points comes within half its width of it."""
        x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
        y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
        for gx in range(int(x0 // CELL), int(x1 // CELL) + 1):
            for gy in range(int(y0 // CELL), int(y1 // CELL) + 1):
                for a, b, hw2 in grid.get((gx, gy), ()):
                    if (max(a[0], b[0]) < x0 - hw2 or min(a[0], b[0]) > x1 + hw2
                            or max(a[1], b[1]) < y0 - hw2 or min(a[1], b[1]) > y1 + hw2):
                        continue
                    for i in range(len(pts)):
                        c, d = pts[i - 1], pts[i]
                        if (_cross_t(a, b, c, d) is not None or seg_dist(a[0], a[1], c, d) < hw2
                                or seg_dist(b[0], b[1], c, d) < hw2):
                            return True
        return False

    def add_building(pts, levels):
        nonlocal dropped
        area = 0.5 * sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                         for i in range(len(pts)))
        if abs(area) < 6:
            return
        if area < 0:
            pts.reverse()  # store counter-clockwise
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        if road_dist(cx, cy) < 1.0 or any(road_dist(p[0], p[1]) < 0.3 for p in pts) or crosses_road(pts):
            dropped += 1
            return
        flat = []
        for p in pts:
            flat += [round(p[0], 1), round(p[1], 1)]
        buildings.append([levels] + flat)

    def guess_levels():
        roll = rnd.random()
        return 1 if roll < 0.62 else 2 if roll < 0.9 else 3 if roll < 0.97 else 4

    # Real footprints and heights (OSM, Google, Microsoft) when the zone has them: corners on a road are
    # pulled back to its edge instead of the whole building being dropped.
    for b in (enrich or {}).get("buildings", []):
        ring = [{"lon": b[i], "lat": b[i + 1]} for i in range(2, len(b), 2)]
        if len(ring) < 4 or not all(furnished(n) for n in ring):
            continue
        pts = [proj(n) for n in ring[:-1]]
        moved = False
        for _ in range(2):
            res = [push_out(*q) for q in pts]
            moved = moved or any(m for _, m in res)
            pts = [q for q, _ in res]
        trimmed += moved
        levels = max(1, min(8, round(b[1] / FLOOR_H))) if b[1] is not None else guess_levels()
        add_building(pts, levels)

    for w in ways if enrich is None else []:
        t = w.get("tags", {})
        if "building" not in t:
            continue
        ids = [n for n in w["nodes"] if n in nodes]
        if len(ids) < 4 or ids[0] != ids[-1]:
            continue
        if not all(furnished(nodes[n]) for n in ids):
            continue
        pts = [proj(nodes[n]) for n in ids[:-1]]
        try:
            levels = max(1, min(8, int(float(t.get("building:levels")))))
        except (TypeError, ValueError):
            levels = guess_levels()
        add_building(pts, levels)

    dropped += clear_yards(overrides.get("places", []), proj, buildings)

    # Landmarks from OSM points (ways by their middle).
    landmark_points = []
    for e in els:
        t = e.get("tags", {})
        name = t.get("name", "").lower()
        if t.get("amenity") == "fuel":
            kind = "fuel"
        elif t.get("amenity") == "marketplace":
            kind = "market"
        elif t.get("religion") == "muslim" or "mosque" in name or "masjid" in name:
            kind = "mosque"
        elif t.get("amenity") == "place_of_worship" and (t.get("religion") == "christian" or any(
                k in name for k in ("church", "chapel", "cathedral"))):
            kind = "church"
        elif cfg["places"] and t.get("amenity") == "bank":
            kind = "bank"
        elif cfg["places"] and t.get("amenity") in ("restaurant", "fast_food", "cafe"):
            kind = "eatery"
        else:
            continue
        if e["type"] == "node":
            if not furnished(e):
                continue
            x, y = proj(e)
        elif e["type"] == "way":
            ns = [nodes[n] for n in e["nodes"] if n in nodes]
            if not ns or not all(furnished(n) for n in ns):
                continue
            ps = [proj(n) for n in ns]
            x, y = sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps)
        else:
            continue
        landmark_points.append((kind, x, y))
    areas = []
    if cfg["places"]:
        extra, areas = extra_places(cfg["places"], proj, landmark_points)
        landmark_points += extra
    canopies, cleared = place_canopies(landmark_points, buildings, grid, CELL)

    # ---------------- Trees and rivers ---------------------------------------
    # Trees where the canopy data sees them, off the roads and out of buildings.
    bcell = {}
    for bi, b in enumerate(buildings):
        xs, ys = b[1::2], b[2::2]
        for gx in range(int(min(xs) // CELL), int(max(xs) // CELL) + 1):
            for gy in range(int(min(ys) // CELL), int(max(ys) // CELL) + 1):
                bcell.setdefault((gx, gy), []).append(bi)

    # Map C3a: each building's box, so most of the cell's buildings are ruled out before the polygon test
    # (a point outside the box is outside the polygon; same answers, the city's walls ask millions of times).
    bbox = [(min(b[1::2]), min(b[2::2]), max(b[1::2]), max(b[2::2])) for b in buildings]

    def in_building(x, y):
        for bi in bcell.get((int(x // CELL), int(y // CELL)), []):
            x0, y0, x1, y1 = bbox[bi]
            if x < x0 or x > x1 or y < y0 or y > y1:
                continue
            b = buildings[bi]
            xs, ys = b[1::2], b[2::2]
            hit = False
            for i in range(len(xs)):
                j = i - 1
                if (ys[i] > y) != (ys[j] > y) and x < (xs[j] - xs[i]) * (y - ys[i]) / (ys[j] - ys[i]) + xs[i]:
                    hit = not hit
            if hit:
                return True
        return False

    trees = []
    for lon, lat, hgt in (enrich or {}).get("trees", []):
        if not furnished({"lon": lon, "lat": lat}):
            continue
        x, y = proj({"lon": lon, "lat": lat})
        if road_dist(x, y) > 1.0 and not in_building(x, y) and not any(
                _in_rect(x, y, c[0], c[1], c[2], c[3], c[4] + 1, c[5] + 1) for c in canopies):
            trees.append([round(x, 1), round(y, 1), hgt])
    rivers = []
    for w in ways:
        kind = w.get("tags", {}).get("waterway")
        line = [proj(nodes[n]) for n in w["nodes"] if n in nodes]
        if kind in RIVER_W and len(line) > 1:
            rivers.append({"w": RIVER_W[kind], "p": [[round(x, 1), round(y, 1)] for x, y in line]})

    fronts, walls, gates = shop_fronts_and_walls(buildings, roads, out_nodes, grid, CELL, in_building)

    worship, stalls = place_landmarks(
        landmark_points, buildings, fronts, walls, gates, trees, canopies, grid, CELL, in_building)
    models = place_models(overrides.get("places", []), proj, buildings, fronts, worship)
    shops = place_shops(landmark_points, buildings, fronts, worship + models) if cfg["places"] else []

    # ---------------- Spots & notebook ------------------------------------
    named = []
    for e in story_els:
        nm = e.get("tags", {}).get("name")
        if not nm:
            continue
        if e["type"] == "node":
            named.append((nm, proj(e)))
        elif e["type"] == "way":
            ns = [nodes[n] for n in e["nodes"] if n in nodes]
            if ns:
                ps = [proj(n) for n in ns]
                named.append((nm, (sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps))))

    # Places OSM has on the wrong building, by game label (the overrides' `places`).
    moved_places = {p["name"]: proj(p) for p in overrides.get("places", [])}

    def find(label, sub):
        if label in moved_places:
            return moved_places[label]
        for nm, p in named:
            if sub.lower() in nm.lower():
                return p
        return None

    spots = []
    for label, sub in SPOTS:
        p = find(label, sub)
        # Within the zone's box, with a little margin.
        if p and abs(p[0]) < (BBOX[2] - BBOX[0]) / 2 * kx * 1.15 and abs(p[1]) < (BBOX[3] - BBOX[1]) / 2 * ky * 1.15:
            spots.append({"name": label, "x": round(p[0], 1), "y": round(p[1], 1)})
        else:
            print("spot not found:", label, file=sys.stderr)
    notebook = []
    for label, sub, note in NOTEBOOK:
        p = find(label, sub)
        if p:
            notebook.append({"name": label, "x": round(p[0], 1), "y": round(p[1], 1), "note": note})
        else:
            print("notebook place not found:", label, file=sys.stderr)

    junctions = None
    if overrides_path:
        targets = [{"name": s["name"], "x": s["x"], "y": s["y"], "r": NEAR_PLACE} for s in spots]
        targets += [{"name": n["name"], "x": n["x"], "y": n["y"], "r": NEAR_PLACE}
                    for n in notebook if n["name"] not in {s["name"] for s in spots}]
        for a in overrides.get("areas", []):
            ax, ay = proj({"lon": a["lon"], "lat": a["lat"]})
            targets.append({"name": a["name"], "x": round(ax, 1), "y": round(ay, 1), "r": NEAR_AREA})
        hub_rbs = {k for k, rb in enumerate(roundabouts) if any((rb["x"], rb["y"]) == (h["x"], h["y"]) for h in hubs)}
        junctions = build_junctions(out_nodes, roads, roundabouts, targets, hub_rbs)

    xs = [n[0] for n in out_nodes]
    ys = [n[1] for n in out_nodes]
    zone = {
        "id": zone_id,
        "title": cfg["title"],
        "scale": SCALE,
        "floorH": FLOOR_H,
        "bounds": [round(min(xs)), round(min(ys)), round(max(xs)), round(max(ys))],
        "attribution": "Map data © OpenStreetMap contributors (ODbL)",
        "nodes": out_nodes,
        "roads": roads,
        "roundabouts": roundabouts,
        "buildings": buildings,
        "spots": spots,
        "notebook": notebook,
    }
    if junctions is not None:
        zone["junctions"] = junctions
        zone["potholes"] = place_potholes(out_nodes, roads, roundabouts, junctions)
        for r in roads:
            r.pop("was", None)
            r.pop("part", None)
        zone["trees"] = trees
        zone["rivers"] = rivers
        zone["fronts"] = fronts
        zone["walls"] = walls
        zone["gates"] = gates
        zone["worship"] = worship
        if cfg["places"]:
            zone["shops"] = shops
            zone["areas"] = areas + [[h["name"], round(h["x"]), round(h["y"])] for h in hubs]
        zone["models"] = models
        if hubs:
            zone["hubs"] = hubs
        zone["canopies"] = canopies
        zone["stalls"] = stalls
        kerbs, medians = place_kerbs(roads, out_nodes, big, paths, canopies, grid, CELL)
        zone["kerbs"] = kerbs
        zone["medians"] = medians
        zone["terrain"] = build_terrain(
            zone["bounds"], lambda x, y: (lon0 + x / kx, lat0 + y / ky), SCALE)
        if (cover_src or {}).get("cover"):
            zone["cover"] = build_cover(
                zone["bounds"], lambda x, y: (lon0 + x / kx, lat0 + y / ky), cover_src["cover"])
    if name_report is not None:
        # How sure each street name is; read by the junction review page, not by the game.
        zone["nameCheck"] = name_report
    # .json output is the rebuild's format: an index plus one file per tile (Map C1). .js keeps the
    # prototype's window.ZONE file, whole.
    relief = max(zone["terrain"]["h"]) if "terrain" in zone else 0
    pothole_count = len(zone.get("potholes", []))
    tile_count = 0
    if dst.endswith(".json"):
        tile_count = write_tiles(zone, dst[:-len(".json")], cfg["compact"])
    with open(dst, "w", encoding="utf-8", newline="\n") as f:
        if dst.endswith(".json"):
            json.dump(encode_index(zone) if cfg["compact"] else zone, f, separators=(",", ":"))
            f.write("\n")
        else:
            f.write("// Generated by tools/build_zone.py. Map data (c) OpenStreetMap contributors, ODbL 1.0.\n")
            f.write("window.ZONE = ")
            json.dump(zone, f, separators=(",", ":"))
            f.write(";\n")
    print(f"nodes={len(out_nodes)} roads={len(roads)} roundabouts={len(roundabouts)} "
          f"buildings={len(buildings)} (dropped {dropped} on roads, trimmed {trimmed}) trees={len(trees)} rivers={len(rivers)} spots={len(spots)} notebook={len(notebook)}"
          f" shops={sum(1 for f in fronts if f)} walls={len(walls)} gates={len(gates)} ({round(sum(math.hypot(w[2] - w[0], w[3] - w[1]) for w in walls))} m)"
          f" mosques={sum(1 for _, k in worship if k == 0)} churches={sum(1 for _, k in worship if k == 1)}"
          f" banks={sum(1 for _, k in shops if k == 0)} eateries={sum(1 for _, k in shops if k == 1)} areas={len(areas)}"
          f" canopies={len(canopies)} (cleared {cleared}) stalls={len(stalls)}"
          + (f" junctions={len(junctions)} potholes={pothole_count}"
             f" terrain={zone['terrain']['cols']}x{zone['terrain']['rows']}"
             f" relief={relief} m flyovers={flyover_count} sunk={len(sunk)}"
             f" kerbs={round(sum(math.hypot(k[2] - k[0], k[3] - k[1]) for k in kerbs))} m"
             f" medians={round(sum(math.hypot(k[2] - k[0], k[3] - k[1]) for k in medians))} m"
             + (f" cover={zone['cover']['cols']}x{zone['cover']['rows']}" if "cover" in zone else "")
             if junctions is not None else ""))
    if tile_count:
        print(f"tiles={tile_count} of {TILE} m")
    for rb in roundabouts:
        print("  roundabout:", rb["name"], rb["x"], rb["y"], "r=", rb["r"])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
