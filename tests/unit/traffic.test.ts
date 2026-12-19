import { describe, expect, it } from 'vitest';
import {
  createTraffic,
  keepTrafficNear,
  pushOutOfTraffic,
  stepTraffic,
  TrafficRing,
  type Npc,
} from '../../src/sim/traffic';
import {
  CYCLE_S,
  WARDEN_MAX_R,
  GO_S,
  createWardens,
  nearestWarden,
  phaseAt,
  secondsLeft,
  stepWardens,
} from '../../src/sim/wardens';
import { roundaboutIslands, seededRandom } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { realZone, tinyZone } from './fixtures';

describe('wardens (CORE-2)', () => {
  it('shows GO for 9 s, then STOP for 6 s, on a 15 s cycle', () => {
    expect(phaseAt(0)).toBe('go');
    expect(phaseAt(GO_S - 0.01)).toBe('go');
    expect(phaseAt(GO_S)).toBe('stop');
    expect(phaseAt(CYCLE_S - 0.01)).toBe('stop');
    expect(phaseAt(CYCLE_S)).toBe('go');
  });

  it('stands at the three small roundabouts of the real zone nearest the centre, with names', () => {
    const wardens = createWardens(roundaboutIslands(realZone()));
    expect(wardens.map((w) => w.name)).toEqual(['Officer Biodun', 'Officer Kemi', 'Officer Musa']);
    expect(wardens.every((w) => w.r < WARDEN_MAX_R)).toBe(true);
  });

  it('reports a signal change once, and counts down', () => {
    const [w] = createWardens([{ x: 0, y: 0, r: 12 }]);
    expect(secondsLeft(w!)).toBe(9);
    expect(stepWardens([w!], 8.5)).toEqual([]);
    expect(stepWardens([w!], 1)).toEqual([w]);
    expect(w!.phase).toBe('stop');
    expect(secondsLeft(w!)).toBe(6);
  });

  it('finds the nearest warden', () => {
    const ws = createWardens([
      { x: 0, y: 0, r: 12 },
      { x: 100, y: 0, r: 12 },
    ]);
    expect(nearestWarden(ws, 90, 0)!.warden).toBe(ws[1]);
    expect(nearestWarden([], 0, 0)).toBeNull();
  });
});

describe('traffic', () => {
  const zone = realZone();
  const roads = new RoadNetwork(zone);

  it('spawns the requested number of vehicles on the main network, deterministically', () => {
    const a = createTraffic(roads, zone.nodes, seededRandom(1), 16);
    const b = createTraffic(roads, zone.nodes, seededRandom(1), 16);
    expect(a).toHaveLength(16);
    expect(a).toEqual(b);
    const main = new Set(roads.mainNodes);
    expect(a.every((n) => main.has(n.a))).toBe(true);
  });

  it('drives along roads and stays near them over a minute', () => {
    const npcs = createTraffic(roads, zone.nodes, seededRandom(2), 12);
    const rand = seededRandom(3);
    const start = npcs.map((n) => ({ x: n.x, y: n.y }));
    for (let i = 0; i < 60 * 30; i++)
      stepTraffic(npcs, roads, zone.nodes, { x: 1e6, y: 1e6 }, [], 1 / 30, rand);
    const moved = npcs.filter((n, i) => Math.hypot(n.x - start[i]!.x, n.y - start[i]!.y) > 20);
    expect(moved.length).toBeGreaterThan(npcs.length / 2);
    for (const n of npcs) expect(roads.nearest(n.x, n.y).dist).toBeLessThan(3);
  });

  it('keeps to the right of the direction of travel', () => {
    const tiny = tinyZone();
    const tinyRoads = new RoadNetwork(tiny);
    const n: Npc = {
      kind: 'car',
      colour: 0,
      a: 0,
      b: 1,
      len: 50,
      w: 10,
      t: 10,
      v: 5,
      vmax: 5,
      r: 2,
      x: -40,
      y: 0,
      h: 0,
      stuck: 0,
      ghost: 0,
      level: 0,
    };
    for (let i = 0; i < 30; i++)
      stepTraffic([n], tinyRoads, tiny.nodes, { x: 1e6, y: 1e6 }, [], 1 / 30, () => 0.5);
    // Heading east (+x), right-hand side is south (negative y).
    expect(n.y).toBeLessThan(-1.5);
  });

  it('stops for the player directly ahead', () => {
    const tiny = tinyZone();
    const tinyRoads = new RoadNetwork(tiny);
    const n: Npc = {
      kind: 'car',
      colour: 0,
      a: 0,
      b: 1,
      len: 50,
      w: 10,
      t: 10,
      v: 8,
      vmax: 8,
      r: 2,
      x: -40,
      y: -2.5,
      h: 0,
      stuck: 0,
      ghost: 0,
      level: 0,
    };
    for (let i = 0; i < 30; i++)
      stepTraffic([n], tinyRoads, tiny.nodes, { x: n.x + 5, y: n.y }, [], 1 / 30, () => 0.5);
    expect(n.v).toBe(0);
  });

  it('stops before a warden showing STOP, and moves on GO', () => {
    const tiny = tinyZone();
    const tinyRoads = new RoadNetwork(tiny);
    const make = (): Npc => ({
      kind: 'car',
      colour: 0,
      a: 0,
      b: 1,
      len: 50,
      w: 10,
      // About 12 m before the warden: inside the 8–20 m zone where cars wait for STOP.
      t: 28,
      v: 8,
      vmax: 8,
      r: 2,
      x: -22,
      y: -2.5,
      h: 0,
      stuck: 0,
      ghost: 0,
      level: 0,
    });
    const [stop] = createWardens([{ x: -10, y: 0, r: 5 }]);
    stop!.t = GO_S;
    stop!.phase = 'stop';
    const n = make();
    stepTraffic([n], tinyRoads, tiny.nodes, { x: 1e6, y: 1e6 }, [stop!], 1, () => 0.5);
    expect(n.v).toBe(0);
    const go = { ...stop!, phase: 'go' as const };
    const m = make();
    stepTraffic([m], tinyRoads, tiny.nodes, { x: 1e6, y: 1e6 }, [go], 0.2, () => 0.5);
    expect(m.v).toBeGreaterThan(7);
  });
});

