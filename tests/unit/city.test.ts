import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { KEKE } from '../../src/sim/vehicle';
import { createWardens } from '../../src/sim/wardens';
import { Flyovers } from '../../src/world/flyovers';
import { CHALLENGES } from '../../src/story/content';
import { chooseDestination } from '../../src/sim/rides';
import { HUB_GAP, STOP_GAP, STOP_REACH, bakePlaces, readPlaces } from '../../src/world/places';
import { roundaboutIslands, seededRandom } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { WRONG_WAY, growingTree, routeFrom, routeTree, type RouteTree } from '../../src/world/routing';
import { buildSpots } from '../../src/world/spots';
import { parseArea, parseZone } from '../../src/world/zone';
import { realZone } from './fixtures';

// Map C2b: the city zone `ilorin`, built by tools/build_zone.py from the city's OSM extract plus zone 1's. The
// game loads it for everyone since Map C3c.
const DIR = 'public/zones';
const indexText = readFileSync(`${DIR}/ilorin.json`, 'utf8');
const city = parseZone(JSON.parse(indexText));
const zone1 = realZone();
const roads = new RoadNetwork(city);
const spots = buildSpots(city, roads);
const tileFiles = readdirSync(`${DIR}/ilorin`).filter((f) => /^t-?\d+_-?\d+\.json$/.test(f));
const tileText = new Map(tileFiles.map((f) => [f, readFileSync(`${DIR}/ilorin/${f}`, 'utf8')]));
const areas = [...tileText.values()].map((t) => parseArea(JSON.parse(t)));

