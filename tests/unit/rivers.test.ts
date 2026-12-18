import { describe, expect, it } from 'vitest';
import { KEKE } from '../../src/sim/vehicle';
import { Obstacles } from '../../src/world/collision';
import { CHANNEL, Channels, densify, findBridges, lineDist, riverObstacles } from '../../src/world/rivers';
import { Terrain } from '../../src/world/terrain';
import { realZone } from './fixtures';

// R3a: rivers run in channels cut into the ground, and the roads cross them on bridges with parapets.
type Pt = [number, number];
const zone = realZone();
const raw = new Terrain(zone.terrain);
const terrain = new Terrain(zone.terrain, 250, new Channels(zone.rivers));
const bridges = findBridges(zone, (x, y) => terrain.cutAt(x, y));
const crossings = bridges.filter((b) => b.crossing);
terrain.setBridges(bridges);
const solid = new Obstacles({ roundabouts: [] }, riverObstacles(zone, bridges, KEKE.radius));
const roadPts = (i: number): Pt[] => zone.roads[i]!.p.map((n) => [zone.nodes[n]![0], zone.nodes[n]![1]]);
const [bx0, by0, bx1, by1] = zone.bounds;
const inZone = (x: number, y: number) => x > bx0 && x < bx1 && y > by0 && y < by1;
const nearRoad = (x: number, y: number, m: number) =>
  zone.roads.some((r, i) => lineDist(x, y, roadPts(i)) < r.w / 2 + m);

describe('river channels', () => {
  it('are deepest along the river and fade out a little way off', () => {
    const ch = new Channels([
      {
        w: 8,
        p: [
          [0, 0],
          [100, 0],
        ],
      },
    ]);
    expect(ch.depth(50, 0)).toBe(CHANNEL.depth);
    expect(ch.depth(50, CHANNEL.full)).toBe(CHANNEL.depth);
    expect(ch.depth(50, (CHANNEL.full + CHANNEL.edge) / 2)).toBeCloseTo(CHANNEL.depth / 2);
    expect(ch.depth(50, CHANNEL.edge)).toBe(0);
    expect(ch.depth(50, 500)).toBe(0);
  });

  it('cut zone 1’s rivers into the ground, and leave the rest of it alone', () => {
    for (const river of zone.rivers) {
      for (const [x, y] of river.p) {
        if (!inZone(x, y) || nearRoad(x, y, 30)) continue;
        expect(raw.heightAt(x, y) - terrain.groundAt(x, y)).toBeGreaterThan(2);
      }
    }
    for (const [x, y] of zone.nodes) {
      if (zone.rivers.some((r) => lineDist(x, y, r.p) < 60)) continue;
      expect(terrain.heightAt(x, y)).toBe(raw.heightAt(x, y));
    }
  });

  it('give the ground mesh the same heights the game stands things on', () => {
    const g = zone.terrain!;
    const [i, j, w] = [60, 60, 40];
    const h: number[] = [];
    for (let r = 0; r < w; r++) for (let c = 0; c < w; c++) h.push(g.h[(j + r) * g.cols + i + c]!);
    const carved = terrain.carve({ i, j, w, h });
    let cut = 0;
    for (let k = 0; k < h.length; k++) {
      const x = g.x0 + (i + (k % w)) * g.step;
      const y = g.y0 + (j + Math.floor(k / w)) * g.step;
      expect(carved.h[k]!).toBeCloseTo(terrain.groundAt(x, y), 1);
      if (carved.h[k]! < h[k]! - 0.5) cut++;
    }
    // The patch has a river in it.
    expect(cut).toBeGreaterThan(5);
  });
});

describe('river bridges', () => {
  it('carry every road over every river it crosses', () => {
    // Old Yidi Road, Ibrahim Taiwo Road, Unity Road and Emir's Road (each way of the last three), and three
    // unnamed roads.
    expect(crossings.length).toBe(10);
    const names = new Set(crossings.map((b) => zone.roads[b.road]!.n).filter(Boolean));
    expect([...names].sort()).toEqual(["Emir's Road", 'Ibrahim Taiwo Road', 'Old Yidi Road', 'Unity Road']);
  });

  it('keep the road at its old height over the river, well above the water', () => {
    for (const b of crossings) {
      const [x, y] = b.at;
      expect(terrain.heightAt(x, y)).toBeCloseTo(raw.heightAt(x, y), 5);
      expect(terrain.heightAt(x, y) - terrain.groundAt(x, y)).toBeGreaterThan(2.5);
    }
  });

  it('let the roads that join them leave at the deck’s height', () => {
    const joining = bridges.filter((b) => !b.crossing);
    expect(joining.length).toBeGreaterThan(0);
    for (const b of joining) {
      // It starts on a crossing's deck, level with it.
      expect(crossings.some((c) => lineDist(b.pts[0]![0], b.pts[0]![1], c.pts) <= c.hw)).toBe(true);
      expect(terrain.heightAt(...b.pts[0]!)).toBeCloseTo(raw.heightAt(...b.pts[0]!), 5);
    }
  });

  it('meet the road smoothly at both ends', () => {
    for (const b of bridges) {
      const line = densify(b.pts, 0.5);
      let prev = terrain.heightAt(...line[0]!);
      for (const p of line) {
        const h = terrain.heightAt(...p);
        expect(Math.abs(h - prev), zone.roads[b.road]!.n).toBeLessThan(0.2);
        prev = h;
      }
      // Just past each end, the road on the ground is where the deck left off.
      for (const [end, before] of [
        [b.pts[0]!, b.pts[1]!],
        [b.pts[b.pts.length - 1]!, b.pts[b.pts.length - 2]!],
      ] as const) {
        const l = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
        const out: Pt = [end[0] + ((end[0] - before[0]) / l) * 1, end[1] + ((end[1] - before[1]) / l) * 1];
        expect(Math.abs(terrain.heightAt(...out) - terrain.heightAt(...end))).toBeLessThan(0.2);
      }
    }
  });

  it('have parapets the keke can’t drive through, on every outer edge over the water', () => {
    for (const b of crossings) expect(b.parapets.length, zone.roads[b.road]!.n).toBeGreaterThan(0);
    for (const b of bridges) {
      for (const run of b.parapets) {
        const [x, y] = run[Math.floor(run.length / 2)]!;
        expect(solid.collide(x, y, KEKE.radius).hit).toBe(true);
      }
    }
  });
});

describe('what the keke can drive on', () => {
  it('nothing new blocks any road: every road (so every pickup, notebook place and the workshop) is clear', () => {
    zone.roads.forEach((_, i) => {
      for (const [x, y] of densify(roadPts(i), 2)) {
        expect(solid.collide(x, y, KEKE.radius).hit, `road ${i} at ${x.toFixed(0)}, ${y.toFixed(0)}`).toBe(
          false,
        );
      }
    });
  });

  it('the water itself is solid away from the roads', () => {
    let tried = 0;
    for (const river of zone.rivers)
      for (const [[ax, ay], [cx, cy]] of pairs(densify(river.p, 10))) {
        // Between the water's pieces, not on their edges.
        const [x, y] = [ax + (cx - ax) * 0.37, ay + (cy - ay) * 0.37];
        if (!inZone(x, y) || nearRoad(x, y, 20)) continue;
        tried++;
        expect(solid.collide(x, y, KEKE.radius).hit).toBe(true);
      }
    expect(tried).toBeGreaterThan(100);
  });
});

function pairs<T>(list: readonly T[]): [T, T][] {
  return list.slice(1).map((v, k) => [list[k]!, v]);
}
