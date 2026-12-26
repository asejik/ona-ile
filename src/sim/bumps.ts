/**
 * Speed bumps (REAL-2, M5d) as pure logic. OSM has none for Ilorin, so their places are made up: on the smaller
 * streets, away from junctions and stops, and always the same ones. Crossing one gently costs nothing; at speed it
 * slows the keke and jolts the passenger. Traffic slows down for them.
 */
import { hashRandom } from '../world/props';
import { alongRoad, type RoadNetwork } from '../world/roads';
import type { Zone } from '../world/zone';
import type { PotholeHit } from './potholes';

export interface SpeedBump {
  x: number;
  y: number;
  /** The way the road runs there. */
  h: number;
  /** Half the road's width. */
  hw: number;
}

/** Half a bump's length along the road, and its height. */
export const BUMP_HALF = 0.6;
export const BUMP_H = 0.11;
/** At this speed (m/s, 18 km/h) or slower a bump does nothing. */
export const BUMP_GENTLE = 5;
/** Traffic goes over a bump at this speed, and starts to slow this far before it. */
export const BUMP_TRAFFIC_V = 3.6;
const TRAFFIC_SEES = 9;
/** Streets of these widths get bumps; main roads (10 m and more) and 8 m roads don't. */
const WIDTHS = [5.5, 7.5] as const;
const EVERY = 90;
const CHANCE = 0.3;
const JUNCTION_CLEAR = 16;
const STOP_CLEAR = 14;
const CELL = 40;

/** What crossing a bump does at `speed` m/s, in the same terms as a pothole. */
export function bumpHit(speed: number): PotholeHit | null {
  const over = speed - BUMP_GENTLE;
  if (over <= 0) return null;
  return {
    slow: Math.max(0.55, 1 - over * 0.06),
    jolt: 1 + over * 0.4,
    wear: over > 6 ? 0.2 : 0,
    deep: false,
    bump: true,
  };
}

/** Every speed bump of the map, clear of `keep` (stops and the like). */
export function placeBumps(
  zone: Pick<Zone, 'nodes' | 'roads'>,
  roads: RoadNetwork,
  keep: readonly { x: number; y: number }[] = [],
): SpeedBump[] {
  const out: SpeedBump[] = [];
  zone.roads.forEach((r, i) => {
    if (r.w < WIDTHS[0] || r.w > WIDTHS[1] || r.rise || r.rb) return;
    for (const q of alongRoad(zone, roads, i, 30, EVERY)) {
      if (q.junction < JUNCTION_CLEAR || hashRandom(i, q.k, 0x81) > CHANCE) continue;
      if (keep.some((s) => Math.hypot(s.x - q.x, s.y - q.y) < STOP_CLEAR)) continue;
      out.push({ x: q.x, y: q.y, h: Math.atan2(q.uy, q.ux), hw: r.w / 2 });
    }
  });
  return out;
}

export class SpeedBumps {
  private readonly grid = new Map<string, SpeedBump[]>();

  constructor(readonly list: readonly SpeedBump[]) {
    for (const b of list) {
      const k = `${Math.floor(b.x / CELL)},${Math.floor(b.y / CELL)}`;
      const cell = this.grid.get(k);
      if (cell) cell.push(b);
      else this.grid.set(k, [b]);
    }
  }

  private *near(x: number, y: number): Generator<SpeedBump> {
    const gx = Math.floor(x / CELL);
    const gy = Math.floor(y / CELL);
    for (let i = gx - 1; i <= gx + 1; i++)
      for (let j = gy - 1; j <= gy + 1; j++) yield* this.grid.get(`${i},${j}`) ?? [];
  }

  /** The bumps in these tiles, by key "col,row". */
  within(tiles: Iterable<string>, size: number): SpeedBump[] {
    const keys = new Set(tiles);
    return this.list.filter((b) => keys.has(`${Math.floor(b.x / size)},${Math.floor(b.y / size)}`));
  }

  /** The bump whose middle was crossed on the way from (x0, y0) to (x, y), or null. */
  crossed(x0: number, y0: number, x: number, y: number): SpeedBump | null {
    for (const b of this.near(x, y)) {
      const [c, s] = [Math.cos(b.h), Math.sin(b.h)];
      const was = (x0 - b.x) * c + (y0 - b.y) * s;
      const is = (x - b.x) * c + (y - b.y) * s;
      if (was < 0 === is < 0 || Math.abs(was) > 3 || Math.abs(is) > 3) continue;
      if (Math.abs(-(x - b.x) * s + (y - b.y) * c) < b.hw + 0.3) return b;
    }
    return null;
  }

  /** Height of a bump's top above the road at (x, y), or 0 off one. */
  rise(x: number, y: number): number {
    for (const b of this.near(x, y)) {
      const [c, s] = [Math.cos(b.h), Math.sin(b.h)];
      const along = ((x - b.x) * c + (y - b.y) * s) / BUMP_HALF;
      if (Math.abs(along) < 1 && Math.abs(-(x - b.x) * s + (y - b.y) * c) < b.hw)
        return BUMP_H * (1 - along * along);
    }
    return 0;
  }

  /** Is a vehicle at (x, y) heading `h` on a bump or coming up to one? */
  ahead(x: number, y: number, h: number): boolean {
    const [c, s] = [Math.cos(h), Math.sin(h)];
    for (const b of this.near(x, y)) {
      const along = (b.x - x) * c + (b.y - y) * s;
      if (along > -1.5 && along < TRAFFIC_SEES && Math.abs(-(b.x - x) * s + (b.y - y) * c) < b.hw)
        return true;
    }
    return false;
  }
}
