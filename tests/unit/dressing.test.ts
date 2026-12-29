import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STALLS_MAX } from '../../src/render/stalls';
import { STANDING_MAX } from '../../src/render/people';
import { buildUnderpassTile } from '../../src/render/underpass';
import { QUALITY } from '../../src/platform/settings';
import { chooseDestination } from '../../src/sim/rides';
import { Obstacles, areaPolygons } from '../../src/world/collision';
import { lawnRails, lawns, underpassLamps } from '../../src/world/dressing';
import { Flyovers } from '../../src/world/flyovers';
import { furnishTile } from '../../src/world/furnish';
import { planPoles } from '../../src/world/poles';
import { roundaboutIslands, seededRandom } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { securityPostParts } from '../../src/world/securitypost';
import { routeTree } from '../../src/world/routing';
import { signText } from '../../src/world/signs';
import { Terrain } from '../../src/world/terrain';
import { nearestWorkshop } from '../../src/world/workshop';
import { parseArea, parseZone } from '../../src/world/zone';

// GERI-1, step 2: Geri-Alimi's name, lights, lawn, security post, traders and stops, in the city's own files.
const DIR = 'public/zones';
const city = parseZone(JSON.parse(readFileSync(`${DIR}/ilorin.json`, 'utf8')));
const SIZE = city.tiles!.size;
const hub = city.hubs[0]!;
const fly = new Flyovers(city);
const { under } = fly;
const roads = new RoadNetwork(city);
const islands = roundaboutIslands(city);
const island = islands.find((i) => Math.hypot(i.x - hub.x, i.y - hub.y) < 1)!;
const tiles: [number, number][] = [];
for (let c = -20; c <= -16; c++) for (let r = -12; r <= -8; r++) tiles.push([c, r]);
const areas = new Map(
  tiles.map(([c, r]) => [
    `${c},${r}`,
    parseArea(JSON.parse(readFileSync(`${DIR}/ilorin/t${c}_${r}.json`, 'utf8'))),
  ]),
);
const terrain = new Terrain(city.terrainGrid, SIZE);
terrain.setFlyovers(fly);
const solid = new Obstacles(city, fly.ground);
for (const [k, a] of areas) {
  const [c, r] = k.split(',').map(Number) as [number, number];
  terrain.addPatch(c, r, a.heights!);
  solid.addGroup(k, areaPolygons(a));
}
const plan = planPoles(city, roads, SIZE);
const furnish = (c: number, r: number, zone = city) =>
  furnishTile(
    {
      zone,
      roads,
      islands,
      fly,
      solid,
      size: SIZE,
      poles: (cc, rr) => plan.get(`${cc},${rr}`) ?? [],
      area: (cc, rr) => areas.get(`${cc},${rr}`),
    },
    areas.get(`${c},${r}`)!,
    c,
    r,
  );
