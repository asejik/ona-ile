/**
 * Zone data produced by tools/build_zone.py from a pinned OpenStreetMap extract.
 * Map data © OpenStreetMap contributors, ODbL 1.0.
 *
 * World coordinates: x is east, y is north, in game metres (real distance × zone.scale).
 */

import type { ZonePlaces } from './places';

export type Vec2 = readonly [number, number];

export interface ZoneRoad {
  /** Cleaned road name, or "" when OSM has none. */
  n: string;
  /** Road width in game metres. */
  w: number;
  /** Indices into Zone.nodes, in drawing order. */
  p: number[];
  /** 1 when the road is part of a roundabout. */
  rb?: 1;
  /** 1 when the road is one-way in drawing order. */
  ow?: 1;
  /** 'a' when OSM left the street unnamed and the name comes from nearby addresses (build_zone.py). */
  ns?: 'a';
  /** 1 when the road is on a bridge (OSM bridge with layer 1 or more). */
  br?: 1;
  /** R3b: a flyover's deck, metres above the ground at each of its points; below 0 in an underpass (build_zone.py). */
  rise?: number[];
}

export interface ZoneRoundabout {
  x: number;
  y: number;
  r: number;
  name: string;
  roads: string[];
}

export interface ZoneSpot {
  name: string;
  x: number;
  y: number;
}

export interface ZoneNotebookPlace extends ZoneSpot {
  note: string;
}

/** One way out of a junction (NAV-3). */
export interface ZoneExit {
  /** Direction out of the junction in whole degrees: 0 is east, 90 is north. */
  h: number;
  /** The road's name, or '' for an unnamed road. */
  road: string;
  /** The first named place, area or roundabout this road leads to, if one is within reach. */
  to?: string;
  /** Distance to it along the road, in game metres. */
  d?: number;
}

/**
 * A junction with street name plates (NAV-2) and signpost data (NAV-3), computed by tools/build_zone.py.
 * Divided roads are merged, so one real crossing is one junction.
 */
export interface ZoneJunction {
  x: number;
  y: number;
  /** Index into zone.roundabouts when the junction is a roundabout. */
  rb?: number;
  /** The named roads that meet here, sorted. */
  plates: string[];
  exits: ZoneExit[];
}

/** Ground heights (M4c) on a regular grid, row by row from the south-west corner, in game metres. */
export interface ZoneGrid {
  x0: number;
  y0: number;
  step: number;
  cols: number;
  rows: number;
  /** Credit line the data's licence asks for. */
  attribution: string;
}

export interface ZoneTerrain extends ZoneGrid {
  h: number[];
}

/**
 * Map C2a: a tile's part of the height grid: the corners of the cells it owns (those whose south-west corner
 * lies in it) plus one ring more, `w` columns wide, starting at column `i`, row `j` of the whole grid.
 */
export interface TerrainPatch {
  i: number;
  j: number;
  w: number;
  h: number[];
}

/** Map C2a: a tile's part of the land-cover grid, reaching 30 m past its ground. */
export interface CoverPatch {
  i: number;
  j: number;
  w: number;
  c: string;
}

/**
 * Land cover (B2c) on a regular grid, row by row from the south-west corner: one ESA WorldCover class letter
 * per cell. t trees, s shrubs, g grass, c crops, b built-up, e bare, w water, m wetland.
 */
export interface ZoneCover extends ZoneGrid {
  c: string;
}

/** A pothole (REAL-5): [x, y, radius in metres, deep (1) or shallow (0)]. */
export type ZonePothole = [number, number, number, 0 | 1];

/** Map C1: the zone's per-area data is split into square tiles the game loads around the keke. */
export interface ZoneTiles {
  /** Tile side in game metres. Tile (col, row) covers x from col × size, y from row × size. */
  size: number;
  /** Changes whenever any tile does; on each tile's URL so caches never mix builds. */
  v?: string;
  /** The tiles that have a file: [col, row]. */
  keys: [number, number][];
}

