import { describe, expect, it } from 'vitest';
import { QUALITY } from '../../src/platform/settings';
import { BUMPS_MAX, POLES_MAX } from '../../src/render/street';
import { BUMP_GENTLE, BUMP_H, BUMP_TRAFFIC_V, SpeedBumps, bumpHit, placeBumps } from '../../src/sim/bumps';
import { stepTraffic, type Npc } from '../../src/sim/traffic';
import { Obstacles } from '../../src/world/collision';
import { Flyovers } from '../../src/world/flyovers';
import { furnishTile } from '../../src/world/furnish';
import { planPoles } from '../../src/world/poles';
import { roundaboutIslands } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { buildSpots } from '../../src/world/spots';
import { realTiles, realZone } from './fixtures';

// REAL-2 (M5d): electricity poles and speed bumps, at made-up places that are always the same.
const zone = realZone();
const roads = new RoadNetwork(zone);
const fly = new Flyovers(zone);
const solid = new Obstacles(zone);
const islands = roundaboutIslands(zone);
const tiles = realTiles();
const plan = planPoles(zone, roads, 250);
const all = [...tiles.keys()].map((k) => {
  const [c, r] = k.split(',').map(Number) as [number, number];
  return furnishTile(
    {
      zone,
      roads,
      islands,
      fly,
      solid,
      size: 250,
      poles: (cc, rr) => plan.get(`${cc},${rr}`) ?? [],
      area: (cc, rr) => tiles.get(`${cc},${rr}`),
    },
    tiles.get(k)!,
    c,
    r,
  );
});
const poles = all.flatMap((f) => f.poles);
const stops = buildSpots(zone, roads).map((s) => ({ x: s.stopX, y: s.stopY }));
const list = placeBumps(zone, roads, stops);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const densest = (l: readonly { x: number; y: number }[], r: number) =>
  Math.max(...l.map((a) => l.filter((b) => dist(a, b) < r).length));

describe('electricity poles (REAL-2)', () => {
  it('stand beside the bigger roads, clear of every road, wall and flyover', () => {
    expect(poles.length).toBeGreaterThan(80);
    for (const p of poles) {
      expect(roads.nearest(p.x, p.y).dist).toBeGreaterThan(1.7);
      expect(solid.collide(p.x, p.y, 0.45).hit).toBe(false);
      expect(fly.over(p.x, p.y, 3)).toBe(false);
    }
  });

  it('keep apart from kiosks, stalls, sellers and sign posts', () => {
    const others = all.flatMap((f) => [
      ...f.stalls,
      ...f.sellers,
      ...f.posts,
      ...f.kiosks.map(({ poly: k }) => ({ x: (k[0]! + k[4]!) / 2, y: (k[1]! + k[5]!) / 2 })),
    ]);
    for (const p of poles) expect(Math.min(...others.map((o) => dist(p, o)))).toBeGreaterThan(0.6);
  });

  it('carry wires to the next one along, most of them, and never far', () => {
    const standing = new Set(poles);
    const spans = poles.filter((p) => p.next && standing.has(p.next));
    expect(spans.length / poles.length).toBeGreaterThan(0.4);
    for (const p of spans) expect(dist(p, p.next!)).toBeLessThan(45);
  });

  it('fit in the room kept for drawing them', () => {
    const { fogFar } = QUALITY.high;
    expect(densest(poles, fogFar)).toBeLessThan(POLES_MAX);
    // Bumps are set for whole tiles, which reach further than the haze.
    expect(densest(list, fogFar + 350)).toBeLessThan(BUMPS_MAX);
  });
});

describe('speed bumps (REAL-2)', () => {
  it('lie across the smaller streets, away from junctions and stops, the same every time', () => {
    expect(list.length).toBeGreaterThan(15);
    expect(placeBumps(zone, roads, stops)).toEqual(list);
    const junctions = zone.nodes.filter((_, i) => roads.adjacency[i]!.length > 2).map(([x, y]) => ({ x, y }));
    for (const b of list) {
      expect(roads.nearest(b.x, b.y, 0).dist).toBeCloseTo(-b.hw, 1);
      for (const s of stops) expect(dist(b, s)).toBeGreaterThan(13);
      expect(Math.min(...junctions.map((j) => dist(b, j)))).toBeGreaterThan(6);
    }
  });

  it('cost nothing slowly, and slow and jolt the keke at speed', () => {
    expect(bumpHit(BUMP_GENTLE)).toBeNull();
    const [slow, fast] = [bumpHit(7)!, bumpHit(15)!];
    expect(slow.slow).toBeLessThan(1);
    expect(fast.slow).toBeLessThan(slow.slow);
    expect(fast.jolt).toBeGreaterThan(slow.jolt);
    expect(slow.wear).toBe(0);
  });

  it('count once, however the keke crosses, and not beside the road', () => {
    const bumps = new SpeedBumps([{ x: 0, y: 0, h: 0, hw: 3 }]);
    let hits = 0;
    for (let x = -10; x < 10; x += 0.4) if (bumps.crossed(x, 1, x + 0.4, 1)) hits++;
    expect(hits).toBe(1);
    expect(bumps.crossed(-0.2, 5, 0.2, 5)).toBeNull();
    expect(bumps.rise(0, 1)).toBeCloseTo(BUMP_H);
    expect(bumps.rise(2, 1)).toBe(0);
  });

  it('make traffic slow down for them, and speed up after', () => {
    const [a, b] = [0, 1];
    const straight = {
      ...zone,
      nodes: [
        [0, 0],
        [200, 0],
      ] as [number, number][],
      roads: [{ n: '', w: 6, p: [a, b] }],
    };
    const road = new RoadNetwork(straight);
    const bumps = new SpeedBumps([{ x: 100, y: 0, h: 0, hw: 3 }]);
    const car = {
      kind: 'car',
      a,
      b,
      t: 5,
      len: 200,
      w: 6,
      level: 0,
      x: 5,
      y: -1.5,
      h: 0,
      v: 9,
      vmax: 9,
      ghost: 0,
      stuck: 0,
      r: 1,
      reach: 1,
      colour: 0,
    } as unknown as Npc;
    let over = Infinity;
    let after = 0;
    for (let i = 0; i < 900 && car.x < 170; i++) {
      stepTraffic([car], road, straight.nodes, { x: 1e5, y: 1e5 }, [], 1 / 30, () => 0.5, [], bumps);
      if (Math.abs(car.x - 100) < 0.6) over = Math.min(over, car.v);
      if (car.x > 130) after = Math.max(after, car.v);
    }
    expect(over).toBeLessThan(BUMP_TRAFFIC_V + 0.6);
    expect(after).toBeGreaterThan(8);
  });
});
