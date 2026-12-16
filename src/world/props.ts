import type { RoadNetwork } from './roads';
import type { Zone, ZoneArea } from './zone';

/** Small, fast, seeded random numbers, so props land in the same places on every device. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Island {
  x: number;
  y: number;
  /** Radius of the roundabout ring (road centre line). */
  r: number;
  /** Radius of the solid grass island in the middle. */
  island: number;
  name: string;
}

/** Roundabouts big enough to have a central island (8–26 m ring radius in game units). */
/**
 * Roundabouts this size (radius in metres) get a grass island. It was 8–26 when the map was shrunk to 65%;
 * the map is true size now, so the same roundabouts measure 12–40.
 */
const ISLAND_R: [number, number] = [12, 40];

export function roundaboutIslands(zone: Pick<Zone, 'roundabouts'>): Island[] {
  return zone.roundabouts
    .filter((r) => r.r >= ISLAND_R[0] && r.r <= ISLAND_R[1])
    .map((r) => ({ x: r.x, y: r.y, r: r.r, island: Math.max(2.4, r.r - 6.3), name: r.name }));
}

/** A polygon approximating a circle, counter-clockwise, as a flat [x0, y0, x1, y1, ...] list. */
export function circlePolygon(x: number, y: number, radius: number, sides = 14): number[] {
  const pts: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pts.push(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
  }
  return pts;
}

export interface Kiosk {
  /** Flat polygon, counter-clockwise. */
  poly: number[];
  /** Index into KIOSK_COLOURS. */
  colour: number;
}

export const KIOSK_COLOURS = ['#2F7FC1', '#E0B92F', '#C0392B', '#3A9A5B', '#E67E22', '#8E44AD', '#16A085'];

/** A random number in [0, 1) that depends only on its inputs, so a prop lands in the same place in any load order. */
export function hashRandom(a: number, b: number, salt: number): number {
  return seededRandom(Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ salt)();
}

/** A rectangle of the map: tiles hand out their props by where the prop's centre is. */
export interface Region {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** No kiosk within this of a junction: the corner belongs to its street name post (signs.ts walks out 16 m). */
export const KIOSK_JUNCTION_CLEAR = 19;
/** No kiosk with a tree trunk this close to its middle. */
const KIOSK_TREE_CLEAR = 2;

/**
 * Painted containers and stalls along the bigger roads, as in prototype v0.1. Each spot is decided by the
 * road segment and the distance along it, so a tile gets the same kiosks whenever it loads. Only kiosks whose
 * middle is in `region` are returned. `blocked(x, y)` says whether a spot is inside a building; kiosks also
 * keep clear of `junctions` and of `trees`.
 */
export function placeKiosks(
  roads: RoadNetwork,
  blocked: (x: number, y: number) => boolean,
  region: Region = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity },
  junctions: readonly { x: number; y: number }[] = [],
  trees: readonly (readonly [number, number, ...number[]])[] = [],
): Kiosk[] {
  const out: Kiosk[] = [];
  const reach = 12;
  const near = <T extends { x: number; y: number }>(list: readonly T[], r: number) =>
    list.filter(
      (p) => p.x > region.x0 - r && p.x < region.x1 + r && p.y > region.y0 - r && p.y < region.y1 + r,
    );
  const corners = near(junctions, KIOSK_JUNCTION_CLEAR);
  const trunks = near(
    trees.map(([x, y]) => ({ x, y })),
    KIOSK_TREE_CLEAR,
  );
  roads.segments.forEach((s, si) => {
    if (s.hw < 5) return;
    if (
      Math.max(s.ax, s.bx) < region.x0 - reach ||
      Math.min(s.ax, s.bx) > region.x1 + reach ||
      Math.max(s.ay, s.by) < region.y0 - reach ||
      Math.min(s.ay, s.by) > region.y1 + reach
    )
      return;
    const ex = s.bx - s.ax;
    const ey = s.by - s.ay;
    const len = Math.hypot(ex, ey);
    const ux = ex / len;
    const uy = ey / len;
    for (let d = 10, step = 0; d < len - 6; d += 34, step++) {
      if (hashRandom(si, step, 0x51) < 0.45) continue;
      const side = hashRandom(si, step, 0x52) < 0.5 ? 1 : -1;
      const off = s.hw + 2.6;
      const cx = s.ax + ux * d + uy * off * side;
      const cy = s.ay + uy * d - ux * off * side;
      if (cx < region.x0 || cx >= region.x1 || cy < region.y0 || cy >= region.y1) continue;
      const colour = Math.floor(hashRandom(si, step, 0x53) * KIOSK_COLOURS.length);
      if (roads.nearest(cx, cy).dist < 1.2 || blocked(cx, cy)) continue;
      if (corners.some((j) => Math.hypot(j.x - cx, j.y - cy) < KIOSK_JUNCTION_CLEAR)) continue;
      if (trunks.some((t) => Math.hypot(t.x - cx, t.y - cy) < KIOSK_TREE_CLEAR)) continue;
      const hl = 1.1;
      const hw = 0.85;
      const poly: number[] = [];
      for (const [a, b] of [
        [-hl, -hw],
        [hl, -hw],
        [hl, hw],
        [-hl, hw],
      ] as const) {
        poly.push(cx + ux * a - uy * b, cy + uy * a + ux * b);
      }
      out.push({ poly, colour });
    }
  });
  return out;
}

export interface Tree {
  x: number;
  y: number;
  scale: number;
  stretch: number;
  rotation: number;
  /** Index into TREE_GREENS. */
  green: number;
}

export const TREE_GREENS = ['#4F7A2E', '#6B8A35', '#3F6B33', '#7D8A48', '#5A7D3A'];

/**
 * Real trees where the canopy data sees them (the zone build already keeps them off roads and out of
 * buildings). Size follows the measured height; `blocked` drops any that stand in a wall or stall. The look
 * of each tree comes from where it stands, so it is the same whichever tile it loads with.
 */
export function realTrees(area: Pick<ZoneArea, 'trees'>, blocked: (x: number, y: number) => boolean): Tree[] {
  return area.trees
    .filter(([x, y]) => !blocked(x, y))
    .map(([x, y, h]) => {
      const i = Math.floor(hashRandom(Math.round(x * 4), Math.round(y * 4), 0x71) * 4096);
      return {
        x,
        y,
        // The model is about 5.5 m tall at scale 1.
        scale: Math.min(2.2, Math.max(0.6, h / 5.5)),
        stretch: 0.9 + ((i * 37) % 7) * 0.05,
        rotation: (i * 2.399) % (Math.PI * 2),
        green: i % TREE_GREENS.length,
      };
    });
}

/** Neem and mango trees scattered off the roads and outside buildings. */
export function placeTrees(
  zone: Zone,
  roads: RoadNetwork,
  blocked: (x: number, y: number) => boolean,
  rand: () => number,
  count: number,
): Tree[] {
  const [x0, y0, x1, y1] = zone.bounds;
  const out: Tree[] = [];
  for (let tries = 0; out.length < count && tries < count * 30; tries++) {
    const x = x0 + rand() * (x1 - x0);
    const y = y0 + rand() * (y1 - y0);
    if (roads.nearest(x, y).dist < 2.8 || blocked(x, y)) continue;
    const scale = 0.75 + rand() * 0.7;
    out.push({
      x,
      y,
      scale,
      stretch: 0.85 + rand() * 0.4,
      rotation: rand() * Math.PI * 2,
      green: Math.floor(rand() * TREE_GREENS.length),
    });
  }
  return out;
}
