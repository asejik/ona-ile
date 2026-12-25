import { describe, expect, it } from 'vitest';
import { KEKE } from '../../src/sim/vehicle';
import { CHALLENGES } from '../../src/story/content';
import { placeChallenges } from '../../src/world/challenges';
import { Obstacles } from '../../src/world/collision';
import { FLY_CLEAR, FLY_DECK, FLY_LOW, Flyovers, LevelTracker } from '../../src/world/flyovers';
import { RoadNetwork } from '../../src/world/roads';
import { routeFrom, routeTree } from '../../src/world/routing';
import { buildSpots } from '../../src/world/spots';
import { Terrain } from '../../src/world/terrain';
import { placeWorkshop } from '../../src/world/workshop';
import { realZone } from './fixtures';

// R3b: the flyovers' decks stand on ramps and pillars a level above the ground: the Post Office's, and the one at
// the Unity Roundabout (Challenge), which OSM doesn't have and the overrides' `flyovers` add.
type Pt = [number, number];
const zone = realZone();
const fly = new Flyovers(zone);
const terrain = new Terrain(zone.terrain);
terrain.setFlyovers(fly);
const roads = new RoadNetwork(zone);
const ground = new Obstacles({ roundabouts: [] }, fly.ground);
const deck = new Obstacles({ roundabouts: [] }, fly.deck);
const flyRoads = fly.list.map((f) => f.road);
const groundRoads = zone.roads.map((_, i) => i).filter((i) => !flyRoads.includes(i));
const line = (i: number): Pt[] => zone.roads[i]!.p.map((n) => [zone.nodes[n]![0], zone.nodes[n]![1]]);

/** Within 10 m of a deck's bounding box. */
const nearDeck = (x: number, y: number) =>
  fly.list.some(({ box: [x0, y0, x1, y1] }) => x > x0 - 10 && x < x1 + 10 && y > y0 - 10 && y < y1 + 10);

/** Distance from (x, y) to road i's centre line. */
function lineDistTo(i: number, x: number, y: number): number {
  return Math.min(...along(i, 0.5).map(([px, py]) => Math.hypot(px - x, py - y)));
}

/** Points along road i every `step` metres, moved `off` metres to the left of its direction. */
function along(i: number, step = 1, off = 0): Pt[] {
  const pts = line(i);
  const out: Pt[] = [];
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1]!;
    const [bx, by] = pts[k]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;
    const [nx, ny] = [-(by - ay) / len, (bx - ax) / len];
    for (let s = 0; s < len; s += step) {
      out.push([ax + ((bx - ax) * s) / len + nx * off, ay + ((by - ay) * s) / len + ny * off]);
    }
  }
  return out;
}

const POST_OFFICE = 'Post Office Roundabout';
const UNITY = 'Ajase Ipo Road / Unity Road Roundabout';
const OVER = [POST_OFFICE, UNITY];
/** The decks over a roundabout. */
const decksOver = (name: string) => {
  const rb = zone.roundabouts.find((b) => b.name === name)!;
  return fly.list.filter((f) => f.pts.some(([x, y]) => Math.hypot(x - rb.x, y - rb.y) < rb.r));
};

