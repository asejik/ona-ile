/**
 * Map C1: what a tile gets once it and its neighbours have data: kiosks along the big roads, street name
 * posts at its junctions and its trees. Each depends only on the data (never on what was placed before),
 * so a tile is furnished the same way whichever order the tiles load in.
 */
import type { Obstacles } from './collision';
import type { Flyovers } from './flyovers';
import {
  circlePolygon,
  hashRandom,
  placeKiosks,
  realTrees,
  type Island,
  type Kiosk,
  type Region,
  type Tree,
} from './props';
import type { RoadNetwork } from './roads';
import { placeStalls, stallSeller, type Stall, type Stand } from './roadside';
import { placeSignPosts, type SignPost } from './signs';
import type { Zone, ZoneArea, ZoneJunction } from './zone';

export interface Furnished {
  area: ZoneArea;
  kiosks: Kiosk[];
  /** Traders' tables, and the people who sell at them and at the kiosks (REAL-2). */
  stalls: Stall[];
  sellers: Stand[];
  posts: SignPost[];
  trees: Tree[];
  /** The kiosks, tables and poles as solid polygons. */
  solid: number[][];
}

export interface FurnishContext {
  zone: Zone;
  roads: RoadNetwork;
  islands: Island[];
  fly: Flyovers;
  /** Footprints, walls, canopies and stalls of the loaded tiles, plus the roundabout islands. Never props. */
  solid: Obstacles;
  size: number;
  /** The data of a tile, when it has arrived. */
  area(col: number, row: number): ZoneArea | undefined;
}

/** Kiosks keep this far outside a filling-station canopy, so the forecourt stays clear. */
const FORECOURT_MARGIN = 6;
/** A sign post keeps this far from a tree trunk. */
const POST_TREE_CLEAR = 1.1;
/** Clear of a flyover overhead by this much: a sign's boards, a tree's crown, a kiosk's walls. */
const POST_DECK_CLEAR = 2.5;
const TREE_DECK_CLEAR = 2.5;
const KIOSK_DECK_CLEAR = 1.5;

const middle = (poly: readonly number[]) => ({
  x: (poly[0]! + poly[4]!) / 2,
  y: (poly[1]! + poly[5]!) / 2,
});

export function furnishTile(ctx: FurnishContext, area: ZoneArea, col: number, row: number): Furnished {
  const { zone, roads, islands, fly, solid, size } = ctx;
  const region = { x0: col * size, y0: row * size, x1: (col + 1) * size, y1: (row + 1) * size };
  // Trunks from this tile and its neighbours, for the props near its edges.
  const trunks: [number, number, number][] = [];
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) trunks.push(...(ctx.area(col + dc, row + dr)?.trees ?? []));
  const nearTree = (x: number, y: number, r: number) =>
    trunks.some(([tx, ty]) => Math.abs(tx - x) < r && Math.hypot(tx - x, ty - y) < r);

  // Filling-station forecourts are open ground on purpose: no kiosk on them.
  const forecourts: [number, number, number, number, number, number][] = [];
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) forecourts.push(...(ctx.area(col + dc, row + dr)?.canopies ?? []));
  const onForecourt = (x: number, y: number) =>
    forecourts.some(([cx, cy, ux, uy, a, b]) => {
      const s = (x - cx) * ux + (y - cy) * uy;
      const t = -(x - cx) * uy + (y - cy) * ux;
      return Math.abs(s) < a + FORECOURT_MARGIN && Math.abs(t) < b + FORECOURT_MARGIN;
    });
  // Junction corners (where the posts stand) of this tile and its neighbours (Map C2a: junctions are in tiles).
  const junctions: ZoneJunction[] = [];
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) junctions.push(...(ctx.area(col + dc, row + dr)?.junctions ?? []));
  const kiosksIn = (r: Region) =>
    placeKiosks(
      roads,
      (x, y) => solid.collide(x, y, 1.5).hit || onForecourt(x, y) || fly.over(x, y, KIOSK_DECK_CLEAR),
      r,
      junctions,
      trunks,
    );
  const kiosks = kiosksIn(region);
  const m = 8;
  const around = { x0: region.x0 - m, y0: region.y0 - m, x1: region.x1 + m, y1: region.y1 + m };
  const stalls = placeStalls(
    roads,
    (x, y, r) =>
      solid.collide(x, y, r).hit ||
      onForecourt(x, y) ||
      fly.over(x, y, KIOSK_DECK_CLEAR) ||
      nearTree(x, y, r + 0.4),
    region,
    junctions,
    kiosksIn(around).map((k) => middle(k.poly)),
  );
  const posts = placeSignPosts(
    { roundabouts: zone.roundabouts, junctions: area.junctions },
    roads,
    islands,
    (x, y) => solid.collide(x, y, 0.6).hit || nearTree(x, y, POST_TREE_CLEAR),
    undefined,
    (x, y) => fly.over(x, y, POST_DECK_CLEAR),
  );
  const trees = realTrees(area, (x, y) => solid.collide(x, y, 0.8).hit || fly.over(x, y, TREE_DECK_CLEAR));
  const sellers = stalls.map(stallSeller);
  for (const k of kiosks) {
    // Two kiosks in three have their seller out beside them, facing the road.
    const { x, y } = middle(k.poly);
    const look = hashRandom(Math.round(x * 10), Math.round(y * 10), 0x71);
    if (look < 0.33) continue;
    const [ax, ay, bx, by] = k.poly as [number, number, number, number];
    const len = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    const [sx, sy] = [x + ux * (len / 2 + 0.6), y + uy * (len / 2 + 0.6)];
    const out = roads.nearest(x - uy, y + ux).dist < roads.nearest(x + uy, y - ux).dist ? 1 : -1;
    if (solid.collide(sx, sy, 0.35).hit || nearTree(sx, sy, 0.6) || roads.nearest(sx, sy).dist < 1) continue;
    sellers.push({ x: sx, y: sy, h: Math.atan2(ux * out, -uy * out), look: (look * 7919) % 1 });
  }
  return {
    area,
    kiosks,
    stalls,
    sellers,
    posts,
    trees,
    solid: [
      ...kiosks.map((k) => k.poly),
      ...stalls.map((s) => s.poly),
      ...posts.map((p) => circlePolygon(p.x, p.y, 0.25, 6)),
    ],
  };
}
