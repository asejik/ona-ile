import { subtractAll, type MapPoint } from './polygons';
import type { RoadNetwork } from './roads';
import { holesOf, underpassesOf } from './underpass';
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
  /** How far the island reaches from its centre at its narrowest (its outline may be an oval). */
  island: number;
  /** The island's outline, counter-clockwise, as a flat [x0, y0, x1, y1, ...] list. */
  poly: number[];
  /** The grass, as counter-clockwise outlines: `poly`, or what an underpass's cutting leaves of it (GERI-1). */
  parts: number[][];
  name: string;
}

/** Roundabouts big enough to have a central island (8–26 m ring radius in game units). */
/**
 * Roundabouts this size (radius in metres) get a grass island. It was 8–26 when the map was shrunk to 65%;
 * the map is true size now, so the same roundabouts measure 12–40.
 */
const ISLAND_R: [number, number] = [12, 40];
/** The kerb's gap between the ring road's inner edge and the grass. */
const ISLAND_KERB_GAP = 0.3;
/** The grass stops this far from the edge of an underpass's cutting: room for the rail and the island's kerb. */
const ISLAND_CUT_GAP = 1;

/**
 * R2: the islands follow their ring road's own shape (some roundabouts are ovals), set in from its centre
 * line by half the road's width. A roundabout whose ring isn't in the zone keeps a round island.
 */
export function roundaboutIslands(
  zone: Pick<Zone, 'roundabouts'> & Partial<Pick<Zone, 'roads' | 'nodes'>>,
): Island[] {
  const nodes = zone.nodes ?? [];
  const rings = (zone.roads ?? [])
    .filter((r) => r.rb && r.p.length > 4 && r.p[0] === r.p[r.p.length - 1])
    .map((r) => {
      const pts = r.p.slice(0, -1).map((i) => nodes[i]!);
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      return { pts, cx, cy, w: r.w };
    });
  const holes =
    zone.roads && zone.nodes
      ? underpassesOf({ roads: zone.roads, nodes: zone.nodes }).list.flatMap((c) =>
          holesOf(c, c.hw + ISLAND_CUT_GAP),
        )
      : [];
  return zone.roundabouts
    .filter((r) => r.r >= ISLAND_R[0] && r.r <= ISLAND_R[1])
    .map((r) => {
      const ring = rings.find((g) => Math.hypot(g.cx - r.x, g.cy - r.y) < r.r * 0.5);
      const poly = ring
        ? offsetPolygon(
            ring.pts.flatMap((p) => [p[0], p[1]]),
            -(ring.w / 2 + ISLAND_KERB_GAP),
          )
        : circlePolygon(r.x, r.y, Math.max(2.4, r.r - 6.3), 28);
      return {
        x: r.x,
        y: r.y,
        r: r.r,
        island: insideReach(poly, r.x, r.y),
        poly,
        parts: cutIsland(poly, holes),
        name: r.name,
      };
    });
}

/** An island's outline with an underpass's openings taken out: convex pieces, or the whole outline if none is near. */
function cutIsland(poly: number[], holes: readonly (readonly MapPoint[])[]): number[][] {
  const pts = poly.flatMap((_, i): MapPoint[] => (i % 2 ? [] : [[poly[i]!, poly[i + 1]!]]));
  const left = subtractAll(pts, holes);
  return left.length === 1 && left[0] === pts ? [poly] : left.map((p) => p.flat());
}

/**
 * A closed polygon moved out by `d` metres (in when `d` is negative), each corner mitred. Returned
 * counter-clockwise whatever the input's direction.
 */
export function offsetPolygon(poly: readonly number[], d: number): number[] {
  const n = poly.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += poly[2 * i]! * poly[2 * j + 1]! - poly[2 * j]! * poly[2 * i + 1]!;
  }
  const at = (i: number): [number, number] => {
    const k = area > 0 ? (i + n) % n : (n - 1 - ((i + n) % n)) % n;
    return [poly[2 * k]!, poly[2 * k + 1]!];
  };
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = at(i - 1);
    const [x, y] = at(i);
    const [qx, qy] = at(i + 1);
    // Outward normals of the two edges at this corner (the right-hand side of a counter-clockwise edge).
    const l1 = Math.hypot(x - px, y - py) || 1;
    const l2 = Math.hypot(qx - x, qy - y) || 1;
    const n1x = (y - py) / l1;
    const n1y = -(x - px) / l1;
    const n2x = (qy - y) / l2;
    const n2y = -(qx - x) / l2;
    const bx = n1x + n2x;
    const by = n1y + n2y;
    const bl = Math.hypot(bx, by) || 1;
    // The mitre grows as the corner sharpens; capped so a spike can't shoot out.
    const m = d / Math.max(0.5, (bx / bl) * n1x + (by / bl) * n1y);
    out.push(x + (bx / bl) * m, y + (by / bl) * m);
  }
  return out;
}

/** Is (x, y) inside the polygon? */
export function insidePolygon(p: readonly number[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (
      p[i + 1]! > y !== p[j + 1]! > y &&
      x < ((p[j]! - p[i]!) * (y - p[i + 1]!)) / (p[j + 1]! - p[i + 1]!) + p[i]!
    )
      hit = !hit;
  return hit;
}

/** The shortest distance from a point inside a polygon to its edge. */
export function insideReach(poly: readonly number[], x: number, y: number): number {
  const n = poly.length / 2;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = poly[2 * i]!;
    const ay = poly[2 * i + 1]!;
    const ex = poly[2 * j]! - ax;
    const ey = poly[2 * j + 1]! - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * ex, y - ay - t * ey));
  }
  return best;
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
/**
 * Kiosks stand along roads from 8 m wide (M5c; the prototype's 10 m left Tanke and Fate Road without any), and in a
 * busy place (GERI-1) along the smaller roads too. Then metres to the first possible place and between them, and the
 * share left empty.
 */
const KIOSKS = {
  usual: { hw: 4, first: 10, every: 34, gaps: 0.45 },
  busy: { hw: 3, first: 5, every: 9, gaps: 0.35 },
};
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
  /** GERI-1: container shops stand closer together here. */
  busy: (x: number, y: number) => boolean = () => false,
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
  const [rx0, ry0, rx1, ry1] = [region.x0 - reach, region.y0 - reach, region.x1 + reach, region.y1 + reach];
  for (const si of roads.segmentsNear(rx0, ry0, rx1, ry1)) {
    const s = roads.segments[si]!;
    const shops = busy((s.ax + s.bx) / 2, (s.ay + s.by) / 2) ? KIOSKS.busy : KIOSKS.usual;
    if (s.hw < shops.hw) continue;
    if (
      Math.max(s.ax, s.bx) < rx0 ||
      Math.min(s.ax, s.bx) > rx1 ||
      Math.max(s.ay, s.by) < ry0 ||
      Math.min(s.ay, s.by) > ry1
    )
      continue;
    const ex = s.bx - s.ax;
    const ey = s.by - s.ay;
    const len = Math.hypot(ex, ey);
    const ux = ex / len;
    const uy = ey / len;
    for (let d = shops.first, step = 0; d < len - 6; d += shops.every, step++) {
      if (hashRandom(si, step, 0x51) < shops.gaps) continue;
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
  }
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
