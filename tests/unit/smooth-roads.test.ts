import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { junctionCorners } from '../../src/render/corners';
import { drape } from '../../src/render/drape';
import { buildRoadTile, createRoadLayers, roadsByTile } from '../../src/render/world';
import { Flyovers } from '../../src/world/flyovers';
import { RoadNetwork } from '../../src/world/roads';
import { Terrain } from '../../src/world/terrain';
import { realZone, tinyZone } from './fixtures';

type Pt = readonly [number, number];
const zone = realZone();
const roads = new RoadNetwork(zone);
const terrain = new Terrain(zone.terrain);
const SIZE = 250;
const byTile = roadsByTile(zone, SIZE);
/** Every tile of the zone: hills, main roads, side streets, junctions and the flyover's ramps. */
const built = [...byTile.roads.keys()].map((k) => {
  const [c, r] = k.split(',').map(Number) as [number, number];
  return buildRoadTile(
    zone,
    roads,
    terrain,
    c,
    r,
    SIZE,
    byTile.roads.get(k) ?? [],
    byTile.nodes.get(k) ?? [],
  );
});

/** A layer's triangles as world corners (x, y, height). */
function* triangles(p: readonly number[]): Generator<[number, number, number][]> {
  for (let i = 0; i < p.length; i += 9)
    yield [0, 3, 6].map((k): [number, number, number] => [p[i + k]!, -p[i + k + 2]!, p[i + k + 1]!]);
}
const area = (p: readonly Pt[]) =>
  p.reduce((s, [x, y], i) => {
    const [u, v] = p[(i + 1) % p.length]!;
    return s + (x * v - u * y) / 2;
  }, 0);

describe('smooth roads', () => {
  it('lie just above the ground all over, so it never shows through', () => {
    let checked = 0;
    let low = Infinity;
    let high = -Infinity;
    for (const tile of built) {
      for (const k of ['sh', 'mn', 'mj', 'gc', 'gd', 'da'] as const) {
        for (const [a, b, c] of triangles(tile[k].p)) {
          for (const [u, v] of [
            [1 / 3, 1 / 3],
            [0.5, 0.5],
            [0.5, 0],
            [0, 0.5],
          ] as const) {
            const w = 1 - u - v;
            const at = [0, 1, 2].map((i) => a![i]! * w + b![i]! * u + c![i]! * v);
            const above = at[2]! - terrain.heightAt(at[0]!, at[1]!);
            low = Math.min(low, above);
            high = Math.max(high, above);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100_000);
    expect(low).toBeGreaterThan(0.005);
    expect(high).toBeLessThan(0.08);
  });

  it('face up, and are not pulled towards the camera, which hid the medians until you were close', () => {
    for (const tile of built)
      for (const layer of Object.values(tile))
        for (const t of triangles(layer.p))
          expect(area(t.map(([x, y]): Pt => [x, y]))).toBeGreaterThan(-1e-6);
    for (const o of createRoadLayers().objects)
      expect(((o as THREE.Mesh).material as THREE.Material).polygonOffset).toBe(false);
  });

  it('keep their earth shoulders and drains down on the ground beside a flyover’s ramps', () => {
    const raised = new Terrain(zone.terrain);
    raised.setFlyovers(new Flyovers(zone));
    const tiles = new Set(
      zone.roads.flatMap((r) =>
        r.rise ? r.p.map((n) => zone.nodes[n]!.map((v) => Math.floor(v / SIZE)).join(',')) : [],
      ),
    );
    let checked = 0;
    for (const k of tiles) {
      const [c, r] = k.split(',').map(Number) as [number, number];
      const args = [byTile.roads.get(k) ?? [], byTile.nodes.get(k) ?? []] as const;
      const tile = buildRoadTile(zone, roads, raised, c, r, SIZE, ...args);
      for (const layer of ['sh', 'gc', 'gd'] as const)
        for (const t of triangles(tile[layer].p))
          for (const [x, y, h] of t) {
            expect(h - terrain.heightAt(x, y)).toBeLessThan(0.06);
            checked++;
          }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('have no drain across a road', () => {
    let drains = 0;
    for (const tile of built) {
      for (const t of triangles(tile.gc.p)) {
        const [x, y] = [0, 1].map((i) => (t[0]![i]! + t[1]![i]! + t[2]![i]!) / 3) as [number, number];
        expect(roads.nearest(x, y, 0).dist).toBeGreaterThan(0);
        drains++;
      }
    }
    expect(drains).toBeGreaterThan(5000);
  });
});

describe('drape', () => {
  const grid = zone.terrain!;

  it('cuts a shape into pieces that each lie on one triangle of the ground, and loses none of it', () => {
    const [x, y] = [grid.x0 + 130, grid.y0 + 90];
    const quad: Pt[] = [
      [x, y],
      [x + 47, y + 13],
      [x + 39, y + 31],
      [x - 8, y + 18],
    ];
    let sum = 0;
    let pieces = 0;
    drape(quad, grid, (p) => {
      sum += area(p);
      pieces++;
      const cell = (f: (q: Pt) => number) => {
        const v = p.map(f);
        return Math.floor(Math.max(...v) - 1e-6) - Math.floor(Math.min(...v) + 1e-6);
      };
      expect(cell((q) => (q[0] - grid.x0) / grid.step)).toBeLessThanOrEqual(0);
      expect(cell((q) => (q[1] - grid.y0) / grid.step)).toBeLessThanOrEqual(0);
      expect(cell((q) => (q[0] - grid.x0 - q[1] + grid.y0) / grid.step)).toBeLessThanOrEqual(0);
    });
    expect(pieces).toBeGreaterThan(4);
    expect(sum).toBeCloseTo(area(quad), 6);
  });

  it('leaves a shape whole where the ground is flat', () => {
    const seen: (readonly Pt[])[] = [];
    const quad: Pt[] = [
      [0, 0],
      [90, 0],
      [90, 9],
      [0, 9],
    ];
    drape(quad, null, (p) => seen.push(p));
    expect(seen).toEqual([quad]);
  });
});

describe('junction corners', () => {
  it('round off all four corners where two roads cross, starting from the junction', () => {
    const tiny = tinyZone();
    const net = new RoadNetwork(tiny);
    const corners = junctionCorners(net, tiny.nodes, 1);
    expect(corners).toHaveLength(4);
    for (const c of corners) {
      expect(c[0]).toEqual(tiny.nodes[1]);
      // Out past the square corner between the two edges, but not far.
      const furthest = Math.max(...c.map(([x, y]) => net.nearest(x, y).dist));
      expect(furthest).toBeLessThan(1.6);
      const inside = Math.min(...c.map(([x, y]) => Math.hypot(Math.abs(x) - 4, Math.abs(y) - 5)));
      expect(inside).toBeGreaterThan(0.5);
    }
  });

  it('leave a plain bend and a road’s end alone', () => {
    const tiny = tinyZone();
    const net = new RoadNetwork(tiny);
    for (const n of [0, 5]) expect(junctionCorners(net, tiny.nodes, n)).toEqual([]);
  });

  it('add only a small patch of asphalt anywhere in the real zone', () => {
    let count = 0;
    zone.nodes.forEach((_, i) => {
      for (const c of junctionCorners(roads, zone.nodes, i)) {
        count++;
        for (const [x, y] of c) expect(roads.nearest(x, y).dist).toBeLessThan(6);
      }
    });
    expect(count).toBeGreaterThan(200);
  });
});
