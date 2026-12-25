import { describe, expect, it } from 'vitest';
import { QUALITY } from '../../src/platform/settings';
import {
  KINDS,
  createTraffic,
  keepTrafficNear,
  pickKind,
  pushOutOfTraffic,
  stepTraffic,
  TrafficRing,
  type Npc,
  type NpcKind,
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
      reach: 0,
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
      reach: 0,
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
      reach: 0,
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
    const car = { x: 0, y: 0, h: 0, r: 2, reach: 0, v: 4, level: 0 } as Npc;
    const pos = { x: 1, y: 0 };
    expect(pushOutOfTraffic(pos, 1.15, 6, [car])).toBe(8);
    expect(pos.x).toBeCloseTo(3.15);
  });

  it('does nothing when clear', () => {
    const pos = { x: 10, y: 0 };
    expect(
      pushOutOfTraffic(pos, 1.15, 6, [{ x: 0, y: 0, h: 0, r: 2, reach: 0, v: 0, level: 0 } as Npc]),
    ).toBe(0);
    expect(pos.x).toBe(10);
  });

  it('fits each vehicle: a bus is hit all along its length, but no wider than it is (REAL-2)', () => {
    const at = (kind: NpcKind, h = 0) =>
      ({ x: 0, y: 0, h, ...KINDS[kind], v: 0, level: 0 }) as unknown as Npc;
    const hit = (n: Npc, x: number, y: number) => pushOutOfTraffic({ x, y }, 1.15, 5, [n]) > 0;
    expect(hit(at('bus'), -4.2, 0)).toBe(true);
    expect(hit(at('bus'), 0, 2.5)).toBe(false);
    // Turned to face north, the same bus is long the other way.
    expect(hit(at('bus', Math.PI / 2), 0, -4.2)).toBe(true);
    expect(hit(at('bus', Math.PI / 2), 2.5, 0)).toBe(false);
    // An okada is thin: the keke squeezes past where a car would be hit.
    expect(hit(at('okada'), 0, 1.8)).toBe(false);
    expect(hit(at('car'), 0, 1.8)).toBe(true);
    // Pushed out sideways, not along the bus.
    const pos = { x: 1.5, y: 1 };
    pushOutOfTraffic(pos, 1.15, 5, [at('bus')]);
    expect(pos.x).toBeCloseTo(1.5);
    expect(pos.y).toBeCloseTo(KINDS.bus.r + 1.15);
  });
});

