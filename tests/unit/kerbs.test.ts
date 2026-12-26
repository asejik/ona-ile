import { describe, expect, it } from 'vitest';
import { PHOTO_M } from '../../src/play';
import { KEKE } from '../../src/sim/vehicle';
import { CHALLENGES } from '../../src/story/content';
import { placeChallenges } from '../../src/world/challenges';
import { Obstacles } from '../../src/world/collision';
import { Flyovers } from '../../src/world/flyovers';
import { KERB_W, MEDIAN_MAX, MEDIAN_W, kerbPolygons, onDeck, stripPolygon } from '../../src/world/kerbs';
import { Channels, findBridges, riverObstacles } from '../../src/world/rivers';
import { RoadNetwork } from '../../src/world/roads';
import { buildSpots } from '../../src/world/spots';
import { startPose } from '../../src/world/start';
import { Terrain } from '../../src/world/terrain';
import { placeWorkshop } from '../../src/world/workshop';
import { realZone } from './fixtures';

// R4: medians between the halves of the dual carriageways, and low kerbs along the main roads' outer edges.
type Pt = [number, number];
const zone = realZone();
const fly = new Flyovers(zone);
const terrain = new Terrain(zone.terrain, 250, new Channels(zone.rivers));
terrain.setBridges(findBridges(zone, (x, y) => terrain.cutAt(x, y)));
terrain.setFlyovers(fly);
const roads = new RoadNetwork(zone);
// What stands in the keke's way on the ground, as in the game.
const solid = new Obstacles(zone, [...riverObstacles(zone, terrain.bridges, KEKE.radius), ...fly.ground]);
const kerbs = kerbPolygons(zone, fly);
const kerbSolid = new Obstacles({ roundabouts: [] }, kerbs.ground);
const blocked = (x: number, y: number, r: number) =>
  solid.collide(x, y, r).hit || kerbSolid.collide(x, y, r).hit;
const mainRoad = (i: number) => zone.roads[i]!.w >= 10.5 && !zone.roads[i]!.rb;

/** Points along a piece every `step` metres, ends included. */
function along([x0, y0, x1, y1]: readonly number[], step = 0.5): Pt[] {
  const n = Math.max(1, Math.ceil(Math.hypot(x1! - x0!, y1! - y0!) / step));
  return Array.from({ length: n + 1 }, (_, k): Pt => [
    x0! + ((x1! - x0!) * k) / n,
    y0! + ((y1! - y0!) * k) / n,
  ]);
}

/** Where segments a-b and c-d cross, if they do. */
function crosses(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const cr = (o: Pt, p: Pt, q: Pt) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  return cr(c, d, a) > 0 !== cr(c, d, b) > 0 && cr(a, b, c) > 0 !== cr(a, b, d) > 0;
}