describe('pushOutOfTraffic', () => {
  it('pushes the keke out of a car and reports the impact', () => {
    const car = { x: 0, y: 0, r: 2, v: 4, level: 0 } as Npc;
    const pos = { x: 1, y: 0 };
    expect(pushOutOfTraffic(pos, 1.15, 6, [car])).toBe(8);
    expect(pos.x).toBeCloseTo(3.15);
  });

  it('does nothing when clear', () => {
    const pos = { x: 10, y: 0 };
    expect(pushOutOfTraffic(pos, 1.15, 6, [{ x: 0, y: 0, r: 2, v: 0 } as Npc])).toBe(0);
    expect(pos.x).toBe(10);
  });
});

describe('props', () => {
  it('gives the same random sequence for the same seed', () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('kiosks and trees', () => {
  it('places kiosks beside the big roads, never on them, the same way every time', async () => {
    // Map C1: each spot is seeded by its road segment, not by a running sequence, so no seed is passed.
    const { placeKiosks } = await import('../../src/world/props');
    const zone = realZone();
    const roads = new RoadNetwork(zone);
    const a = placeKiosks(roads, () => false);
    const b = placeKiosks(roads, () => false);
    expect(a.length).toBeGreaterThan(20);
    expect(a).toEqual(b);
    for (const k of a) {
      const cx = (k.poly[0]! + k.poly[4]!) / 2;
      const cy = (k.poly[1]! + k.poly[5]!) / 2;
      expect(roads.nearest(cx, cy).dist).toBeGreaterThanOrEqual(1.2);
    }
  });

  it('keeps trees off the roads', async () => {
    const { placeTrees } = await import('../../src/world/props');
    const zone = realZone();
    const roads = new RoadNetwork(zone);
    const trees = placeTrees(zone, roads, () => false, seededRandom(6), 200);
    expect(trees).toHaveLength(200);
    for (const t of trees) expect(roads.nearest(t.x, t.y).dist).toBeGreaterThanOrEqual(2.8);
  });
});

describe('traffic kept near the keke (Map C2b)', () => {
  const zone = realZone();
  const roads = new RoadNetwork(zone);
  const ring = new TrafficRing(zone.nodes, roads, 300, 500);
  const far = (npcs: Npc[], x: number, y: number) =>
    Math.max(...npcs.map((n) => Math.hypot(n.x - x, n.y - y)));

  it('starts around the keke, on the connected network', () => {
    const npcs = createTraffic(roads, zone.nodes, seededRandom(1), 16, { ring, x: 0, y: 0 });
    expect(npcs).toHaveLength(16);
    expect(far(npcs, 0, 0)).toBeLessThanOrEqual(500);
    const main = new Set(roads.mainNodes);
    for (const n of npcs) expect(main.has(n.a)).toBe(true);
  });

  it('brings vehicles left behind back between the near and far edges, keeping their look', () => {
    const rand = seededRandom(2);
    const npcs = createTraffic(roads, zone.nodes, rand, 16, { ring, x: 0, y: 0 });
    const looks = npcs.map((n) => [n.kind, n.colour]);
    // The keke has moved 1.2 km east: everything is now out of reach and comes back around it.
    const keke = { x: 1200, y: 0 };
    keepTrafficNear(npcs, ring, roads, zone.nodes, keke, rand);
    for (const n of npcs) {
      const d = Math.hypot(n.x - keke.x, n.y - keke.y);
      expect(d).toBeGreaterThanOrEqual(300);
      expect(d).toBeLessThanOrEqual(500);
    }
    expect(npcs.map((n) => [n.kind, n.colour])).toEqual(looks);
  });

  it('leaves vehicles alone while they are in reach', () => {
    const npcs = createTraffic(roads, zone.nodes, seededRandom(3), 16, { ring, x: 0, y: 0 });
    const before = JSON.stringify(npcs);
    keepTrafficNear(npcs, ring, roads, zone.nodes, { x: 0, y: 0 }, seededRandom(4));
    expect(JSON.stringify(npcs)).toBe(before);
  });
});
