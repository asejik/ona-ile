import { describe, expect, it } from 'vitest';
import {
  PERSON_CLEAR,
  createPeople,
  isCrossing,
  keepPeopleNear,
  stepPeople,
  type PeopleWorld,
  type Person,
} from '../../src/sim/people';
import { TrafficRing, createTraffic, stepTraffic } from '../../src/sim/traffic';
import { Obstacles } from '../../src/world/collision';
import { Flyovers } from '../../src/world/flyovers';
import { seededRandom } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { realZone, tinyZone } from './fixtures';

// REAL-2 (M5c): people on foot walk the verges, cross at gaps, and keep out of the keke's way.
const zone = realZone();
const roads = new RoadNetwork(zone);
const solid = new Obstacles(zone);
const fly = new Flyovers(zone);
const walls = new Obstacles({ roundabouts: [] }, fly.ground);
const world: PeopleWorld = {
  roads,
  nodes: zone.nodes,
  blocked: (x, y) => solid.collide(x, y, 0.3).hit || walls.collide(x, y, 0.3).hit,
};
const FAR = { x: 1e6, y: 1e6, h: 0, v: 0 };
const START = { x: 0, y: 0 };
const ring = new TrafficRing(zone.nodes, roads, 170, 300);
const DT = 1 / 30;

/** Metres from the edge of the nearest ground road, also where `nearest` finds none in its grid cell. */
const fromRoad = (p: Person) =>
  Math.min(
    ...roads.segmentsNear(p.x - 20, p.y - 20, p.x + 20, p.y + 20).map((i) => {
      const s = roads.segments[i]!;
      if (s.lift) return Infinity;
      const [ex, ey] = [s.bx - s.ax, s.by - s.ay];
      const t = Math.max(0, Math.min(1, ((p.x - s.ax) * ex + (p.y - s.ay) * ey) / (ex * ex + ey * ey)));
      return Math.hypot(p.x - s.ax - t * ex, p.y - s.ay - t * ey) - s.hw;
    }),
  );

