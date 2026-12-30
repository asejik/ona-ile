/**
 * Map C1: what a tile gets once it and its neighbours have data: kiosks along the big roads, street name
 * posts at its junctions and its trees. Each depends only on the data (never on what was placed before),
 * so a tile is furnished the same way whichever order the tiles load in.
 */
import type { ApproachBoard } from './approach';
import type { Obstacles } from './collision';
import type { Flyovers } from './flyovers';
import {
  circlePolygon,
  hashRandom,
  insidePolygon,
  offsetPolygon,
  placeKiosks,
  realTrees,
  type Island,
  type Kiosk,
  type Region,
  type Tree,
} from './props';
import { POLE_R, type Pole } from './poles';
import type { RoadNetwork } from './roads';
import { yardTraders } from './postoffice';
import { placeStalls, stallAt, stallSeller, type Stall, type Stand } from './roadside';
import { placeSignPosts, type SignPost } from './signs';
import type { Zone, ZoneArea, ZoneJunction } from './zone';

export interface Furnished {
  area: ZoneArea;
  kiosks: Kiosk[];
  /** Traders' tables, and the people who sell at them and at the kiosks (REAL-2). */
  stalls: Stall[];
  /** The traders in the yard before the General Post Office (REAL-1), back from the road. */
  yard: Stall[];
  sellers: Stand[];
  posts: SignPost[];
  /** The big direction boards whose poles stand here (Stage 1). */
  boards: ApproachBoard[];
  /** The electricity poles that stand here (REAL-2). */
  poles: Pole[];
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
  /** The places planned for poles in a tile (poles.ts). */
  poles?(col: number, row: number): readonly Pole[];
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
const POLE_DECK_CLEAR = 4;
/** GERI-1: clear of the edge of an underpass's cutting: a sign post, an electricity pole. */
const POST_CUT_CLEAR = 1;
const POLE_CUT_CLEAR = 1;
/** ... and from a building on the roundabout over it. */
const POST_BUILDING_CLEAR = 3;
/** Kiosks and stalls, and sign posts, keep this far from a pole. */
const STALL_POLE_CLEAR = 2.3;
const POST_POLE_CLEAR = 1.4;
const POLE_TREE_CLEAR = 0.8;

const middle = (poly: readonly number[]) => ({
  x: (poly[0]! + poly[4]!) / 2,
  y: (poly[1]! + poly[5]!) / 2,
});

function poleStands(
  { solid, fly }: FurnishContext,
  p: Pole,
  nearTree: (x: number, y: number, r: number) => boolean,
): boolean {
  if (solid.collide(p.x, p.y, 0.5).hit || nearTree(p.x, p.y, POLE_TREE_CLEAR)) return false;
  if (fly.under.near(p.x, p.y, POLE_CUT_CLEAR)) return false;
  // Nor any wire through a flyover's deck.
  const to = p.next ?? p;
  return ![0, 0.25, 0.5, 0.75, 1].some((t) =>
    fly.over(p.x + (to.x - p.x) * t, p.y + (to.y - p.y) * t, POLE_DECK_CLEAR),
  );
}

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
  const planned: Pole[] = [];
  for (let dc = -1; dc <= 1; dc++)
    for (let dr = -1; dr <= 1; dr++) planned.push(...(ctx.poles?.(col + dc, row + dr) ?? []));
  const nearPole = (x: number, y: number, r: number) =>
    planned.some((p) => Math.abs(p.x - x) < r && Math.hypot(p.x - x, p.y - y) < r);
  // Nothing stands under a flyover, nor over an underpass's cutting.
  const noRoom = (x: number, y: number, m: number) => fly.over(x, y, m) || fly.under.near(x, y, m);
  /** GERI-1: the approaches to a place people know by name have more shops and traders. */
  const busy = (x: number, y: number) => zone.hubs.some((h) => Math.hypot(h.x - x, h.y - y) < h.r);
  const kiosksIn = (r: Region) =>
    placeKiosks(
      roads,
      (x, y) =>
        solid.collide(x, y, 1.5).hit ||
        onForecourt(x, y) ||
        noRoom(x, y, KIOSK_DECK_CLEAR) ||
        nearPole(x, y, STALL_POLE_CLEAR),
      r,
      junctions,
      trunks,
      busy,
    );
  const kiosks = kiosksIn(region);
  const m = 8;
  const around = { x0: region.x0 - m, y0: region.y0 - m, x1: region.x1 + m, y1: region.y1 + m };
  const stalls = placeStalls(
    roads,
    (x, y, r) =>
      solid.collide(x, y, r).hit ||
      onForecourt(x, y) ||
      noRoom(x, y, KIOSK_DECK_CLEAR) ||
      nearTree(x, y, r + 0.4) ||
      nearPole(x, y, STALL_POLE_CLEAR),
    region,
    junctions,
    kiosksIn(around).map((k) => middle(k.poly)),
    busy,
  );
  // The umbrella traders in the yard before the General Post Office (REAL-1), clear of the ones by the road.
  const yard: Stall[] = [];
  for (const [bi, [model, i]] of area.models) {
    if (model !== 0) continue;
    const p = area.buildings[bi]!.slice(1);
    const j = (i + 1) % (p.length / 2);
    yardTraders(p[2 * i]!, p[2 * i + 1]!, p[2 * j]!, p[2 * j + 1]!).forEach(([x, y, h], k) => {
      if (roads.nearest(x, y).dist < 2 || solid.collide(x, y, 1.2).hit || nearTree(x, y, 1.6)) return;
      if (nearPole(x, y, STALL_POLE_CLEAR) || stalls.some((s) => Math.hypot(s.x - x, s.y - y) < 3)) return;
      yard.push(stallAt(x, y, h, false, hashRandom(k, bi, 0x91)));
    });
  }
  const posts = placeSignPosts(
    { roundabouts: zone.roundabouts, junctions: area.junctions },
    roads,
    islands,
    (x, y) =>
      solid.collide(x, y, 0.6).hit || nearTree(x, y, POST_TREE_CLEAR) || nearPole(x, y, POST_POLE_CLEAR),
    undefined,
    (x, y) => fly.over(x, y, POST_DECK_CLEAR),
    (x, y) =>
      fly.under.near(x, y, POST_CUT_CLEAR) ||
      // The roundabout's own building, with what stands beside it.
      (fly.under.near(x, y, 15) &&
        area.buildings.some((b) => insidePolygon(offsetPolygon(b.slice(1), POST_BUILDING_CLEAR), x, y))),
  );
  const boards = (zone.places?.boards ?? []).filter(
    (b) => b.x >= region.x0 && b.x < region.x1 && b.y >= region.y0 && b.y < region.y1,
  );
  const trees = realTrees(area, (x, y) => solid.collide(x, y, 0.8).hit || noRoom(x, y, TREE_DECK_CLEAR));
  // A pole stands where there is room for it, so a wire knows from the data alone whether its other end does.
  const poles = (ctx.poles?.(col, row) ?? []).filter((p) => poleStands(ctx, p, nearTree));
  const sellers = [...stalls, ...yard].map(stallSeller);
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
    yard,
    sellers,
    posts,
    boards,
    poles,
    trees,
    solid: [
      ...kiosks.map((k) => k.poly),
      ...[...stalls, ...yard].map((s) => s.poly),
      ...posts.map((p) => circlePolygon(p.x, p.y, 0.25, 6)),
      ...boards.map((b) => circlePolygon(b.x, b.y, 0.25, 6)),
      ...poles.map((p) => circlePolygon(p.x, p.y, POLE_R, 6)),
    ],
  };
}
