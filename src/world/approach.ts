/**
 * The big direction boards over the roads into a place people know by name (Stage 1): one on each main road, before
 * the ways out part, saying which way every other road goes. The signs on the roundabout itself can only be read
 * from about 15 m away. Found at build time (tools/bake_places.mjs), like the stops.
 */
import type { RoadNetwork } from './roads';
import { routeFrom, routeTree, type RouteTree } from './routing';
import type { Spot } from './spots';
import type { Zone, ZoneHub } from './zone';

export interface ApproachBoard {
  /** The foot of its pole, on the kerb to the right. */
  x: number;
  y: number;
  /** The way the traffic under it drives, radians. */
  h: number;
  /** The middle of the board, over the road: metres to the left of the pole. */
  over: number;
  /** The other roads: name, and how far to turn for it in degrees (left is above 0). */
  rows: [string, number][];
}

/** The board stands this far before the ways part, and at least this far from the roundabout's middle. */
const LEAD = 15;
const CLEAR = 52;
/** The pole is this far off the road's edge. */
const POLE_OUT = 1;
/** Failing that spot, look back up the road this far for one with room for the pole. */
const LOOK = 40;
/** The arm reaches no further than this from the pole to the middle of the board. */
const REACH = 9;
/** The way in is followed from the furthest point of the road within this of the roundabout. */
const WAY_IN = 550;

/** A board can be read from this far before it, and is behind the driver this far after it. */
const READ_FROM = 75;
const READ_TO = 20;

/** The board a driver at (x, y), heading `h`, is coming up to, or null. */
export function boardAhead(
  boards: readonly ApproachBoard[],
  x: number,
  y: number,
  h: number,
): ApproachBoard | null {
  return (
    boards.find((b) => {
      const [dx, dy] = [x - b.x, y - b.y];
      const along = dx * Math.cos(b.h) + dy * Math.sin(b.h);
      const left = dy * Math.cos(b.h) - dx * Math.sin(b.h);
      return (
        along > -READ_FROM && along < READ_TO && left > -2 && left < 2 * b.over && Math.cos(h - b.h) > 0.5
      );
    }) ?? null
  );
}

export function approachBoards(
  zone: Zone,
  roads: RoadNetwork,
  spots: readonly Spot[],
  blocked: (x: number, y: number) => boolean,
): ApproachBoard[] {
  return zone.hubs.flatMap((hub) => {
    const ends = hub.roadStops.map(([name]) => spots.find((s) => s.name === name)!);
    const trees = ends.map((s) => routeTree(roads, s.node));
    const out = ends.map((s) => Math.atan2(s.stopY - hub.y, s.stopX - hub.x));
    return ends.map((from, i): ApproachBoard => {
      const others = trees.filter((_, j) => j !== i);
      const start = wayIn(zone, hub, from.name, out[i]!, others[0]!);
      // The ways to the other roads, a point every metre, and how far they run together.
      const ways = others.map((t) => everyMetre(routeFrom(t, roads, zone.nodes, start[0], start[1], 0).pts));
      let part = 0;
      while (
        ways.every(
          (w) =>
            w[part] && Math.hypot(w[part]![0] - ways[0]![part]![0], w[part]![1] - ways[0]![part]![1]) < 0.5,
        )
      )
        part++;
      const way = ways[0]!;
      let k = part - LEAD;
      while (k > 0 && Math.hypot(way[k]![0] - hub.x, way[k]![1] - hub.y) < CLEAR) k--;
      for (const last = k - LOOK; k > Math.max(1, last); k--) {
        const [x, y] = way[k]!;
        const h = Math.atan2(way[k + 1]![1] - way[k - 1]![1], way[k + 1]![0] - way[k - 1]![0]);
        const [rx, ry] = [Math.sin(h), -Math.cos(h)];
        // Walk to the right, off the road.
        let off = 0;
        while (off <= REACH && roads.nearest(x + rx * off, y + ry * off, 0).dist < POLE_OUT) off += 0.25;
        const [px, py] = [x + rx * off, y + ry * off];
        if (off > REACH || blocked(px, py)) continue;
        return {
          x: round(px),
          y: round(py),
          h: Math.round(h * 1000) / 1000,
          over: round(off),
          rows: ends.flatMap((s, j): [string, number][] =>
            j === i ? [] : [[s.name, Math.round((wrap(out[j]! - h) * 180) / Math.PI)]],
          ),
        };
      }
      throw new Error(`No room for the direction board on ${from.name}`);
    });
  });
}

/** A point some way out on a road into the roundabout, on the side that heads in. */
function wayIn(zone: Zone, hub: ZoneHub, name: string, out: number, tree: RouteTree) {
  const far = (p: readonly [number, number]) => Math.hypot(p[0] - hub.x, p[1] - hub.y);
  const on = new Set(zone.roads.filter((r) => r.n === name).flatMap((r) => r.p));
  const found = [...on]
    .filter((i) => {
      const p = zone.nodes[i]!;
      const next = tree.next[i]!;
      if (far(p) > WAY_IN || Math.cos(Math.atan2(p[1] - hub.y, p[0] - hub.x) - out) < 0.95) return false;
      return next >= 0 && tree.cost[i] === tree.dist[i] && far(zone.nodes[next]!) < far(p);
    })
    .sort((a, b) => far(zone.nodes[b]!) - far(zone.nodes[a]!))[0];
  if (found === undefined) throw new Error(`No way in along ${name}`);
  return zone.nodes[found]!;
}

const round = (v: number) => Math.round(v * 10) / 10;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function everyMetre(pts: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  let next = 0;
  let done = 0;
  for (let i = 1; i < pts.length; i++) {
    const [[ax, ay], [bx, by]] = [pts[i - 1]!, pts[i]!];
    const len = Math.hypot(bx - ax, by - ay);
    for (; next <= done + len; next++) {
      const t = len ? (next - done) / len : 0;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
    done += len;
  }
  return out;
}
