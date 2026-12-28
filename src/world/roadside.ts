/**
 * Roadside trade (REAL-2, M5c): traders' tables under umbrellas or zinc sheds along the busier roads. As with the
 * kiosks, each depends only on the road and the distance along it, so a tile gets the same ones whenever it loads.
 * Nothing has a name: they are types of trade, not real businesses.
 */
import { KIOSK_JUNCTION_CLEAR, hashRandom, type Region } from './props';
import type { RoadNetwork } from './roads';

export interface Stall {
  x: number;
  y: number;
  /** The way the table faces: towards the road. */
  h: number;
  shed: boolean;
  /** GERI-1: sells cooked food: a pan of akara on the fire and a warmer of rice, under an umbrella. */
  food?: boolean;
  /** From 0 to 1: the renderer picks the colours from it. */
  look: number;
  /** The table, as a solid polygon. */
  poly: number[];
}

/** Somebody who stands in one place: a seller, or someone waiting for a ride. */
export interface Stand {
  x: number;
  y: number;
  h: number;
  look: number;
}

/** Roads from 8 m wide have traders; the wider main roads have more of them. */
export const TRADE_ROAD_HW = 4;
const MAIN_ROAD_HW = 5;
/** GERI-1: in a busy place the smaller roads have them too. */
const BUSY_ROAD_HW = 3;
const CHANCE = { main: 0.3, side: 0.22, busy: 0.6 };
/** The share of the stalls in a busy place that sell cooked food. */
const FOOD = 0.35;
/** One possible place every STEP metres, first at START: OSM cuts most roads into short pieces. */
const START = 4;
const STEP = 13;
/** Metres from the road's edge to the middle of the table: people walk past between the two. */
const SET_BACK = 2.9;
/** Half the table's length along the road, and its depth. */
const TABLE = { along: 0.75, deep: 0.35 };
/** The seller stands this far behind the table's middle. */
const BEHIND_TABLE = 0.95;
const STALL_GAP = 4;

/** A trader's table with its middle at (x, y), facing `h`. */
export function stallAt(x: number, y: number, h: number, shed: boolean, look: number): Stall {
  // Along the table: a quarter turn to the right of the way it faces, as beside a road.
  const [ux, uy] = [Math.sin(h), -Math.cos(h)];
  const { along: a, deep: b } = TABLE;
  const poly = [
    [-a, -b],
    [a, -b],
    [a, b],
    [-a, b],
  ].flatMap(([p, q]) => [x + ux * p! - uy * q!, y + uy * p! + ux * q!]);
  return { x, y, h, shed, look, poly };
}

/**
 * The stalls whose middle is in `region`. `blocked(x, y, r)` says whether anything solid is within r metres;
 * `kiosks` are the middles of the kiosks in and just outside the region.
 */
export function placeStalls(
  roads: RoadNetwork,
  blocked: (x: number, y: number, r: number) => boolean,
  region: Region,
  junctions: readonly { x: number; y: number }[],
  kiosks: readonly { x: number; y: number }[],
  /** GERI-1: more traders here, some of them with cooked food. */
  busy: (x: number, y: number) => boolean = () => false,
): Stall[] {
  const found: { stall: Stall; rank: number }[] = [];
  const { x0, y0, x1, y1 } = region;
  // Also just outside, so two stalls either side of the region's edge know about each other.
  const m = STALL_GAP;
  const within = (x: number, y: number, by: number) =>
    x >= x0 - by && x < x1 + by && y >= y0 - by && y < y1 + by;
  for (const si of roads.segmentsNear(x0 - 20, y0 - 20, x1 + 20, y1 + 20)) {
    const s = roads.segments[si]!;
    const hub = busy((s.ax + s.bx) / 2, (s.ay + s.by) / 2);
    if (s.hw < (hub ? BUSY_ROAD_HW : TRADE_ROAD_HW) || s.lift) continue;
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
    const ux = (s.bx - s.ax) / len;
    const uy = (s.by - s.ay) / len;
    const chance = hub ? CHANCE.busy : s.hw >= MAIN_ROAD_HW ? CHANCE.main : CHANCE.side;
    for (let d = START, k = 0; d < len - 3; d += STEP, k++) {
      for (const side of [1, -1]) {
        const salt = side === 1 ? 0x61 : 0x62;
        if (hashRandom(si, k, salt) > chance) continue;
        const off = (s.hw + SET_BACK) * side;
        const x = s.ax + ux * d + uy * off;
        const y = s.ay + uy * d - ux * off;
        if (!within(x, y, m)) continue;
        // Towards the road: the opposite of the side it is on.
        const nx = -uy * side;
        const ny = ux * side;
        const back = [x - nx * BEHIND_TABLE, y - ny * BEHIND_TABLE] as const;
        if (roads.nearest(x, y).dist < SET_BACK - 0.4 || roads.nearest(...back).dist < 1) continue;
        if (blocked(x, y, 1.2) || blocked(...back, 0.4)) continue;
        if (junctions.some((j) => Math.hypot(j.x - x, j.y - y) < KIOSK_JUNCTION_CLEAR)) continue;
        if (kiosks.some((j) => Math.hypot(j.x - x, j.y - y) < STALL_GAP)) continue;
        const { along: a, deep: b } = TABLE;
        const poly = [
          [-a, -b],
          [a, -b],
          [a, b],
          [-a, b],
        ].flatMap(([p, q]) => [x + ux * p! - uy * q!, y + uy * p! + ux * q!]);
        const kind = hashRandom(si, k, salt + 2);
        found.push({
          stall: {
            x,
            y,
            h: Math.atan2(ny, nx),
            shed: kind < 0.3,
            ...(hub && kind > 1 - FOOD && { food: true }),
            look: hashRandom(si, k, salt + 4),
            poly,
          },
          rank: hashRandom(si, k, salt + 6),
        });
      }
    }
  }
  // Where two would stand too close (roads side by side), the one of higher rank goes, whatever the order.
  const near = (a: Stall, b: Stall) => Math.hypot(a.x - b.x, a.y - b.y) < STALL_GAP;
  return found
    .filter(
      ({ stall, rank }) =>
        within(stall.x, stall.y, 0) && !found.some((o) => o.rank < rank && near(o.stall, stall)),
    )
    .map((f) => f.stall);
}

/** The seller behind a stall's table, facing the road. */
export function stallSeller(s: Stall): Stand {
  const [c, n] = [Math.cos(s.h), Math.sin(s.h)];
  return { x: s.x - c * BEHIND_TABLE, y: s.y - n * BEHIND_TABLE, h: s.h, look: (s.look * 7919) % 1 };
}