/** The data that lives in tiles: everything here belongs to the tile its centre is in. */
export interface ZoneArea {
  /** Each building is [levels, x0, y0, x1, y1, ...], counter-clockwise. */
  buildings: number[][];
  /** One bit mask per building: bit i set when the wall from corner i to i + 1 is a shop front. */
  fronts: number[];
  /** Places of worship from OpenStreetMap: [building index, 0 mosque or 1 church]. */
  worship: [number, 0 | 1][];
  /** Banks and eateries: [building index, 0 bank or 1 eatery]. Generic boards, never a real name. */
  shops: [number, 0 | 1][];
  /**
   * Hand-made models (REAL-1): [building index, [0 the General Post Office / 1 the Geri-Alimi security post, its
   * front wall as in `fronts`]].
   */
  models: [number, [0 | 1, number]][];
  /** Compound walls along the streets: [x0, y0, x1, y1]. */
  walls: [number, number, number, number][];
  /** Metal gates in the compound walls: [x0, y0, x1, y1], along the wall they stand in. */
  gates: [number, number, number, number][];
  /** Real trees from canopy data: [x, y, height in metres]. */
  trees: [number, number, number][];
  /** Filling-station canopies beside the road: [cx, cy, ux, uy, half length, half depth]. */
  canopies: [number, number, number, number, number, number][];
  /** Market stalls, same form as canopies. */
  stalls: [number, number, number, number, number, number][];
  /** Junctions with plates and signpost data (Map C2a: in the tile of their centre). */
  junctions: ZoneJunction[];
  potholes: ZonePothole[];
  /** R4: side kerbs along the main roads' edges, by their middle line: [x0, y0, x1, y1]. */
  kerbs: [number, number, number, number][];
  /** R4: medians between the two halves of a dual carriageway, by their middle line: [x0, y0, x1, y1]. */
  medians: [number, number, number, number][];
  /** Map C2a: the tile's ground heights and land cover (tiles only). */
  heights?: TerrainPatch;
  landCover?: CoverPatch;
}

/** GERI-1: a place people know by name: more traders within `r` metres, and passenger stops near [name, x, y]. */
export interface ZoneHub {
  name: string;
  x: number;
  y: number;
  r: number;
  /** Pickup stops at the place itself, one on each side: [name, x, y]. */
  stops: [string, number, number][];
  /** A stop some way out on each main road, named after it. */
  roadStops: [string, number, number][];
  /** Oga Lati's workshop here is near this point. */
  workshop: [number, number];
}

export const AREA_PARTS = [
  'buildings',
  'fronts',
  'worship',
  'shops',
  'models',
  'walls',
  'gates',
  'trees',
  'canopies',
  'stalls',
  'junctions',
  'potholes',
  'kerbs',
  'medians',
] as const satisfies readonly (keyof ZoneArea)[];

/** Checks a tile file, so a bad one fails with a clear message. Missing parts are empty. */
export function parseArea(data: unknown): ZoneArea {
  const a = data as Partial<ZoneArea> | null;
  if (!a || typeof a !== 'object') throw new Error('Tile file is not an object');
  const out = {} as Record<keyof ZoneArea, unknown[]>;
  for (const k of AREA_PARTS) out[k] = Array.isArray(a[k]) ? a[k] : [];
  if (out.fronts.length !== out.buildings.length) throw new Error('Tile file: fronts and buildings differ');
  const area = out as unknown as ZoneArea;
  const h = decodeHeights(a.heights as (TerrainPatch & { d?: number[] }) | undefined);
  if (h && Array.isArray(h.h) && h.w > 0 && h.h.length % h.w === 0) area.heights = h;
  const c = a.landCover;
  if (c && typeof c.c === 'string' && c.w > 0 && c.c.length % c.w === 0) area.landCover = c;
  return area;
}

/**
 * Map C2b: the city's tiles write their heights compactly: `d` holds whole decimetres, each the step from the
 * height before. This gives back the plain patch.
 */
function decodeHeights(p: (TerrainPatch & { d?: number[] }) | undefined): TerrainPatch | undefined {
  if (!p || p.h || !Array.isArray(p.d)) return p;
  const h = new Array<number>(p.d.length);
  let at = 0;
  p.d.forEach((v, k) => (h[k] = (at += v) / 10));
  return { i: p.i, j: p.j, w: p.w, h };
}

