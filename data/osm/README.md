# OpenStreetMap extracts

Pinned copies of OpenStreetMap data that `tools/build_zone.py` builds the zones from (`npm run zone`). They are
kept as downloaded, so the build gives the same zone files every time; CI checks that it does.

| File | Zone | What | Fetched |
|---|---|---|---|
| `zone1-post-office_2026-11-07.json` | `zone1-post-office`, and zone 1's buildings, named points and street-address clues in `ilorin` | Everything in zone 1's box (4.550-4.572 E, 8.476-8.494 N), from the OSM API's map call | 2026-11-07 |
| `ilorin_2026-12-16.json.gz` | `ilorin` (Map C2b) | Roads, rivers, place points and named amenity and shop points in the city box (4.45-4.64 E, 8.40-8.56 N), gzipped | 2026-12-16 (OSM base 2026-12-16T22:50:34Z) |

The city extract came from an Overpass API mirror (the file names its generator) with this query:

```
[out:json][timeout:280][bbox:8.40,4.45,8.56,4.64];
(way["highway"~"^(trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street)$"];
 way["waterway"~"^(river|stream)$"];
 node["place"]; node["name"]["amenity"]; node["name"]["shop"];);
out body; >; out skel qt;
```

It has no service roads or paths, so outside zone 1 the main roads' side kerbs open only at the roads above.

Map data © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0:
https://www.openstreetmap.org/copyright. See NOTICE.md.
