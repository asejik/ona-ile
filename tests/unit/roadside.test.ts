import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { Sight } from '../../src/render/sight';
import { STALLS_MAX } from '../../src/render/stalls';
import { STANDING_MAX } from '../../src/render/people';
import { QUALITY } from '../../src/platform/settings';
import { PERSON_CLEAR, stepPeople, type PeopleWorld } from '../../src/sim/people';
import { createHawkers, createWaiting, standAt, stepHawkers } from '../../src/sim/standing';
import { createWardens, stepWardens } from '../../src/sim/wardens';
import { Obstacles } from '../../src/world/collision';
import { Flyovers } from '../../src/world/flyovers';
import { furnishTile, type Furnished } from '../../src/world/furnish';
import { roundaboutIslands, seededRandom } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { buildSpots } from '../../src/world/spots';
import type { ZoneArea } from '../../src/world/zone';
import { realTiles, realZone } from './fixtures';

// REAL-2 (M5c): traders, sellers, people waiting at the stops and hawkers at the wardens.
const zone = realZone();
const roads = new RoadNetwork(zone);
const fly = new Flyovers(zone);
const solid = new Obstacles(zone);
const islands = roundaboutIslands(zone);
const tiles: Map<string, ZoneArea> = realTiles();
const furnish = (k: string): Furnished => {
  const [c, r] = k.split(',').map(Number) as [number, number];
  const area = (cc: number, rr: number) => tiles.get(`${cc},${rr}`);
  return furnishTile({ zone, roads, islands, fly, solid, size: 250, area }, tiles.get(k)!, c, r);
};
const all = [...tiles.keys()].map(furnish);
const stalls = all.flatMap((f) => f.stalls);
const sellers = all.flatMap((f) => f.sellers);
const world: PeopleWorld = { roads, nodes: zone.nodes, blocked: (x, y) => solid.collide(x, y, 0.3).hit };
const DT = 1 / 30;
const FAR = { x: 1e6, y: 1e6, h: 0, v: 0 };

/** The most of `list` within `r` metres of any of them. */
const densest = (list: readonly { x: number; y: number }[], r: number) =>
  Math.max(...list.map((a) => list.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < r).length));

describe('traders (REAL-2)', () => {
  it('sell along the busier roads, off the road, out of the walls and apart from each other', () => {
    expect(stalls.length).toBeGreaterThan(60);
    expect(stalls.some((s) => s.shed)).toBe(true);
    for (const s of stalls) {
      expect(roads.nearest(s.x, s.y).dist).toBeGreaterThan(2.4);
      expect(solid.collide(s.x, s.y, 1).hit).toBe(false);
      expect(fly.over(s.x, s.y, 1)).toBe(false);
      // The table faces its road.
      expect(roads.nearest(s.x + 2.5 * Math.cos(s.h), s.y + 2.5 * Math.sin(s.h)).dist).toBeLessThan(0.6);
      expect(stalls.filter((o) => Math.hypot(o.x - s.x, o.y - s.y) < 3.9)).toHaveLength(1);
    }
    const kiosks = all.flatMap((f) => f.kiosks.map((k) => k.poly));
    for (const p of kiosks) {
      const [x, y] = [(p[0]! + p[4]!) / 2, (p[1]! + p[5]!) / 2];
      expect(stalls.every((s) => Math.hypot(s.x - x, s.y - y) > 2.5)).toBe(true);
    }
  });

  it('have a seller each, and most kiosks one too, none of them in the road or a wall', () => {
    const kiosks = all.reduce((n, f) => n + f.kiosks.length, 0);
    expect(sellers.length).toBeGreaterThan(stalls.length + kiosks * 0.5);
    for (const s of sellers) {
      expect(roads.nearest(s.x, s.y).dist).toBeGreaterThan(0.9);
      expect(solid.collide(s.x, s.y, 0.3).hit).toBe(false);
    }
  });

  it('fit in the room kept for drawing them, in the busiest part of the city', () => {
    const { fogFar } = QUALITY.high;
    for (const shed of [true, false])
      expect(
        densest(
          stalls.filter((s) => s.shed === shed),
          fogFar,
        ),
      ).toBeLessThan(STALLS_MAX);
    expect(densest(sellers, fogFar)).toBeLessThan(STANDING_MAX - 40);
  });

  it('step back from the keke and return to their place', () => {
    const p = standAt(sellers[0]!);
    const { x, y } = p;
    const keke = { x: x - 20, y, h: 0, v: 9 };
    for (let i = 0; i < 5 / DT; i++) {
      keke.x += keke.v * DT;
      stepPeople([p], world, keke, [], DT, () => 0.5);
      expect(Math.hypot(p.x - keke.x, p.y - keke.y)).toBeGreaterThan(PERSON_CLEAR - 0.01);
    }
    for (let i = 0; i < 5 / DT; i++) stepPeople([p], world, FAR, [], DT, () => 0.5);
    expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(0.3);
    expect(Math.cos(p.h - sellers[0]!.h)).toBeGreaterThan(0.95);
  });
});