describe('people on foot (REAL-2)', () => {
  it('start on the verges around the keke, the same every time', () => {
    const a = createPeople(world, ring, START, 60, seededRandom(3));
    const b = createPeople(world, ring, START, 60, seededRandom(3));
    expect(a.length).toBeGreaterThan(55);
    expect(a).toEqual(b);
    for (const p of a) {
      expect(Math.hypot(p.x, p.y)).toBeLessThan(400);
      expect(world.blocked(p.x, p.y)).toBe(false);
    }
  });

  it('walk along the roads, never up on a deck, and stay out of the road unless they cross it', () => {
    const rand = seededRandom(5);
    const people = createPeople(world, ring, START, 80, rand);
    const from = people.map((p) => [p.x, p.y] as const);
    let steps = 0;
    let inRoad = 0;
    let inWall = 0;
    for (let i = 0; i < 120 / DT; i++) {
      stepPeople(people, world, FAR, [], DT, rand);
      if (i % 10) continue;
      for (const p of people) {
        if (p.cross) continue;
        steps++;
        const { dist } = roads.nearest(p.x, p.y, 0);
        // Where a wall reaches the road they walk just inside its edge.
        if (dist < -0.7) inRoad++;
        if (world.blocked(p.x, p.y)) inWall++;
        expect(fromRoad(p)).toBeLessThan(12);
      }
    }
    expect(inRoad / steps).toBeLessThan(0.03);
    expect(inWall / steps).toBeLessThan(0.02);
    // They get somewhere: two minutes at a walk.
    const moved = people.filter((p, i) => Math.hypot(p.x - from[i]![0], p.y - from[i]![1]) > 25);
    expect(moved.length / people.length).toBeGreaterThan(0.7);
    expect(Math.max(...people.map((p) => p.v))).toBeLessThan(2.2);
  });

  it('cross the road now and then, all the way over', () => {
    const rand = seededRandom(7);
    const people = createPeople(world, ring, START, 80, rand);
    const over = new Map<Person, { x: number; y: number }>();
    let crossed = 0;
    for (let i = 0; i < 90 / DT; i++) {
      stepPeople(people, world, FAR, [], DT, rand);
      for (const p of people) {
        if (isCrossing(p) && !over.has(p)) over.set(p, { x: p.x, y: p.y });
        else if (!p.cross && over.has(p)) {
          const a = over.get(p)!;
          over.delete(p);
          crossed++;
          expect(Math.hypot(p.x - a.x, p.y - a.y)).toBeGreaterThan(4);
          expect(roads.nearest(p.x, p.y, 0).dist).toBeGreaterThan(0);
        }
      }
    }
    expect(crossed).toBeGreaterThan(30);
  });

  it('are given way to by the traffic: no vehicle drives into someone crossing', () => {
    const rand = seededRandom(11);
    const people = createPeople(world, ring, START, 100, rand);
    const npcs = createTraffic(roads, zone.nodes, rand, 60, { ring, ...START });
    let crossed = 0;
    let hit = 0;
    for (let i = 0; i < 180 / DT; i++) {
      const over = people.filter(isCrossing);
      stepTraffic(npcs, roads, zone.nodes, FAR, [], DT, rand, over);
      stepPeople(people, world, FAR, npcs, DT, rand);
      if (over.length) crossed++;
      for (const p of over)
        for (const n of npcs) {
          if (n.level || n.ghost > 0) continue;
          const dx = p.x - n.x;
          const dy = p.y - n.y;
          const along = dx * Math.cos(n.h) + dy * Math.sin(n.h);
          const aside = Math.abs(-dx * Math.sin(n.h) + dy * Math.cos(n.h));
          if (Math.abs(along) < n.reach + n.r && aside < n.r && n.v > 1) hit++;
        }
    }
    expect(crossed).toBeGreaterThan(100);
    expect(hit).toBe(0);
  });

  it('step out of the way of the keke, so it never touches them', () => {
    // A keke at full speed along the verge itself, straight at everyone on it.
    const tiny = tinyZone();
    const tinyRoads = new RoadNetwork(tiny);
    const w: PeopleWorld = { roads: tinyRoads, nodes: tiny.nodes, blocked: () => false };
    const near = new TrafficRing(tiny.nodes, tinyRoads, 0, 400);
    const rand = seededRandom(2);
    const people = createPeople(w, near, { x: 50, y: 0 }, 20, rand);
    expect(people.length).toBeGreaterThan(10);
    let jump = 0;
    for (const p of people) {
      const h = p.h + 0.05;
      const keke = { x: p.x - Math.cos(h) * 40, y: p.y - Math.sin(h) * 40, h, v: 14 };
      for (let i = 0; i < 6 / DT; i++) {
        keke.x += Math.cos(h) * keke.v * DT;
        keke.y += Math.sin(h) * keke.v * DT;
        const { x, y } = p;
        stepPeople(people, w, keke, [], DT, rand);
        jump = Math.max(jump, Math.hypot(p.x - x, p.y - y) / DT);
        for (const q of people)
          expect(Math.hypot(q.x - keke.x, q.y - keke.y)).toBeGreaterThan(PERSON_CLEAR - 0.01);
      }
    }
    // A quick step aside, not a leap.
    expect(jump).toBeLessThan(12);
  });

  it('take no notice of a keke up on a flyover', () => {
    const rand = seededRandom(4);
    const [p] = createPeople(world, ring, START, 1, rand);
    const { x, y } = p!;
    stepPeople([p!], world, { x: x + 0.2, y, h: 0, v: 5, level: 1 }, [], DT, rand);
    expect(Math.hypot(p!.x - x, p!.y - y)).toBeLessThan(0.1);
  });

  it('come back ahead of a keke that has left them behind, out of close sight', () => {
    const rand = seededRandom(9);
    const people = createPeople(world, ring, START, 40, rand);
    const keke = { x: 0, y: 0, h: 0, v: 10 };
    const before = people.map((p) => [p.x, p.y] as const);
    // As in the game, frame after frame: a spot with no room for them is tried again on the next one.
    for (let i = 0; i < 30; i++) keepPeopleNear(people, world, ring, keke, rand);
    people.forEach((p, i) => {
      const [x, y] = before[i]!;
      if (p.x === x && p.y === y) expect(p.x).toBeGreaterThan(-61);
      else expect(Math.hypot(p.x, p.y)).toBeGreaterThan(100);
    });
    expect(people.some((p) => p.age === 0)).toBe(true);
  });
});