describe('kerbs and medians', () => {
  it('line the main roads: kilometres of side kerb and median, some of it up on the flyover', () => {
    const length = (list: readonly (readonly number[])[]) =>
      list.reduce((s, [x0, y0, x1, y1]) => s + Math.hypot(x1! - x0!, y1! - y0!), 0);
    expect(length(zone.kerbs)).toBeGreaterThan(15_000);
    expect(length(zone.medians)).toBeGreaterThan(6_000);
    // The flyover's deck has a median between its halves, and parapets instead of side kerbs.
    expect(zone.medians.filter((m) => onDeck(m, fly)).length).toBeGreaterThan(10);
    expect(zone.kerbs.filter((k) => onDeck(k, fly))).toEqual([]);
    expect(kerbs.deck.length).toBeGreaterThan(10);
  });

  it('carry a median on without a short break where one stretch meets the next', () => {
    const ends = zone.medians.flatMap(([x0, y0, x1, y1]) => {
      const l = Math.hypot(x1 - x0, y1 - y0);
      const [ux, uy] = [(x1 - x0) / l, (y1 - y0) / l];
      return [
        { x: x0, y: y0, ux: -ux, uy: -uy },
        { x: x1, y: y1, ux, uy },
      ];
    });
    const breaks = ends.filter((a) => {
      if (ends.some((b) => b !== a && b.x === a.x && b.y === a.y)) return false;
      return ends.some((b) => {
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const ahead = (b.x - a.x) * a.ux + (b.y - a.y) * a.uy > 0.7 * d;
        return d > 0.05 && d < 4.9 && ahead && a.ux * b.ux + a.uy * b.uy < -0.8;
      });
    });
    expect(breaks).toEqual([]);
  });

  it('are solid strips of their width', () => {
    const p = stripPolygon([0, 0, 10, 0], MEDIAN_W / 2);
    const o = new Obstacles({ roundabouts: [] }, [p]);
    expect(o.collide(5, 0, 0.1).hit).toBe(true);
    expect(o.collide(5, MEDIAN_W / 2 + 0.2, 0.1).hit).toBe(false);
    expect(o.collide(5, 3, KEKE.radius).hit).toBe(false);
  });

  it('put each median inside a dual carriageway, between two opposite one-way main roads', () => {
    for (const m of zone.medians) {
      const level = onDeck(m, fly) ? 1 : 0;
      for (const [x, y] of along(m, 2)) {
        // In both halves where they overlap, or in the gap of at most MEDIAN_MAX between them.
        const hit = roads.nearest(x, y, level);
        expect(hit.dist).toBeLessThan(MEDIAN_MAX / 2 + 0.05);
        const r = roads.segments[hit.seg]!.road;
        expect(mainRoad(r) && zone.roads[r]!.ow).toBe(1);
      }
    }
  });

  it('keep the medians about the keke wide: 1.25 times, under the owner’s 1.5 times', () => {
    expect(MEDIAN_W).toBeGreaterThanOrEqual(1.4);
    expect(MEDIAN_W).toBeLessThanOrEqual(1.5 * 1.4);
  });

  it('never put a side kerb on a road', () => {
    for (const k of zone.kerbs) {
      for (const [x, y] of along(k)) expect(roads.nearest(x, y, 0).dist).toBeGreaterThan(0.05);
    }
  });

  it('open the side kerbs wherever a road joins a main road, so the keke can turn in', () => {
    let joins = 0;
    zone.roads.forEach((g, gi) => {
      if (mainRoad(gi) || g.rise) return;
      for (const end of [0, g.p.length - 1]) {
        const n = g.p[end]!;
        if (!zone.roads.some((r, ri) => mainRoad(ri) && !r.rise && r.p.includes(n))) continue;
        joins++;
        // Along the joining road's middle, from the main road out to 15 m: nothing of a kerb in the way.
        const next = g.p[end === 0 ? 1 : g.p.length - 2]!;
        const [ax, ay] = zone.nodes[n]!;
        const [bx, by] = zone.nodes[next]!;
        const len = Math.hypot(bx - ax, by - ay);
        for (let s = 0; s <= Math.min(15, len); s += 0.5) {
          const x = ax + ((bx - ax) * s) / len;
          const y = ay + ((by - ay) * s) / len;
          expect(kerbSolid.collide(x, y, KEKE.radius).hit, `${g.n || 'road ' + gi} at ${x}, ${y}`).toBe(
            false,
          );
        }
      }
    });
    expect(joins).toBeGreaterThan(50);
  });

  it('never run a median across another road on its level: it opens where a road crosses between the halves', () => {
    for (const m of zone.medians) {
      const level = onDeck(m, fly) ? 1 : 0;
      const a: Pt = [m[0], m[1]];
      const b: Pt = [m[2], m[3]];
      for (const s of roads.segments) {
        if (Math.max(s.ax, s.bx) < Math.min(a[0], b[0]) || Math.min(s.ax, s.bx) > Math.max(a[0], b[0]))
          continue;
        if (Math.max(s.ay, s.by) < Math.min(a[1], b[1]) || Math.min(s.ay, s.by) > Math.max(a[1], b[1]))
          continue;
        if (s.lift !== level || (mainRoad(s.road) && zone.roads[s.road]!.ow)) continue;
        expect(
          crosses(a, b, [s.ax, s.ay], [s.bx, s.by]),
          `median at ${a} crosses ${zone.roads[s.road]!.n}`,
        ).toBe(false);
      }
    }
  });

  it('stop a keke crossing the median or leaving the road over a side kerb', () => {
    const m = zone.medians.find((p) => !onDeck(p, fly) && Math.hypot(p[2] - p[0], p[3] - p[1]) > 6)!;
    expect(blocked((m[0] + m[2]) / 2, (m[1] + m[3]) / 2, KEKE.radius)).toBe(true);
    const k = zone.kerbs.find((p) => Math.hypot(p[2] - p[0], p[3] - p[1]) > 6)!;
    expect(blocked((k[0] + k[2]) / 2, (k[1] + k[3]) / 2, KEKE.radius)).toBe(true);
    expect(KERB_W).toBeLessThan(MEDIAN_W);
  });

  it('leave every pickup, notebook place, the workshop and every challenge reachable from the start', () => {
    const spots = buildSpots(zone, roads);
    const place = (x: number, y: number) => solid.collide(x, y, 1.2).hit;
    const workshop = placeWorkshop(zone, roads, spots, place)!;
    const challenges = placeChallenges(zone, roads, CHALLENGES, [...spots, workshop], place);
    const stops = [...spots, workshop, ...challenges.flatMap((c) => [c.start, c.finish])].map((s) => ({
      name: s.name,
      x: s.stopX,
      y: s.stopY,
    }));
    expect(stops.length).toBeGreaterThan(10);

    // Flood the ground the keke can drive on (1 m cells on and beside the roads) from where the game starts.
    const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
    const free = new Map<number, boolean>();
    const open = (i: number, j: number): boolean => {
      const k = key(i, j);
      let ok = free.get(k);
      if (ok === undefined) {
        ok = roads.nearest(i, j, 0).dist < 1.5 && !blocked(i, j, KEKE.radius);
        free.set(k, ok);
      }
      return ok;
    };
    const start = startPose(zone, roads);
    const s0: Pt = [Math.round(start.x), Math.round(start.y)];
    expect(open(...s0)).toBe(true);
    const reached = new Set<number>([key(...s0)]);
    const queue: Pt[] = [s0];
    while (queue.length) {
      const [i, j] = queue.pop()!;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const k = key(i + di, j + dj);
        if (reached.has(k) || !open(i + di, j + dj)) continue;
        reached.add(k);
        queue.push([i + di, j + dj]);
      }
    }
    const near = (x: number, y: number, r: number) => {
      for (let i = Math.floor(x - r); i <= Math.ceil(x + r); i++) {
        for (let j = Math.floor(y - r); j <= Math.ceil(y + r); j++) {
          if (Math.hypot(i - x, j - y) <= r && reached.has(key(i, j))) return true;
        }
      }
      return false;
    };
    for (const s of stops) expect(near(s.x, s.y, 1.5), `stop ${s.name} at ${s.x}, ${s.y}`).toBe(true);
    for (const n of zone.notebook) expect(near(n.x, n.y, PHOTO_M), `notebook place ${n.name}`).toBe(true);
  }, 120_000);
});
