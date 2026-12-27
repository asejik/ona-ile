# Places OpenStreetMap lacks

`ilorin.json` holds places in the city box (4.45-4.64 E, 8.40-8.56 N) that `tools/build_zone.py` adds to
OpenStreetMap's: mosques, churches, filling stations, markets, banks and eateries, and neighbourhood names. It is
written by `tools/fetch_places.py` (fetched 2026-12-27) and kept apart from the OpenStreetMap extracts, so either can
be used or removed without the other.

Each place is `[kind, longitude, latitude, source]`; a neighbourhood (`area`) also has its name. The names of
businesses and places of worship are left out: the game shows none of them.

| Source | What | Licence | Credit |
|---|---|---|---|
| `grid3` | Mosques, churches, filling stations and markets, surveyed on the ground | Free to use, change and share, commercially too, with clear attribution | eHealth Africa and Proxy Logics. 2020. Mosques / Churches / Filling Stations / Markets in Nigeria. Geo-Referenced Infrastructure and Demographic Data for Development (GRID3). https://grid3.gov.ng/ |
| `grid3` | Neighbourhood names | CC BY 4.0 | eHealth Africa, Proxy Logics, and Oak Ridge National Laboratory (ORNL). 2020. Settlement Points in Nigeria. GRID3. https://grid3.gov.ng/ |
| `overture` | Other churches, mosques, filling stations, banks and eateries | Overture Maps Foundation places, release 2026-11-18.0: CDLA-Permissive-2.0 (Meta, Microsoft, Uberall), Apache-2.0 (Foursquare), CC0 1.0 (AllThePlaces) | Overture Maps Foundation, https://overturemaps.org |

CDLA-Permissive-2.0: https://cdla.dev/permissive-2-0/. Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0

Changes from the sources: only the kinds above; places without strong support, permanently closed, or sharing one
spot with others (an address looked up, not a location) are left out, as are offices, schools and groups listed as
churches; two of a kind within 40 m count once; electoral wards and numbered parts of them are not neighbourhoods.

The build then skips a place within 60 m of one of its kind in OpenStreetMap, marks the nearest building as the
mosque, church, bank or eatery, and sets canopies and stalls on open ground, so positions are approximate.

## Regenerate
Needs `pip install pyarrow shapely` on the developer's machine (not in CI):
`python tools/fetch_places.py data/places/ilorin.json`, then `npm run zone:ilorin`. Takes about a minute and a half.
`--report names.csv` also writes the names, for a person to check.
