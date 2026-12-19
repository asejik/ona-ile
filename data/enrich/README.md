# Buildings, heights and trees for each zone

`zone1-post-office.json` is written by `tools/fetch_zone_data.py` and read by `tools/build_zone.py`
(standard library only, so CI can rebuild the zone without extra packages).

`ilorin.json.gz` (Map C2b) holds land cover alone (`cover`, as below) for the city box 4.45-4.64 E, 8.40-8.56 N plus
about 440 m, gzipped. It is cut from the same ESA WorldCover tile (N06E003) on the same 10 m grid; over zone 1's
box it matches `zone1-post-office.json`'s cover cell for cell. The city zone takes its buildings and trees from
`zone1-post-office.json` until C3.

- `buildings`: `[source, height, lon, lat, lon, lat, ...]`, one closed ring each. Source is `o` (OpenStreetMap),
  `g` (Google Open Buildings) or `m` (Microsoft ML Buildings), as conflated by Overture Maps. Height is in
  metres from Google Open Buildings 2.5D, or `null` where it has none (the build then guesses storeys).
- `trees`: `[lon, lat, height]`, one per 6 m cell where the canopy is at least 3 m tall.
- `cover`: the ESA WorldCover classes over the box plus about 440 m, one letter per source cell, rows from the
  north: `t` trees, `s` shrubs, `g` grass, `c` crops, `b` built-up, `e` bare, `w` water, `m` wetland or mangrove.

## Sources and licences
| Data | Source | Licence | Credit |
|---|---|---|---|
| Footprints | Overture Maps Foundation, release 2026-11-18.0 (buildings theme) | ODbL 1.0 | © OpenStreetMap contributors, Overture Maps Foundation |
| Footprints where OSM has none | Google Open Buildings V3, via Overture | CC BY 4.0 (or ODbL 1.0) | Google Open Buildings |
| Footprints where OSM has none | Microsoft Global ML Building Footprints, via Overture | ODbL 1.0 | Microsoft |
| Building heights | Google Open Buildings 2.5D Temporal, 2023 | CC BY 4.0 (or ODbL 1.0) | Google Open Buildings; contains modified Copernicus Sentinel data |
| Trees | Meta and World Resources Institute, High Resolution Canopy Height Maps v1 | CC BY 4.0 | Meta and WRI; source imagery for the canopy height map © 2016 Maxar |
| Land cover | ESA WorldCover 10 m 2021 v200 | CC BY 4.0 | © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium |

Share-alike: the zone files built from this data are offered under the ODbL 1.0, as NOTICE.md says.

## Regenerate
Needs `pip install overturemaps==2.1.2 rasterio==1.5.2` on the developer's machine (not in CI):
`python -I tools/fetch_zone_data.py data/enrich/zone1-post-office.json`, then `npm run zone`. Add `--cover-only`
to refresh just the land cover (reads a few MB of one ESA WorldCover tile).