describe('the flyovers', () => {
  it.each(OVER)('are the two halves of Murtala Muhammad Way over the %s', (name) => {
    expect(fly.list).toHaveLength(2 * OVER.length);
    expect(decksOver(name)).toHaveLength(2);
    for (const f of decksOver(name)) {
      const r = zone.roads[f.road]!;
      expect(r.n).toBe('Murtala Muhammad Way');
      expect(r.br).toBe(1);
      expect(r.ow).toBe(1);
      const rb = zone.roundabouts.find((b) => b.name === name)!;
      const over = f.pts.findIndex(([x, y]) => Math.hypot(x - rb.x, y - rb.y) < rb.r);
      expect(over).toBeGreaterThan(0);
      expect(f.rise[over]!).toBeGreaterThanOrEqual(5);
    }
  });

  it('rises from the road at both ends on smooth ramps no steeper than 7.5%', () => {
    for (const f of fly.list) {
      expect(f.rise[0]).toBe(0);
      expect(f.rise[f.rise.length - 1]).toBe(0);
      expect(Math.max(...f.rise)).toBeCloseTo(5.5, 1);
      let last = 0;
      for (let k = 1; k < f.pts.length; k++) {
        const grade = (f.rise[k]! - f.rise[k - 1]!) / (f.along[k]! - f.along[k - 1]!);
        expect(Math.abs(grade)).toBeLessThan(0.075);
        // No kinks: the grade changes a little at a time.
        expect(Math.abs(grade - last)).toBeLessThan(0.02);
        last = grade;
      }
    }
  });

  it('carries its road on the deck: level 1 is the ground plus the rise, without steps', () => {
    for (const f of fly.list) {
      let prev = NaN;
      f.pts.forEach(([x, y], k) => {
        const h = terrain.heightAt(x, y, 1);
        expect(h - terrain.groundAt(x, y)).toBeCloseTo(Math.max(f.rise[k]!, fly.riseAt(x, y)), 5);
        if (!Number.isNaN(prev)) expect(Math.abs(h - prev)).toBeLessThan(0.2);
        prev = h;
      });
    }
  });

  it('leaves the roads below on the ground, with room under the deck', () => {
    for (const i of groundRoads) {
      for (const [x, y] of along(i, 2)) {
        const r = fly.riseAt(x, y);
        // Either beside the ramps (on their shared foot at most) or under the deck with headroom.
        expect(
          r < FLY_LOW || r - FLY_DECK >= 3,
          `road ${i} at ${x.toFixed(0)},${y.toFixed(0)}: rise ${r}`,
        ).toBe(true);
        if (r >= FLY_LOW) expect(terrain.heightAt(x, y)).toBe(terrain.groundAt(x, y));
      }
    }
  });

  it('keeps the ramps and pillars off every road below', () => {
    for (const i of groundRoads) {
      const r = zone.roads[i]!;
      for (const off of [0, r.w / 4, -r.w / 4]) {
        // Only the flyovers' own ramps and pillars are in `ground`: points far from them can't touch them.
        for (const [x, y] of along(i, 1, off).filter(([x, y]) => nearDeck(x, y))) {
          expect(ground.collide(x, y, KEKE.radius).hit, `road ${i} at ${x.toFixed(1)},${y.toFixed(1)}`).toBe(
            false,
          );
        }
      }
    }
    expect(fly.pillars.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the parapets off its own road', () => {
    for (const i of flyRoads) {
      const r = zone.roads[i]!;
      for (const off of [0, r.w / 2 - KEKE.radius, -(r.w / 2 - KEKE.radius)]) {
        for (const [x, y] of along(i, 1, off)) {
          expect(deck.collide(x, y, KEKE.radius).hit, `at ${x.toFixed(1)},${y.toFixed(1)}`).toBe(false);
        }
      }
    }
    expect(fly.parapets.length).toBeGreaterThanOrEqual(2);
  });

  it('takes a keke driving up a ramp onto the deck, and back down at the far end', () => {
    for (const f of fly.list) {
      const lv = new LevelTracker(fly);
      const seen: number[] = [];
      f.pts.forEach(([x, y], k) => {
        const level = lv.update(x, y);
        if (f.rise[k]! >= FLY_LOW) expect(level).toBe(1);
        if (seen[seen.length - 1] !== level) seen.push(level);
      });
      expect(seen).toEqual([0, 1, 0]);
    }
  });

  it('keeps a keke on the roads below on the ground, under the deck too', () => {
    const rb = zone.roads.findIndex(
      (r) => r.rb && line(zone.roads.indexOf(r)).some(([x, y]) => fly.riseAt(x, y) > 4),
    );
    expect(rb).toBeGreaterThanOrEqual(0);
    for (const i of groundRoads) {
      const lv = new LevelTracker(fly);
      for (const [x, y] of along(i, 1)) expect(lv.update(x, y)).toBe(0);
    }
  });

  it('puts the deck a level up for traffic, road names and routes', () => {
    for (const s of roads.segments) {
      const r = zone.roads[s.road]!;
      if (!r.rise) expect(s.lift).toBe(0);
    }
    expect(roads.segments.some((s) => s.lift === 1)).toBe(true);
    for (const f of fly.list) {
      const k = f.rise.indexOf(Math.max(...f.rise));
      const [x, y] = f.pts[k]!;
      expect(roads.roadNameAt(x, y, 1)).toBe('Murtala Muhammad Way');
      const hit = roads.nearest(x, y, 1);
      expect(roads.segments[hit.seg]!.road).toBe(f.road);
      const below = roads.nearest(x, y, 0);
      if (below.seg >= 0) expect(roads.segments[below.seg]!.lift).toBe(0);
    }
  });

  it('connects to the road network both ways, so a route can use it', () => {
    for (const f of fly.list) {
      const r = zone.roads[f.road]!;
      expect(roads.mainNodes).toContain(r.p[0]);
      expect(roads.mainNodes).toContain(r.p[r.p.length - 1]);
      // A route to the far end from the near end goes over the deck.
      const tree = routeTree(roads, r.p[r.p.length - 1]!);
      const [x, y] = zone.nodes[r.p[0]!]!;
      const route = routeFrom(tree, roads, zone.nodes, x, y, 0);
      expect(route.len).toBeLessThan(f.along[f.along.length - 1]! * 1.2);
    }
  });

  it('has no junctions or potholes up on the deck', () => {
    for (const f of fly.list) {
      // No road joins the deck: every node up off the ground has just the road's own two neighbours.
      const r = zone.roads[f.road]!;
      r.p.forEach((n, k) => {
        if (r.rise![k]! >= FLY_LOW) expect(roads.adjacency[n]!.length).toBe(2);
      });
    }
    // Under the decks there are only the two roundabouts' junctions, on the ground.
    const under = zone.junctions.filter((j) => fly.riseAt(j.x, j.y) >= FLY_LOW);
    const rbs = OVER.map((name) => zone.roundabouts.findIndex((b) => b.name === name));
    expect(under.map((j) => j.rb).sort()).toEqual(rbs.sort());
    for (const [x, y] of zone.potholes) {
      for (const i of flyRoads) {
        if (fly.riseAt(x, y) >= FLY_LOW) expect(lineDistTo(i, x, y)).toBeGreaterThan(zone.roads[i]!.w / 2);
      }
    }
  });

  it('takes Murtala Muhammad Way over the Unity Roundabout, from Challenge to Offa Garage and back', () => {
    // One half each way: a trip straight on, from Murtala Muhammad Way near Challenge to Ajase Ipo Road towards
    // Offa Garage or the other way, goes over the deck and never touches the roundabout.
    const ends: [Pt, Pt][] = [
      [
        [253.3, -186.3],
        [188.4, -751.9],
      ],
      [
        [209.8, -767],
        [265.1, -195],
      ],
    ];
    const ring = new Set(zone.roads.filter((r) => r.rb).flatMap((r) => r.p));
    for (const [from, to] of ends) {
      const node = (p: Pt) => zone.nodes.findIndex(([x, y]) => Math.hypot(x - p[0], y - p[1]) < 0.2);
      expect(node(from)).toBeGreaterThanOrEqual(0);
      const tree = routeTree(roads, node(to));
      const route = routeFrom(tree, roads, zone.nodes, from[0], from[1], 0);
      const high = route.pts.filter(([x, y]) => fly.riseAt(x, y) > 5);
      expect(high.length).toBeGreaterThan(3);
      for (const n of ring) {
        const [x, y] = zone.nodes[n]!;
        for (const [px, py] of route.pts) expect(Math.hypot(px - x, py - y)).toBeGreaterThan(0.1);
      }
      expect(route.len).toBeLessThan(620);
    }
  });

  it('has no pickup, workshop or challenge stop under or on the deck', () => {
    const spots = buildSpots(zone, roads);
    const stops = [
      ...spots,
      placeWorkshop(zone, roads, spots)!,
      ...placeChallenges(zone, roads, CHALLENGES, spots).flatMap((c) => [c.start, c.finish]),
    ];
    expect(stops.length).toBeGreaterThan(10);
    for (const s of stops) {
      expect(fly.riseAt(s.stopX, s.stopY)).toBeLessThan(FLY_LOW);
      expect(fly.riseAt(s.kerbX, s.kerbY)).toBeLessThan(FLY_LOW);
    }
  });

  it('stands its pillars where a keke fits under the deck', () => {
    for (const { p } of fly.pillars) expect(fly.riseAt(p[0], p[1])).toBeGreaterThanOrEqual(FLY_CLEAR);
  });
});