describe('a busy street (REAL-2)', () => {
  const zone = realZone();
  const roads = new RoadNetwork(zone);

  it('mixes kekes, cars, okadas and buses by their shares', () => {
    const shares = Object.values(KINDS).map((k) => k.share);
    expect(shares.reduce((a, b) => a + b)).toBeCloseTo(1);
    const count: Record<NpcKind, number> = { keke: 0, car: 0, okada: 0, bus: 0 };
    for (let i = 0; i < 1000; i++) count[pickKind(i / 1000)]++;
    for (const kind of Object.keys(KINDS) as NpcKind[])
      expect(count[kind] / 1000).toBeCloseTo(KINDS[kind].share, 1);
    const kinds = new Set(createTraffic(roads, zone.nodes, seededRandom(1), 60).map((n) => n.kind));
    expect(kinds.size).toBe(4);
  });

  it('a vehicle brought back keeps its footprint with its kind', () => {
    const ring = new TrafficRing(zone.nodes, roads, 300, 400);
    const rand = seededRandom(5);
    const npcs = createTraffic(roads, zone.nodes, rand, 30, { ring, x: 0, y: 0 });
    keepTrafficNear(npcs, ring, roads, zone.nodes, { x: 1000, y: 0 }, rand);
    for (const n of npcs) expect([n.r, n.reach]).toEqual([KINDS[n.kind].r, KINDS[n.kind].reach]);
  });

  it('comes back on the main roads ahead of a moving keke, out of sight', () => {
    const ring = new TrafficRing(zone.nodes, roads, 320, 420);
    // Driving north from south of the Post Office Roundabout, with vehicles left 200 m behind.
    const keke = { x: 341, y: -100, h: Math.PI / 2, v: 10 };
    const behind = () => {
      const npcs = createTraffic(roads, zone.nodes, seededRandom(6), 200, { ring, x: keke.x, y: keke.y });
      for (const n of npcs) Object.assign(n, { x: keke.x, y: keke.y - 200 });
      return npcs;
    };
    const moved = behind();
    keepTrafficNear(moved, ring, roads, zone.nodes, keke, seededRandom(7));
    for (const n of moved) expect(Math.hypot(n.x - keke.x, n.y - keke.y)).toBeGreaterThanOrEqual(320);
    const share = (ok: (n: Npc) => boolean) => moved.filter(ok).length / moved.length;
    expect(share((n) => n.y > keke.y)).toBeGreaterThan(0.7);
    expect(share((n) => roads.nodeWidth[n.a]! >= 8)).toBeGreaterThan(0.7);
    // Standing still the driver may turn round, so what is still near stays where it is.
    const left = behind();
    keepTrafficNear(left, ring, roads, zone.nodes, { ...keke, v: 0 }, seededRandom(7));
    expect(left).toEqual(behind());
  });

  it('stops behind whatever is in front, long or short, even at full speed', () => {
    const tiny = tinyZone();
    const tinyRoads = new RoadNetwork(tiny);
    const make = (kind: NpcKind, x: number, v: number): Npc => ({
      ...{ kind, colour: 0, a: 0, b: 1, len: 50, w: 10, t: x + 50, v, vmax: 8 },
      ...{
        r: KINDS[kind].r,
        reach: KINDS[kind].reach,
        x,
        y: -2.5,
        h: 0,
        stuck: 0,
        ghost: 0,
        level: 0 as const,
      },
    });
    const gapBehind = (kind: NpcKind) => {
      const back = make('car', -45, KINDS.car.vmax);
      back.vmax = KINDS.car.vmax;
      const front = make(kind, -20, 0);
      front.vmax = 0;
      // Under the 7 s after which a stopped vehicle slips through.
      for (let i = 0; i < 30 * 5; i++)
        stepTraffic([back, front], tinyRoads, tiny.nodes, { x: 1e6, y: 1e6 }, [], 1 / 30, () => 0.5);
      expect(back.v).toBe(0);
      return front.x - back.x - KINDS[kind].reach - KINDS[kind].r - KINDS.car.reach - KINDS.car.r;
    };
    // Room left between the bumpers, whatever is in front.
    for (const kind of ['bus', 'okada', 'car'] as const) expect(gapBehind(kind)).toBeGreaterThan(0.3);
  });

  it('keeps moving with the most traffic the game puts out, past the wardens', () => {
    const ring = new TrafficRing(zone.nodes, roads, 440, 540);
    // Around the Post Office Roundabout, for two minutes.
    const { x, y } = zone.roundabouts.find((b) => b.name === 'Post Office Roundabout')!;
    const rand = seededRandom(8);
    const npcs = createTraffic(roads, zone.nodes, rand, QUALITY.high.traffic, { ring, x, y });
    const wardens = createWardens(roundaboutIslands(zone));
    let near = 0;
    let still = 0;
    for (let i = 0; i < 30 * 120; i++) {
      stepWardens(wardens, 1 / 30);
      stepTraffic(npcs, roads, zone.nodes, { x: 1e6, y: 1e6 }, wardens, 1 / 30, rand);
      keepTrafficNear(npcs, ring, roads, zone.nodes, { x, y }, rand);
      if (i < 300 || i % 15) continue;
      const here = npcs.filter((n) => Math.hypot(n.x - x, n.y - y) < 200);
      near += here.length;
      still += here.filter((n) => n.v < 0.5).length;
    }
    expect(near).toBeGreaterThan(0);
    expect(still / near).toBeLessThan(0.15);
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