// Reading 6,600 tiles and routing over 130,000 road points takes a while.
describe('the city zone (Map C2b)', { timeout: 60_000 }, () => {
  it('reads back its compact road points', () => {
    expect(JSON.parse(indexText).enc).toBe('d1');
    expect(city.nodes.length).toBeGreaterThan(100_000);
    expect(city.roads.length).toBeGreaterThan(15_000);
    for (const r of city.roads) for (const i of r.p) expect(city.nodes[i]).toBeDefined();
  });

  it('keeps zone 1 where it is: same origin, same roads, same story places', () => {
    const at = new Map(city.nodes.map(([x, y]) => [`${x},${y}`, true]));
    for (const r of zone1.roads)
      for (const i of r.p) {
        const [x, y] = zone1.nodes[i]!;
        expect(at.has(`${x},${y}`), `zone 1 road point ${x},${y}`).toBe(true);
      }
    expect(city.spots).toEqual(zone1.spots);
    expect(city.notebook).toEqual(zone1.notebook);
  });

  it('has the General Post Office beside the Post Office Roundabout, not where OpenStreetMap names it', () => {
    const rb = city.roundabouts.find((r) => r.name === 'Post Office Roundabout')!;
    for (const list of [
      city.spots,
      city.notebook,
      city.places!.spots.map((s) => ({ ...s, x: s.stopX, y: s.stopY })),
    ]) {
      const po = list.find((s) => s.name === 'General Post Office')!;
      expect(Math.hypot(po.x - rb.x, po.y - rb.y)).toBeLessThan(60);
    }
  });

  it("has zone 1's wardens at zone 1's roundabouts", () => {
    const at = (z: typeof city) => createWardens(roundaboutIslands(z)).map((w) => [w.name, w.x, w.y]);
    expect(at(city)).toEqual(at(zone1));
  });

  it('raises its flyovers on smooth ramps that start on the road beyond a short bridge', () => {
    const fly = new Flyovers(city);
    for (const f of fly.list) {
      expect(f.rise[0]).toBe(0);
      expect(f.rise.at(-1)).toBe(0);
      expect(Math.max(...f.rise)).toBeCloseTo(5.5, 1);
      let last = 0;
      for (let k = 1; k < f.pts.length; k++) {
        const grade = (f.rise[k]! - f.rise[k - 1]!) / (f.along[k]! - f.along[k - 1]!);
        expect(Math.abs(grade)).toBeLessThan(0.105);
        expect(Math.abs(grade - last)).toBeLessThan(0.02);
        last = grade;
      }
    }
    const near = (x: number, y: number) =>
      fly.list.filter((f) => f.pts.some(([px, py]) => Math.hypot(px - x, py - y) < 60));
    // South of the centre OSM marks only a 57 m span: its ramps run on along the road at 7%.
    const south = near(1719, -3988);
    expect(south).toHaveLength(2);
    for (const f of south) expect(f.along.at(-1)).toBeGreaterThan(250);
    // Ibrahim Taiwo Road's bridge has side streets joining 30 m from its ends: no room for ramps, so it stays on
    // the ground. At Geri-Alimi the roundabout stays down and the main road goes under it (underpass.test.ts).
    expect(near(-2324, -489)).toHaveLength(0);
    expect(near(-4421, -2451)).toHaveLength(0);
    // The flyover at the Unity Roundabout, near Challenge, comes from the overrides: OSM doesn't have it.
    expect(near(197, -504)).toHaveLength(2);
    // So does the one over the Tipper Garage roundabout in Tanke.
    expect(near(4731, -226)).toHaveLength(2);
  });

  it('takes University Road over the Tipper Garage roundabout, both ways', () => {
    const fly = new Flyovers(city);
    const ring = new Set(
      city.roads
        .filter((r) => r.rb)
        .flatMap((r) => r.p)
        .filter((n) => Math.hypot(city.nodes[n]![0] - 4731, city.nodes[n]![1] + 226) < 40),
    );
    expect(ring.size).toBeGreaterThan(5);
    // From University Road to Babatunde Idiagbon Road beyond the roundabout, and back.
    const ends: [[number, number], [number, number]][] = [
      [
        [4422.7, -74.3],
        [5158.5, -400.7],
      ],
      [
        [5160, -392.4],
        [4425.6, -66.3],
      ],
    ];
    for (const [from, to] of ends) {
      const node = city.nodes.findIndex(([x, y]) => Math.hypot(x - to[0], y - to[1]) < 0.3);
      expect(node).toBeGreaterThanOrEqual(0);
      const route = routeFrom(routeTree(roads, node), roads, city.nodes, from[0], from[1], 0);
      expect(route.pts.filter(([x, y]) => fly.riseAt(x, y) > 5).length).toBeGreaterThan(3);
      for (const n of ring)
        for (const [x, y] of route.pts)
          expect(Math.hypot(x - city.nodes[n]![0], y - city.nodes[n]![1])).toBeGreaterThan(0.1);
      expect(route.len).toBeLessThan(860);
    }
  });

  it('names its neighbourhoods on the big map, each once and inside the city', () => {
    const [x0, y0, x1, y1] = city.bounds;
    expect(city.areas.length).toBeGreaterThan(30);
    expect(new Set(city.areas.map(([n]) => n)).size).toBe(city.areas.length);
    for (const [name, x, y] of city.areas) {
      expect(name, name).toMatch(/^[A-Z][A-Za-z-]+( [A-Z][a-z]+)*$/);
      expect(x > x0 && x < x1 && y > y0 && y < y1, name).toBe(true);
    }
  });

  it('covers the whole city box', () => {
    const [x0, y0, x1, y1] = city.bounds;
    expect(x1 - x0).toBeGreaterThan(20_000);
    expect(y1 - y0).toBeGreaterThan(17_000);
  });

  it('joins nearly every road into one network', () => {
    // 94.7% at the 2026-12-16 extract: the rest are short streets OSM leaves unjoined, or cut at the box edge.
    const onRoads = new Set(city.roads.flatMap((r) => r.p)).size;
    expect(roads.mainNodes.length / onRoads).toBeGreaterThan(0.93);
  });

  it('reaches every pickup stop from every other, by legal roads', () => {
    const zone1Roads = new RoadNetwork(zone1);
    expect(spots.map((s) => s.name)).toEqual(buildSpots(zone1, zone1Roads).map((s) => s.name));
    for (const s of spots) {
      const tree = routeTree(roads, s.node);
      // Zone 1's edge cut three stops off (R5); the city's roads reach past it.
      for (const f of spots) expect(tree.cost[f.node]!, `${f.name} to ${s.name}`).toBeLessThan(WRONG_WAY);
    }
  });

  it('carries the story places the game would find itself (Map C3b, tools/bake_places.mjs)', async () => {
    const read = (c: number, r: number) => parseArea(JSON.parse(tileText.get(`t${c}_${r}.json`)!));
    // After a change to the places' rules or data: npm run zone:ilorin.
    expect(city.places).toEqual(await bakePlaces(city, CHALLENGES, KEKE.radius, read));
    const { spots: stops, workshops, challenges } = readPlaces(city.places!, roads);
    // The story's stops come first, as the game finds them; then the junctions' (Map C3c, below).
    expect(stops.slice(0, spots.length)).toEqual(spots);
    expect(workshops).toHaveLength(2);
    expect(challenges.map((c) => c.id)).toEqual(CHALLENGES.map((c) => c.id));
    for (const c of challenges) {
      c.tree.reach(c.start.node);
      expect(c.tree.dist[c.start.node]).toBe(c.d);
    }
  });

  it('has pickup stops across the city, each with a kerb, a name of its own and legal roads (Map C3c)', () => {
    const all = city.places!.spots;
    const added = all.slice(spots.length);
    expect(added.length).toBeGreaterThan(40);
    expect(new Set(all.map((s) => s.name)).size).toBe(all.length);
    const toHome = routeTree(roads, all[0]!.node);
    for (const s of added) {
      expect(roads.nearest(s.kerbX, s.kerbY).dist, `${s.name}: kerb`).toBeGreaterThan(0);
      expect(roads.nearest(s.stopX, s.stopY).dist, `${s.name}: stop`).toBeLessThan(0);
      // The two stops at Geri-Alimi (GERI-1) are nearer to each other: one on each side of the underpass.
      const pair = all.filter((o) => o !== s && s.hub && o.hub === s.hub);
      for (const o of pair)
        expect(Math.hypot(o.stopX - s.stopX, o.stopY - s.stopY), s.name).toBeGreaterThanOrEqual(HUB_GAP);
      const gaps = all
        .filter((o) => o !== s && !pair.includes(o))
        .map((o) => Math.hypot(o.stopX - s.stopX, o.stopY - s.stopY));
      expect(Math.min(...gaps), s.name).toBeGreaterThanOrEqual(STOP_GAP);
      expect(Math.min(...gaps), s.name).toBeLessThanOrEqual(STOP_REACH);
      // There and back without a wrong-way stretch, which would cost more than its length.
      const from = routeTree(roads, s.node);
      const home = all[0]!.node;
      expect(toHome.cost[s.node]!, `${s.name} to the centre`).toBeCloseTo(toHome.dist[s.node]!, 3);
      expect(from.cost[home]!, `the centre to ${s.name}`).toBeCloseTo(from.dist[home]!, 3);
    }
  });

  it('gives every stop somewhere to go, close by where there is a stop close by (Map C3c)', () => {
    const all = city.places!.spots;
    const trees = new Map<number, RouteTree>();
    const treeTo = (i: number) => {
      const t = trees.get(i) ?? growingTree(roads, all[i]!.node);
      trees.set(i, t);
      return t;
    };
    const trips = all.map((_, i) => chooseDestination(roads, all, i, [], seededRandom(i), treeTo)!.d);
    expect(Math.min(...trips)).toBeGreaterThan(150);
    // The longest is a trip out to a lone stop on the edge of town; most are the usual length.
    expect(Math.max(...trips)).toBeLessThan(6000);
    expect(trips.filter((d) => d < 1100).length).toBeGreaterThan(all.length / 2);
  });

  it('has junctions with name plates and signposts across the city', () => {
    const junctions = areas.flatMap((a) => a.junctions);
    expect(junctions.length).toBeGreaterThan(1000);
    const [zx0, zy0, zx1, zy1] = zone1.bounds;
    const outside = junctions.filter((j) => j.x < zx0 || j.x > zx1 || j.y < zy0 || j.y > zy1);
    expect(outside.length).toBeGreaterThan(junctions.length / 2);
  });

  it('furnishes the whole city: buildings, trees, walls and landmarks outside zone 1 too (Map C3a)', () => {
    const [zx0, zy0, zx1, zy1] = zone1.bounds;
    const outside = ([x, y]: readonly number[]) => x! < zx0 || x! > zx1 || y! < zy0 || y! > zy1;
    const buildings = areas.flatMap((a) => a.buildings);
    // 363,506 footprints in the city's data; a few are dropped where they stand on a road.
    expect(buildings.length).toBeGreaterThan(330_000);
    expect(buildings.filter((b) => outside([b[1]!, b[2]!])).length).toBeGreaterThan(300_000);
    const trees = areas.flatMap((a) => a.trees);
    expect(trees.length).toBeGreaterThan(400_000);
    expect(trees.filter((t) => outside(t)).length).toBeGreaterThan(trees.length * 0.9);
    expect(areas.flatMap((a) => a.walls).filter((w) => outside(w)).length).toBeGreaterThan(10_000);
    // Landmarks only where OpenStreetMap or data/places has them: more mosques and churches than zone 1's.
    const worship = areas.flatMap((a) => a.worship);
    expect(worship.length).toBeGreaterThan(zone1.worship.length);
    expect(areas.flatMap((a) => a.canopies).length).toBeGreaterThan(zone1.canopies.length);
    // Banks and eateries (data/places and OpenStreetMap) are buildings with a shop front, and no place of worship.
    const words = areas.flatMap((a) => a.shops.map(([bi, k]) => ({ a, bi, k })));
    for (const k of [0, 1]) expect(words.filter((w) => w.k === k).length).toBeGreaterThan(8);
    for (const { a, bi } of words) {
      expect(a.fronts[bi]).toBeGreaterThan(0);
      expect(a.worship.some(([w]) => w === bi)).toBe(false);
    }
  });

  it('stays inside its size budget', () => {
    // The index loads at boot; tiles load as the keke moves (PRD: zone load under 10 s on the target phone).
    expect(gzipSync(indexText).length).toBeLessThan(700_000);
    let total = 0;
    for (const [f, text] of tileText) {
      const n = gzipSync(text).length;
      expect(n, f).toBeLessThan(40_000);
      total += n;
    }
    // Owner (2026-12-21, Map C3a): the city streams, so its budget is what a player loads (the index and each
    // tile, above) plus a cap on the whole city for the app's size, in place of the PRD's 5 MB per zone.
    expect(total).toBeLessThan(25_000_000);
    expect(city.tiles!.keys.length).toBe(tileFiles.length);
  });

  it("reads back the tiles' compact heights", () => {
    const withGround = areas.filter((a) => a.heights);
    expect(withGround.length).toBeGreaterThan(6000);
    for (const a of withGround) {
      expect(a.heights!.h.length % a.heights!.w).toBe(0);
      expect(a.heights!.h.every((v) => v >= 0)).toBe(true);
    }
  });
});