/** One area from several tiles; worship indices are shifted to the merged building list. */
export function mergeAreas(areas: Iterable<ZoneArea>): ZoneArea {
  const out: ZoneArea = {
    buildings: [],
    fronts: [],
    worship: [],
    shops: [],
    models: [],
    walls: [],
    gates: [],
    trees: [],
    canopies: [],
    stalls: [],
    junctions: [],
    potholes: [],
    kerbs: [],
    medians: [],
  };
  for (const a of areas) {
    const base = out.buildings.length;
    out.buildings.push(...a.buildings);
    out.fronts.push(...a.fronts);
    out.worship.push(...a.worship.map(([bi, k]): [number, 0 | 1] => [bi + base, k]));
    out.shops.push(...a.shops.map(([bi, k]): [number, 0 | 1] => [bi + base, k]));
    out.models.push(...a.models.map(([bi, m]): [number, [0 | 1, number]] => [bi + base, m]));
    out.walls.push(...a.walls);
    out.gates.push(...a.gates);
    out.trees.push(...a.trees);
    out.canopies.push(...a.canopies);
    out.stalls.push(...a.stalls);
    out.junctions.push(...a.junctions);
    out.potholes.push(...a.potholes);
    out.kerbs.push(...a.kerbs);
    out.medians.push(...a.medians);
  }
  return out;
}

/** Map C2a: the whole height and land-cover grids again, from the tiles' patches (for tests and tools). */
export function wholeGrids(
  zone: Pick<Zone, 'terrainGrid' | 'coverGrid'>,
  areas: Iterable<ZoneArea>,
): { terrain: ZoneTerrain | null; cover: ZoneCover | null } {
  const tg = zone.terrainGrid;
  const cg = zone.coverGrid;
  const h = tg ? new Array<number>(tg.cols * tg.rows).fill(0) : null;
  const c = cg ? new Array<string>(cg.cols * cg.rows).fill('b') : null;
  for (const a of areas) {
    if (tg && h && a.heights) {
      const p = a.heights;
      p.h.forEach((v, k) => (h[(p.j + Math.floor(k / p.w)) * tg.cols + p.i + (k % p.w)] = v));
    }
    if (cg && c && a.landCover) {
      const p = a.landCover;
      for (let k = 0; k < p.c.length; k++)
        c[(p.j + Math.floor(k / p.w)) * cg.cols + p.i + (k % p.w)] = p.c[k]!;
    }
  }
  return {
    terrain: tg && h ? { ...tg, h } : null,
    cover: cg && c ? { ...cg, c: c.join('') } : null,
  };
}

/** A zone file holds the whole map's light data; with `tiles`, its per-area parts are empty and live in tiles. */
export interface Zone extends ZoneArea {
  id: string;
  title: string;
  scale: number;
  floorH: number;
  /** [minX, minY, maxX, maxY] */
  bounds: [number, number, number, number];
  attribution: string;
  nodes: Vec2[];
  roads: ZoneRoad[];
  roundabouts: ZoneRoundabout[];
  spots: ZoneSpot[];
  notebook: ZoneNotebookPlace[];
  /** The whole height grid, or null for flat zones (built without an overrides file) and tiled zones. */
  terrain: ZoneTerrain | null;
  cover: ZoneCover | null;
  /** Map C2a: the height and land-cover grids' shape; their values are in the tiles' patches. */
  terrainGrid: ZoneGrid | null;
  coverGrid: ZoneGrid | null;
  /** Rivers and streams from OpenStreetMap: width in metres and the centre line. */
  rivers: { w: number; p: [number, number][] }[];
  /** Map C1: where the per-area data lives. Null for a zone file that holds it all. */
  tiles: ZoneTiles | null;
  /** Neighbourhood names for the big map: [name, x, y]. */
  areas: [string, number, number][];
  /** GERI-1: places people know by name, at a roundabout. */
  hubs: ZoneHub[];
  /** C3b: the story's places on the kerbs, found at build time (tools/bake_places.mjs); null when the game must. */
  places: ZonePlaces | null;
}