const inner = tiles.filter(([c, r]) => c > -20 && c < -16 && r > -12 && r < -8);
const dressed = inner.map(([c, r]) => furnish(c, r));
const inside = (p: readonly number[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = p.length / 2 - 1; i < p.length / 2; j = i++) {
    const [xi, yi, xj, yj] = [p[2 * i]!, p[2 * i + 1]!, p[2 * j]!, p[2 * j + 1]!];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const onLawn = (x: number, y: number) => island.parts.some((p) => inside(p, x, y));
const near = (p: { x: number; y: number }, r = hub.r) => Math.hypot(p.x - hub.x, p.y - hub.y) < r;

describe('the name Geri-Alimi', () => {
  it('is on the roundabout, the big map and the signposts that lead there', () => {
    expect(island.name).toBe('Geri-Alimi Roundabout');
    expect(city.areas.filter(([n]) => n === 'Geri-Alimi')).toHaveLength(1);
    const boards = dressed.flatMap((f) => f.posts).flatMap((p) => p.blades.map((b) => signText(b.to)));
    expect(boards.filter((b) => b === 'Geri-Alimi Roundabout').length).toBeGreaterThan(5);
    expect(boards).not.toContain('Asa Dam Road Roundabout');
  });
});

describe('the stops at Geri-Alimi', () => {
  const stops = city
    .places!.spots.map((s, i) => ({ ...s, i }))
    .filter((s) => near({ x: s.stopX, y: s.stopY }, 250));

  it('are two, one on each side of the underpass, on the ground beside a named road', () => {
    expect(stops.map((s) => s.name)).toEqual(['Geri-Alimi, Olohunsogo Road', 'Geri-Alimi, Asa Dam Road']);
    const [a, b] = stops;
    expect(Math.hypot(a!.stopX - b!.stopX, a!.stopY - b!.stopY)).toBeGreaterThan(100);
    const side = (s: (typeof stops)[number]) => (s.stopX - hub.x) * 0.76 - (s.stopY - hub.y) * 0.65;
    expect(side(a!) * side(b!)).toBeLessThan(0);
    for (const s of stops) {
      expect(under.near(s.stopX, s.stopY, 5)).toBe(false);
      expect(solid.collide(s.kerbX, s.kerbY, 0.5).hit).toBe(false);
      const road = roads.segments[roads.nearest(s.stopX, s.stopY, 0).seg]!;
      expect(s.name).toContain(city.roads[road.road]!.n);
    }
  });

  it('have passengers who go somewhere else, not just across the roundabout', () => {
    const rand = seededRandom(7);
    for (const s of stops)
      for (let k = 0; k < 12; k++) {
        const to = chooseDestination(roads, city.places!.spots, s.i, [], rand)!;
        expect(stops.map((o) => o.i)).not.toContain(to.spot);
        expect(to.d).toBeGreaterThan(250);
      }
  });
});

describe('finding the way out of Geri-Alimi (GERI-1 step 3)', () => {
  const ROADS = ['Airport Road', 'Abdul Aziz Attah Road', 'Olohunsogo Road', 'Asa Dam Road'];
  const spots = city.places!.spots;
  const from = spots.filter((s) => s.hub === hub.name);

  it('has a stop on each main road, a short legal ride out from the roundabout', () => {
    expect(hub.roadStops.map(([n]) => n)).toEqual(ROADS);
    for (const name of ROADS) {
      const s = spots.find((q) => q.name === name)!;
      const road = roads.segments[roads.nearest(s.stopX, s.stopY, 0).seg]!;
      expect(city.roads[road.road]!.n).toBe(name);
      expect(under.near(s.stopX, s.stopY, 5), name).toBe(false);
      const tree = routeTree(roads, s.node);
      const rides = from.map((f) => tree.dist[f.node]!);
      // No wrong-way stretch, which would cost more than its length.
      for (const f of from) expect(tree.cost[f.node]!, name).toBeCloseTo(tree.dist[f.node]!, 3);
      expect(Math.min(...rides), name).toBeGreaterThan(400);
      expect(Math.max(...rides), name).toBeLessThan(800);
    }
  });

  it('has a sign for each road, pointing the way the legal route leaves', () => {
    const posts = dressed.flatMap((f) => f.posts).filter((p) => onLawn(p.x, p.y));
    const blades = posts.flatMap((p) => p.blades);
    expect(blades.map((b) => b.to).sort()).toEqual([...ROADS].sort());
    for (const b of blades) {
      const to = spots.find((q) => q.name === b.to)!;
      const tree = routeTree(roads, to.node);
      for (const f of from) {
        // Along the route: where it leaves the place for the last time, seen from the middle of the roundabout.
        let at = f.node;
        let was = 0;
        let out: readonly number[] | null = null;
        for (let k = 0; k < 400 && at !== to.node; k++) {
          const next = roads.adjacency[at]!.filter((e) => e.ok).reduce((x, y) =>
            tree.cost[y.to]! + y.len < tree.cost[x.to]! + x.len ? y : x,
          );
          at = next.to;
          const p = city.nodes[at]!;
          const d = Math.hypot(p[0] - hub.x, p[1] - hub.y);
          if (was < 46 && d >= 46) out = p;
          was = d;
        }
        expect(out, `${f.name} to ${b.to}`).not.toBeNull();
        const h = Math.atan2(out![1]! - hub.y, out![0]! - hub.x);
        const off = Math.abs(((h - b.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        expect(off, `${f.name} to ${b.to}`).toBeLessThan(0.45);
      }
    }
  });

  it("has Oga Lati's second workshop, on the ground beside a road, and a tow goes to the nearer one", () => {
    const [first, here] = city.places!.workshops;
    expect(near({ x: here!.stopX, y: here!.stopY }, 400)).toBe(true);
    expect(under.near(here!.stopX, here!.stopY, 5)).toBe(false);
    expect(roads.nearest(here!.stopX, here!.stopY).dist).toBeLessThan(0);
    expect(roads.nearest(here!.kerbX, here!.kerbY).dist).toBeGreaterThan(0);
    expect(solid.collide(here!.kerbX, here!.kerbY, 1).hit).toBe(false);
    for (const s of spots)
      expect(Math.hypot(s.stopX - here!.stopX, s.stopY - here!.stopY)).toBeGreaterThan(40);
    const both = city.places!.workshops;
    expect(nearestWorkshop(both, hub.x, hub.y)).toBe(here);
    expect(nearestWorkshop(both, spots[0]!.stopX, spots[0]!.stopY)).toBe(first);
    expect(nearestWorkshop([], 0, 0)).toBeNull();
  });
});

describe('the lights and rails (GERI-1)', () => {
  const lamps = underpassLamps(under, islands);

  it('stand along both walls and on the lawn, evenly, and lean over a road', () => {
    expect(lamps.length).toBeGreaterThanOrEqual(16);
    expect(lamps.length).toBeLessThanOrEqual(32);
    expect(lamps.filter((l) => l.island)).toHaveLength(4);
    for (const l of lamps) {
      const at = (out: number) => [l.x + Math.cos(l.h) * out, l.y + Math.sin(l.h) * out] as const;
      if (l.island) {
        expect(onLawn(l.x, l.y)).toBe(true);
        expect(roads.nearest(l.x, l.y, 0).dist).toBeGreaterThan(0);
        expect(roads.nearest(...at(3), 0).dist).toBeLessThan(roads.nearest(l.x, l.y, 0).dist);
      } else {
        expect(under.depthAt(l.x, l.y)).toBe(-1);
        expect(under.depthAt(...at(1.5))).toBeGreaterThan(0);
        expect(under.bridged(l.x, l.y)).toBe(false);
      }
      expect(lamps.filter((o) => Math.hypot(o.x - l.x, o.y - l.y) < 6)).toHaveLength(1);
    }
  });

  it('fence the lawn all the way round but for the cutting', () => {
    expect(lawns(islands)).toEqual([island]);
    const rails = lawnRails(under, island);
    expect(rails).toHaveLength(2);
    for (const run of rails)
      for (const [x, y] of run) {
        expect(under.near(x, y, 0.5)).toBe(false);
        expect(roads.nearest(x, y, 0).dist).toBeGreaterThan(0.2);
      }
  });

  it('are drawn once, in the underpass mesh of the tile they stand in, for few triangles', () => {
    const count = (list: typeof islands) =>
      inner.reduce(
        (n, [c, r]) =>
          n +
          (buildUnderpassTile(under, terrain, c, r, SIZE, list)?.geometry.getAttribute('position').count ??
            0) /
            3,
        0,
      );
    const added = count(islands) - count([]);
    expect(added).toBeGreaterThan(200);
    expect(added).toBeLessThan(3000);
  });
});

describe('the security post (GERI-1)', () => {
  const found = [...areas.values()].flatMap((a) => a.models.map(([bi, m]) => ({ a, bi, m })));

  it('is the one building on the island, with no shop front', () => {
    expect(found).toHaveLength(1);
    const { a, bi, m } = found[0]!;
    expect(m[0]).toBe(1);
    expect(a.fronts[bi]).toBe(0);
    const on = [...areas.values()]
      .flatMap((t) => t.buildings)
      .filter((b) => {
        const p = b.slice(1);
        const n = p.length / 2;
        const mid = (k: number) => p.filter((_, i) => i % 2 === k).reduce((s, v) => s + v, 0) / n;
        return inside(island.poly, mid(0), mid(1));
      });
    expect(on).toEqual([a.buildings[bi]]);
  });

  it('stands on the lawn with its yard, clear of the cutting, the lights and the signposts', () => {
    const { a, bi, m } = found[0]!;
    const p = a.buildings[bi]!.slice(1);
    const parts = securityPostParts(p, m[1]);
    const posts = dressed.flatMap((f) => f.posts).filter((s) => onLawn(s.x, s.y));
    expect(posts.length).toBeGreaterThan(0);
    const lamps = underpassLamps(under, islands).filter((l) => l.island);
    const all = Object.values(parts).flat() as number[];
    for (let k = 0; k < all.length; k += 3) {
      const [x, y] = [all[k]!, all[k + 1]!];
      expect(under.near(x, y, 0)).toBe(false);
      expect(roads.nearest(x, y, 0).dist).toBeGreaterThan(0.5);
      for (const q of [...posts, ...lamps]) expect(Math.hypot(q.x - x, q.y - y)).toBeGreaterThan(0.6);
    }
    for (const q of [...posts, ...lamps]) expect(inside(p, q.x, q.y)).toBe(false);
    expect(all.length / 9).toBeLessThan(900);
    // The front is towards the lawn, not the cutting.
    const [i, j] = [m[1], (m[1] + 1) % (p.length / 2)];
    const [dx, dy] = [p[2 * j]! - p[2 * i]!, p[2 * j + 1]! - p[2 * i + 1]!];
    const l = Math.hypot(dx, dy);
    const [x, y] = [
      (p[2 * i]! + p[2 * j]!) / 2 + (dy / l) * 2,
      (p[2 * i + 1]! + p[2 * j + 1]!) / 2 - (dx / l) * 2,
    ];
    expect(onLawn(x, y)).toBe(true);
  });
});

describe('the traders round Geri-Alimi (GERI-1)', () => {
  const kiosks = dressed
    .flatMap((f) => f.kiosks)
    .map(({ poly: k }) => ({ x: (k[0]! + k[4]!) / 2, y: (k[1]! + k[5]!) / 2 }))
    .filter((k) => near(k));
  const stalls = dressed.flatMap((f) => f.stalls).filter((s) => near(s));

  it('are many more than along an ordinary road, some of them with cooked food', () => {
    const plain = inner.map(([c, r]) => furnish(c, r, { ...city, hubs: [] }));
    const count = (k: 'kiosks' | 'stalls') => plain.reduce((n, f) => n + f[k].length, 0);
    const now = (k: 'kiosks' | 'stalls') => dressed.reduce((n, f) => n + f[k].length, 0);
    expect(kiosks.length).toBeGreaterThan(10);
    expect(stalls.length).toBeGreaterThan(15);
    expect(now('kiosks')).toBeGreaterThan(count('kiosks') + 5);
    expect(now('stalls')).toBeGreaterThan(count('stalls') + 5);
    expect(stalls.filter((s) => s.food).length).toBeGreaterThan(3);
    expect(plain.flatMap((f) => f.stalls).some((s) => s.food)).toBe(false);
  });

  it('keep off the roads, the cutting and the lawn, and apart from each other and the stops', () => {
    for (const s of [...kiosks, ...stalls]) {
      expect(roads.nearest(s.x, s.y).dist).toBeGreaterThan(1);
      expect(under.near(s.x, s.y, 1)).toBe(false);
      expect(onLawn(s.x, s.y)).toBe(false);
      for (const p of city.places!.spots)
        expect(Math.hypot(p.kerbX - s.x, p.kerbY - s.y)).toBeGreaterThan(1.2);
    }
    for (const k of kiosks)
      expect(kiosks.filter((o) => Math.hypot(o.x - k.x, o.y - k.y) < 3)).toHaveLength(1);
  });

  it('fit in the room kept for drawing them', () => {
    const { fogFar } = QUALITY.high;
    const densest = (list: readonly { x: number; y: number }[]) =>
      Math.max(...list.map((a) => list.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < fogFar).length));
    expect(densest(stalls)).toBeLessThan(STALLS_MAX);
    expect(densest(dressed.flatMap((f) => f.sellers))).toBeLessThan(STANDING_MAX - 40);
  });
});
