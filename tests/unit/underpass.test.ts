import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildGroundTile, buildKerbTile, buildRoadTile, roadsByTile } from '../../src/render/world';
import { buildUnderpassTile } from '../../src/render/underpass';
import { KEKE } from '../../src/sim/vehicle';
import { Obstacles } from '../../src/world/collision';
import { FLY_LOW, Flyovers, LevelTracker } from '../../src/world/flyovers';
import { subtractAll, subtractConvex, type MapPoint } from '../../src/world/polygons';
import { roundaboutIslands } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { lineDist, offsetLine } from '../../src/world/rivers';
import { routeFrom, routeTree } from '../../src/world/routing';
import { placeSignPosts } from '../../src/world/signs';
import { Terrain } from '../../src/world/terrain';
import { UNDER_DECK, UNDER_LOW } from '../../src/world/underpass';
import { parseArea, parseZone } from '../../src/world/zone';

// GERI-1: at Geri-Alimi, Airport Road and Abdul Aziz Attah Road pass under a roundabout on two bridges.
type Pt = [number, number];
const DIR = 'public/zones';
const city = parseZone(JSON.parse(readFileSync(`${DIR}/ilorin.json`, 'utf8')));
const MIDDLE: Pt = [-4422, -2450];
const SIZE = city.tiles!.size;
const tiles: [number, number][] = [];
for (let c = -20; c <= -16; c++) for (let r = -12; r <= -8; r++) tiles.push([c, r]);
const areas = tiles.map(([c, r]) =>
  parseArea(JSON.parse(readFileSync(`${DIR}/ilorin/t${c}_${r}.json`, 'utf8'))),
);
const fly = new Flyovers(city);
const under = fly.under;
const terrain = new Terrain(city.terrainGrid, SIZE);
terrain.setFlyovers(fly);
tiles.forEach(([c, r], i) => terrain.addPatch(c, r, areas[i]!.heights!));
const roads = new RoadNetwork(city);
const islands = roundaboutIslands(city);
const ground = new Obstacles({ roundabouts: [] }, fly.ground);
const below = new Obstacles({ roundabouts: [] }, fly.deck);
const ringRoad = city.roads.find(
  (r) => r.rb && Math.hypot(city.nodes[r.p[0]!]![0] - MIDDLE[0], city.nodes[r.p[0]!]![1] - MIDDLE[1]) < 40,
)!;
const ring = ringRoad.p.map((i): Pt => [city.nodes[i]![0], city.nodes[i]![1]]);

function every(pts: readonly Pt[], step: number): Pt[] {
  return pts.slice(1).flatMap((b, k) => {
    const a = pts[k]!;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    return Array.from({ length: n }, (_, i): Pt => [
      a[0] + ((b[0] - a[0]) * i) / n,
      a[1] + ((b[1] - a[1]) * i) / n,
    ]);
  });
}