describe('people waiting at the stops (REAL-2)', () => {
  it('stand on the kerb beside most stops, clear of the paying passenger', () => {
    const spots = buildSpots(zone, roads);
    const waiting = createWaiting(spots, world, seededRandom(1));
    const at = (s: (typeof spots)[number]) =>
      waiting.filter((p) => Math.hypot(p.x - s.kerbX, p.y - s.kerbY) < 5).length;
    expect(spots.filter((s) => at(s) > 0).length / spots.length).toBeGreaterThan(0.8);
    for (const p of waiting) {
      expect(roads.nearest(p.x, p.y).dist).toBeGreaterThan(0.4);
      for (const s of spots) expect(Math.hypot(p.x - s.kerbX, p.y - s.kerbY)).toBeGreaterThan(1.5);
    }
  });
});

describe('hawkers (REAL-2)', () => {
  it('walk the kerb while the warden holds the traffic, and stay out of the road', () => {
    const rand = seededRandom(3);
    const wardens = createWardens(islands);
    const hawkers = createHawkers(wardens, world, 4, rand);
    expect(hawkers.length).toBeGreaterThanOrEqual(8);
    const walked = hawkers.map((h) => h.person.walked);
    const people = hawkers.map((h) => h.person);
    for (let i = 0; i < 60 / DT; i++) {
      stepWardens(wardens, DT);
      stepHawkers(hawkers, rand);
      stepPeople(people, world, FAR, [], DT, rand);
      for (const h of hawkers) {
        expect(roads.nearest(h.person.x, h.person.y, 0).dist).toBeGreaterThan(0);
        expect(Math.hypot(h.person.x - h.warden.x, h.person.y - h.warden.y)).toBeLessThan(h.warden.r + 50);
      }
    }
    hawkers.forEach((h, i) => expect(h.person.walked - walked[i]!).toBeGreaterThan(4));
    expect(people.every((p) => p.load)).toBe(true);
  });
});

describe('what the camera sees', () => {
  it('is what is in front of it, up to the haze, and everything close by', () => {
    // At (10, 20) on the map, looking north (Three.js -z).
    const camera = new PerspectiveCamera(60, 16 / 9);
    camera.position.set(10, 5, -20);
    camera.lookAt(10, 4, -60);
    camera.updateMatrixWorld();
    const sight = new Sight(300);
    sight.from(camera);
    expect(sight.sees(10, 220)).toBe(true);
    expect(sight.sees(100, 120)).toBe(true);
    expect(sight.sees(10, 330)).toBe(false);
    expect(sight.sees(10, -80)).toBe(false);
    expect(sight.sees(210, 60)).toBe(false);
    expect(sight.sees(10, 0)).toBe(true);
  });
});
