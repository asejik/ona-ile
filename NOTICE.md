# Notices

## Map data: OpenStreetMap

Road, building and place data in `data/osm/` and the generated zone files
(`baba-keke/zone1.js`, `public/zones/` and the tests' copy of zone 1 in
`tests/fixtures/zones/`) are derived from OpenStreetMap.

Map data © OpenStreetMap contributors, available under the Open Database
License (ODbL) 1.0: https://www.openstreetmap.org/copyright

The game shows this credit on its title and credits screens.

The city zone the game loads (`public/zones/ilorin.json`, Map C2b) is built from an extract of the whole city's roads, rivers
and named places (`data/osm/ilorin_2026-12-16.json.gz`, fetched through the Overpass API; see
`data/osm/README.md`), an extract of its mosques, churches, filling stations and markets
(`data/osm/ilorin-landmarks_2026-12-20.json.gz`, Map C3a) and zone 1's extract.

The build changes some geometry for the game: at the Post Office flyover it
raises the flyover's deck on ramps, and moves the ground roads that run
alongside it a few metres out from under the ramps. Where OpenStreetMap marks
only a bridge's span, the ramps run on along the road beyond it; a bridge with
no room for ramps (a road joining close to its ends) is kept on the ground.
Two flyovers are our own additions, not OpenStreetMap's, because they are
missing from the extract: the one at the Unity Roundabout between Challenge and
Offa Garage (opened January 2025), and the Tunde Idiagbon flyover along
University Road at Tipper Garage, Tanke. Their points are in
`content/zones/*.overrides.json`: the middle of the OpenStreetMap roads below
them, from local knowledge and public news reports, not traced from any other
map.
At the Airport Road / Asa Dam Road roundabout, OpenStreetMap marks the two
bridges the roundabout crosses on; the build lowers the main road under them
into a cutting (its depth and ramps are ours), joins the roundabout's pieces
into one ring, and moves the slip roads beside it a few metres out.
That roundabout is named Geri-Alimi, as in public news reports, which also say it
has solar street lights, a railed lawn and a security post. Those, the shops and
the traders there are drawn by us with invented looks; no picture was copied.
The General Post Office is moved from the building OpenStreetMap names to the one
beside the Post Office Roundabout, from local knowledge (`places` in the same files).
It also adds kerbs that
OpenStreetMap does not map: a median between the two halves of each dual
carriageway, and a low kerb along the main roads' edges, open where roads,
service roads and paths join.

Share-alike: the derived zone data in `public/zones/` and
`tests/fixtures/zones/`, and the tool that makes
it (`tools/build_zone.py`, with `content/zones/`), are offered under the ODbL
1.0.

## Buildings, building heights and trees

`data/enrich/` and the zone files carry building footprints from Overture Maps (OpenStreetMap, with
Google Open Buildings and Microsoft ML Building footprints where OpenStreetMap has none), building heights
from Google Open Buildings 2.5D Temporal, and tree positions and heights from the Meta and World Resources
Institute canopy height maps. In the city zone (Map C3a) real heights cover the built-up town, about a third of all buildings;
elsewhere the build guesses the number of storeys, and outside town trees are thinned. Credits: © OpenStreetMap contributors, Overture Maps Foundation; Google Open
Buildings (CC BY 4.0), containing modified Copernicus Sentinel data; Microsoft (ODbL 1.0); Meta and WRI
(CC BY 4.0), source imagery © 2016 Maxar. See `data/enrich/README.md`.

## Ground cover: ESA WorldCover

`data/enrich/` and the zone files carry land-cover classes (trees, grass, built-up, bare earth...) from ESA
WorldCover 10 m 2021 v200, used to tint the ground. © ESA WorldCover project 2021 / Contains modified
Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Licence: CC BY 4.0.

## Places: GRID3 and Overture Maps

`data/places/` and the city's zone files carry places OpenStreetMap lacks, kept in a file of their own: mosques,
churches, filling stations and markets from GRID3 (eHealth Africa and Proxy Logics, 2020, https://grid3.gov.ng/, free
to use with attribution); neighbourhood names from GRID3 (eHealth Africa, Proxy Logics and Oak Ridge National
Laboratory, 2020, CC BY 4.0); and more places from the Overture Maps Foundation (CDLA-Permissive-2.0, Apache-2.0 and
CC0 1.0 sources). They were filtered and matched to buildings, and carry no business names. See
`data/places/README.md`.

The game shows this credit on its credits screen.

## The General Post Office model

`src/world/postoffice.ts` is our own work, modelled by hand with one photograph as a visual reference: "General Post
office, Ilorin, Kwara State" by Onyeike Izuchi, 2022, Wikimedia Commons, CC BY-SA 4.0
(https://commons.wikimedia.org/wiki/File:General_Post_office,_Ilorin,_Kwara_State.jpg). No part of the photograph is in
the game or this repository. The model carries the building's name, and no logo or emblem of the postal service.

## Baba and Mama in 3D

`src/render/baba.bin` and `src/render/mama.bin` are our own work, sculpted in code (`tools/sculpt/`) after the
game's own drawn portraits. No model, scan, photograph or generated picture was used.

## Heights: Copernicus DEM GLO-30

`data/dem/` holds a crop of the Copernicus DEM GLO-30 for Ilorin, and the zone
files carry heights derived from it (smoothed and drawn twice as tall; the game also
cuts channels for the rivers). Copernicus DEM GLO-30 © DLR e.V.
2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under
COPERNICUS by the European Union and ESA; all rights reserved. See
`data/dem/README.md`.

The game shows this credit on its credits screen.