describe('taking a hole out of a polygon', () => {
  const square: MapPoint[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  const area = (p: readonly MapPoint[]) =>
    p.reduce((a, [x, y], i) => a + x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * y, 0) / 2;
  const box = (x0: number, y0: number, x1: number, y1: number): MapPoint[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];

  it('leaves the rest, in pieces that face the same way', () => {
    const left = subtractConvex(square, box(4, -1, 6, 11));
    expect(left).toHaveLength(2);
    for (const p of left) expect(area(p)).toBeCloseTo(40, 6);
    const around = subtractAll(square, [box(2, 2, 4, 4), box(3, 3, 5, 5)]);
    expect(around.reduce((a, p) => a + area(p), 0)).toBeCloseTo(100 - 7, 6);
  });

  it('gives the same polygon back when the hole misses it, and nothing when it covers it', () => {
    expect(subtractConvex(square, box(10, 0, 12, 10))).toEqual([square]);
    expect(subtractAll(square, [box(20, 0, 30, 10)])[0]).toBe(square);
    expect(subtractAll(square, [box(-1, -1, 11, 11)])).toEqual([]);
  });
});

describe('the Geri-Alimi underpass (GERI-1)', { timeout: 30_000 }, () => {
  it('sinks both halves of the main road on smooth ramps, under one roundabout', () => {
    expect(UNDER_LOW).toBe(FLY_LOW);
    expect(under.list).toHaveLength(2);
    expect(under.crossings).toHaveLength(2);
    for (const c of under.list) {
      expect(new Set(c.roads.map((i) => city.roads[i]!.n))).toEqual(
        new Set(['Airport Road', 'Abdul Aziz Attah Road']),
      );
      expect(c.depth[0]).toBeCloseTo(0, 5);
      expect(c.depth.at(-1)).toBeCloseTo(0, 5);
      expect(Math.max(...c.depth)).toBeCloseTo(5.5, 5);
      for (let k = 1; k < c.pts.length; k++) {
        const len = Math.hypot(c.pts[k]![0] - c.pts[k - 1]![0], c.pts[k]![1] - c.pts[k - 1]![1]);
        expect(Math.abs(c.depth[k]! - c.depth[k - 1]!) / len).toBeLessThan(0.105);
      }
    }
    const here = city.roundabouts.filter((r) => Math.hypot(r.x - MIDDLE[0], r.y - MIDDLE[1]) < 60);
    expect(here).toHaveLength(1);
    expect(ringRoad.p[0]).toBe(ringRoad.p.at(-1));
  });

  it('leaves room to drive under the bridges, and takes the roundabout over them on the ground', () => {
    const over = every(ring, 1).filter(([x, y]) => under.depthAt(x, y) > 0);
    expect(over.length).toBeGreaterThan(25);
    for (const [x, y] of over) {
      expect(under.bridged(x, y)).toBe(true);
      expect(terrain.heightAt(x, y, 0)).toBe(terrain.groundAt(x, y));
      expect(terrain.heightAt(x, y, 0) - UNDER_DECK - terrain.heightAt(x, y, 1)).toBeGreaterThan(4.4);
    }
  });

  it('keeps every other road out of the opening', () => {
    city.roads.forEach((r, i) => {
      if (r.rise || r === ringRoad) return;
      const pts = r.p.map((n): Pt => [city.nodes[n]![0], city.nodes[n]![1]]);
      if (!pts.some(([x, y]) => Math.hypot(x - MIDDLE[0], y - MIDDLE[1]) < 300)) return;
      for (const [x, y] of every(pts, 1)) {
        if (Math.hypot(x - MIDDLE[0], y - MIDDLE[1]) > 260) continue;
        expect(under.depthAt(x, y), `road ${i} at ${x.toFixed(0)},${y.toFixed(0)}`).toBeLessThanOrEqual(0);
        expect(ground.collide(x, y, KEKE.radius).hit, `road ${i} at ${x.toFixed(0)},${y.toFixed(0)}`).toBe(
          false,
        );
      }
    });
  });

  it('lets the keke drive through below, both ways, changing level once down and once up', () => {
    for (const c of under.list) {
      for (const off of [0, -2.5, 2.5]) {
        const lv = new LevelTracker(fly);
        const seen: number[] = [];
        for (const [x, y] of every(offsetLine(c.pts, off), 0.5)) {
          const level = lv.update(x, y);
          if (seen.at(-1) !== level) seen.push(level);
          expect((level ? below : ground).collide(x, y, KEKE.radius).hit, `${x},${y}`).toBe(false);
        }
        expect(seen).toEqual([0, 1, 0]);
      }
    }
  });

  it('lets it drive all the way round on top, on the ground', () => {
    const lv = new LevelTracker(fly);
    for (const off of [0, 3, -3])
      for (const [x, y] of every(offsetLine(ring, off).slice(1, -1), 0.5)) {
        expect(lv.update(x, y)).toBe(0);
        expect(ground.collide(x, y, KEKE.radius).hit, `${x.toFixed(1)},${y.toFixed(1)}`).toBe(false);
      }
  });

  it('has a rail or a wall wherever the keke could fall in or drive out through the side', () => {
    for (const c of under.list)
      for (const side of [1, -1]) {
        const others = under.list.filter((o) => o !== c);
        const edge = offsetLine(c.pts, side * (c.hw - 0.2));
        edge.forEach(([x, y], k) => {
          if (c.depth[k]! < FLY_LOW + 0.1) return;
          if (others.some((o) => lineDist(x, y, o.pts) < o.hw + 0.2)) return;
          expect(below.collide(x, y, KEKE.radius).hit).toBe(true);
          if (!under.bridged(x, y)) expect(ground.collide(x, y, KEKE.radius).hit).toBe(true);
        });
      }
    // And one along each edge of the bridges.
    for (const b of under.crossings)
      for (const side of [1, -1])
        for (const [x, y] of offsetLine(b.pts, side * (b.hw - 0.2)))
          if (under.depthAt(x, y) > 1) expect(ground.collide(x, y, KEKE.radius).hit).toBe(true);
  });

  it('keeps the median on the ramps, with no step where it leaves the ground', () => {
    let seen = 0;
    for (const a of areas) {
      const near = a.medians.filter(([x, y]) => under.depthAt(x, y) > 0);
      if (!near.length) continue;
      const p = buildKerbTile({ kerbs: [], medians: near }, fly, terrain)!.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const [x, y] = [p.getX(i), -p.getZ(i)];
        // Its top is 0.3 m or so over the road, its foot just under it.
        expect(Math.abs(p.getY(i) - terrain.heightAt(x, y, 1))).toBeLessThan(0.45);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(300);
  });

  it('puts the keke on the road below wherever there is no ground to stand on', () => {
    const c = under.list[0]!;
    const deep = c.pts.find(([x, y], k) => c.depth[k]! > 3 && !under.bridged(x, y))!;
    expect(new LevelTracker(fly).update(...deep)).toBe(1);
  });

  it('opens the ground and lays no road or earth over the opening but the bridges’', () => {
    const list = roadsByTile(city, SIZE);
    let gone = 0;
    let drawn = 0;
    tiles.forEach(([c, r], i) => {
      const holes = under.holesIn(c * SIZE - 20, r * SIZE - 20, (c + 1) * SIZE + 20, (r + 1) * SIZE + 20);
      if (!holes.length) return;
      const build = (h: typeof holes) =>
        buildGroundTile(city.terrainGrid, areas[i]!.heights!, null, new THREE.Texture(), c, r, SIZE, h)!;
      const [whole, cut] = [build([]), build(holes)];
      gone += flat(whole) - flat(cut);
      for (const [x, y] of middles(cut.geometry)) expect(under.near(x, y, -0.05)).toBe(false);
      const k = `${c},${r}`;
      const layers = buildRoadTile(
        city,
        roads,
        terrain,
        c,
        r,
        SIZE,
        list.roads.get(k) ?? [],
        list.nodes.get(k) ?? [],
      );
      for (const [name, t] of Object.entries(layers))
        for (let j = 0; j < t.p.length; j += 9) {
          const x = (t.p[j]! + t.p[j + 3]! + t.p[j + 6]!) / 3;
          const y = -(t.p[j + 2]! + t.p[j + 5]! + t.p[j + 8]!) / 3;
          if (!under.near(x, y, -0.05)) continue;
          const h = (t.p[j + 1]! + t.p[j + 4]! + t.p[j + 7]!) / 3;
          const down = h - terrain.heightAt(x, y, 1);
          if (Math.abs(down) < 0.12) continue;
          // Not on the road below, so on a bridge.
          expect(name).not.toBe('sh');
          expect(h - terrain.heightAt(x, y, 0)).toBeLessThan(0.12);
          expect(under.bridged(x, y), `${name} at ${x.toFixed(1)},${y.toFixed(1)}`).toBe(true);
        }
      drawn +=
        (buildUnderpassTile(under, terrain, c, r, SIZE, islands)?.geometry.getAttribute('position').count ??
          0) / 3;
    });
    // About 300 m of cutting, 17 to 24 m wide.
    expect(gone).toBeGreaterThan(5000);
    expect(gone).toBeLessThan(8000);
    expect(drawn).toBeGreaterThan(1000);
    expect(drawn).toBeLessThan(12_000);
  });

  it('faces every wall towards the road, so the sun can light it', () => {
    let seen = 0;
    for (const [c, r] of tiles) {
      const g = buildUnderpassTile(under, terrain, c, r, SIZE, islands)?.geometry;
      if (!g) continue;
      const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
      for (let i = 0; i < p.count; i += 3) {
        const [x, y] = [0, 2].map((k) => (p.array[3 * i + k]! + p.array[3 * i + 3 + k]!) / 2) as Pt;
        const low = Math.min(p.getY(i), p.getY(i + 1), p.getY(i + 2));
        if (Math.abs(n.getY(i)) > 0.1 || low > terrain.groundAt(x, -y) - 1.5) continue;
        // A step along the way it faces is over the road below.
        const at: Pt = [x + n.getX(i) * 0.5, -y - n.getZ(i) * 0.5];
        expect(under.near(at[0], at[1], -0.2), at.join()).toBe(true);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(200);
  });

  it('splits the island round the cutting, with the signposts on what is left', () => {
    const isl = islands.find((i) => Math.hypot(i.x - MIDDLE[0], i.y - MIDDLE[1]) < 20)!;
    expect(isl.parts.length).toBeGreaterThan(1);
    for (const p of isl.parts)
      for (let k = 0; k < p.length; k += 2) expect(under.near(p[k]!, p[k + 1]!, 0.9)).toBe(false);
    const junctions = areas.flatMap((a) => a.junctions).filter((j) => j.rb !== undefined);
    const posts = placeSignPosts(
      { roundabouts: city.roundabouts, junctions },
      roads,
      islands,
      () => false,
      undefined,
      undefined,
      (x, y) => under.near(x, y, 1),
    );
    expect(posts.length).toBeGreaterThan(0);
    for (const p of posts) expect(under.near(p.x, p.y, 0.9)).toBe(false);
    // Everywhere else an island is one piece, its whole outline.
    for (const o of islands) if (o !== isl) expect(o.parts).toEqual([o.poly]);
  });

  it('routes the main road straight through below, not round the roundabout', () => {
    const from = under.list.map((c) => c.pts[0]!);
    under.list.forEach((c, i) => {
      const [x, y] = c.pts.at(-1)!;
      const node = city.nodes.findIndex(([nx, ny]) => Math.hypot(nx - x, ny - y) < 0.1);
      const route = routeFrom(routeTree(roads, node), roads, city.nodes, from[i]![0], from[i]![1], 0);
      expect(route.pts.some(([px, py]) => under.depthAt(px, py) > 5)).toBe(true);
      expect(route.len).toBeLessThan(440);
    });
  });
});

/** The ground a mesh covers, seen from above. */
function flat(mesh: THREE.Mesh): number {
  const p = mesh.geometry.getAttribute('position');
  const idx = mesh.geometry.getIndex()!;
  let a = 0;
  for (let k = 0; k < idx.count; k += 3) {
    const [i, j, m] = [idx.getX(k), idx.getX(k + 1), idx.getX(k + 2)];
    // Counter-clockwise from above: every triangle still faces up.
    const t =
      ((p.getX(j) - p.getX(i)) * (p.getZ(i) - p.getZ(m)) -
        (p.getX(m) - p.getX(i)) * (p.getZ(i) - p.getZ(j))) /
      2;
    expect(t).toBeGreaterThan(-1e-3);
    a += t;
  }
  return a;
}

function middles(g: THREE.BufferGeometry): Pt[] {
  const p = g.getAttribute('position');
  const idx = g.getIndex()!;
  return Array.from({ length: idx.count / 3 }, (_, k): Pt => {
    const v = [0, 1, 2].map((n) => idx.getX(3 * k + n));
    return [v.reduce((a, i) => a + p.getX(i), 0) / 3, -v.reduce((a, i) => a + p.getZ(i), 0) / 3];
  });
}