/** Checks the fields the game relies on, so a bad file fails with a clear message. */
export function parseZone(data: unknown): Zone {
  const z = data as Partial<Zone> | null;
  if (!z || typeof z !== 'object') throw new Error('Zone file is not an object');
  const required: (keyof Zone)[] = ['id', 'nodes', 'roads', 'buildings', 'bounds', 'attribution', 'spots'];
  for (const key of required) {
    if (z[key] === undefined) throw new Error(`Zone file is missing "${key}"`);
  }
  if (!Array.isArray(z.nodes) || z.nodes.length === 0) throw new Error('Zone file has no road nodes');
  const roadData = decodeRoads(z as Partial<Zone> & { enc?: string });
  return {
    ...z,
    ...roadData,
    junctions: Array.isArray(z.junctions) ? z.junctions : [],
    potholes: Array.isArray(z.potholes) ? z.potholes : [],
    terrain: z.terrain && Array.isArray(z.terrain.h) ? z.terrain : null,
    cover:
      z.cover && typeof z.cover.c === 'string' && z.cover.c.length === z.cover.cols * z.cover.rows
        ? z.cover
        : null,
    terrainGrid: z.terrain && typeof z.terrain.step === 'number' ? gridOf(z.terrain) : null,
    coverGrid: z.cover && typeof z.cover.step === 'number' ? gridOf(z.cover) : null,
    trees: Array.isArray(z.trees) ? z.trees : [],
    rivers: Array.isArray(z.rivers) ? z.rivers : [],
    fronts: Array.isArray(z.fronts) ? z.fronts : [],
    walls: Array.isArray(z.walls) ? z.walls : [],
    gates: Array.isArray(z.gates) ? z.gates : [],
    worship: Array.isArray(z.worship) ? z.worship : [],
    shops: Array.isArray(z.shops) ? z.shops : [],
    models: Array.isArray(z.models) ? z.models : [],
    areas: Array.isArray(z.areas) ? z.areas : [],
    hubs: Array.isArray(z.hubs) ? z.hubs : [],
    canopies: Array.isArray(z.canopies) ? z.canopies : [],
    stalls: Array.isArray(z.stalls) ? z.stalls : [],
    tiles: z.tiles && typeof z.tiles.size === 'number' && Array.isArray(z.tiles.keys) ? z.tiles : null,
    places: z.places && Array.isArray(z.places.spots) && z.places.spots.length ? z.places : null,
  } as Zone;
}

/**
 * Map C2b: the build writes the index's road points compactly ("enc": "d1"): `nodes` is a flat list of whole
 * decimetres, each the step from the point before, and each road's `p` holds its first point index and then the
 * step to each next one. This gives back the plain form the game uses.
 */
function decodeRoads(z: Partial<Zone> & { enc?: string }): Pick<Zone, 'nodes' | 'roads'> {
  if (z.enc !== 'd1') return { nodes: z.nodes!, roads: z.roads! };
  const flat = z.nodes as unknown as number[];
  if (flat.length % 2 !== 0) throw new Error('Zone file: road points are not in pairs');
  const nodes: Vec2[] = new Array<Vec2>(flat.length / 2);
  let x = 0;
  let y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i]!;
    y += flat[i + 1]!;
    nodes[i / 2] = [x / 10, y / 10];
  }
  const roads = z.roads!.map((r) => {
    const p = new Array<number>(r.p.length);
    let at = 0;
    r.p.forEach((d, k) => (p[k] = at = k === 0 ? d : at + d));
    if (p.some((i) => i < 0 || i >= nodes.length)) throw new Error('Zone file: a road points past the nodes');
    return { ...r, p };
  });
  return { nodes, roads };
}

function gridOf(g: ZoneGrid): ZoneGrid {
  return { x0: g.x0, y0: g.y0, step: g.step, cols: g.cols, rows: g.rows, attribution: g.attribution };
}

export async function loadZone(url: string): Promise<Zone> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't load the map (HTTP ${res.status})`);
  return parseZone(await res.json());
}

/** Where tile (col, row) of the zone at `zoneUrl` (…/<id>.json) is: …/<id>/t<col>_<row>.json?v=<version>. */
export function tileUrl(zoneUrl: string, col: number, row: number, version?: string): string {
  return `${zoneUrl.replace(/\.json$/, '')}/t${col}_${row}.json${version ? `?v=${version}` : ''}`;
}
