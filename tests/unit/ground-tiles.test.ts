import { describe, expect, it } from 'vitest';
import { buildRoadTile, roadsByTile, splitAtTiles } from '../../src/render/world';
import { Potholes } from '../../src/sim/potholes';
import { RoadNetwork } from '../../src/world/roads';
import { Terrain } from '../../src/world/terrain';
import { parseZone, wholeGrids, type ZoneArea } from '../../src/world/zone';
import zoneJson from '../../public/zones/zone1-post-office.json?raw';
import { realTiles, realZone } from './fixtures';

// Map C2a: the ground's heights, land cover, junctions and potholes come in the tiles.
const index = parseZone(JSON.parse(zoneJson));
const tiles = realTiles();
const size = index.tiles!.size;
const zone = realZone();
const keyOf = (k: string) => k.split(',').map(Number) as [number, number];

/** A terrain with only the patches of `keys` loaded. */
function patchedTerrain(keys: Iterable<string>): Terrain {
  const t = new Terrain(index.terrainGrid, size);
  for (const k of keys) {
    const h = tiles.get(k)?.heights;
    if (h) t.addPatch(...keyOf(k), h);
  }
  return t;
}

const neighbours = (k: string) => {
  const [c, r] = keyOf(k);
  const out: string[] = [];
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) out.push(`${c + dc},${r + dr}`);
  return out;
};

describe('the ground in tiles (Map C2a)', () => {
  it('keeps only the grids’ shape in the index; every tile under the ground has its patch', () => {
    expect(index.terrain).toBeNull();
    expect(index.cover).toBeNull();
    expect(index.terrainGrid!.step).toBe(20);
    expect(index.junctions).toHaveLength(0);
    expect(index.potholes).toHaveLength(0);
    const g = index.terrainGrid!;
    for (let j = 0; j < g.rows - 1; j++) {
      for (let i = 0; i < g.cols - 1; i++) {
        const k = `${Math.floor((g.x0 + i * g.step) / size)},${Math.floor((g.y0 + j * g.step) / size)}`;
        expect(tiles.get(k)?.heights, k).toBeDefined();
        expect(tiles.get(k)?.landCover, k).toBeDefined();
      }
    }
  });

  it('patches agree where they overlap, and merge back into whole grids', () => {
    const g = index.terrainGrid!;
    const seen = new Map<number, number>();
    for (const a of tiles.values()) {
      const p = a.heights;
      if (!p) continue;
      p.h.forEach((v, k) => {
        const at = (p.j + Math.floor(k / p.w)) * g.cols + p.i + (k % p.w);
        if (seen.has(at)) expect(seen.get(at)).toBe(v);
        seen.set(at, v);
      });
    }
    expect(seen.size).toBe(g.cols * g.rows);
    const whole = wholeGrids(index, tiles.values());
    expect(whole.terrain!.h).toHaveLength(g.cols * g.rows);
    expect(whole.cover!.c).toHaveLength(index.coverGrid!.cols * index.coverGrid!.rows);
  });

  it('gives the same height from a tile and its neighbours as from the whole grid', () => {
    const whole = new Terrain(zone.terrain);
    let checked = 0;
    for (const k of tiles.keys()) {
      const [c, r] = keyOf(k);
      const t = patchedTerrain(neighbours(k));
      for (let n = 0; n < 12; n++) {
        const x = (c + ((n * 0.37) % 1)) * size;
        const y = (r + ((n * 0.61) % 1)) * size;
        expect(t.heightAt(x, y)).toBeCloseTo(whole.heightAt(x, y), 6);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('roads cut into tiles (Map C2a)', () => {
  it('splits a line where it crosses a tile edge, so each piece lies in one tile', () => {
    const pts = splitAtTiles(
      [
        [-10, 5],
        [260, 300],
      ],
      250,
    );
    expect(pts[0]).toEqual([-10, 5]);
    expect(pts.at(-1)).toEqual([260, 300]);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!;
      const [bx, by] = pts[i]!;
      const c = Math.floor((ax + bx) / 2 / 250);
      const r = Math.floor((ay + by) / 2 / 250);
      for (const [x, y] of [pts[i - 1]!, pts[i]!])
        expect(
          x >= c * 250 - 1e-6 &&
            x <= (c + 1) * 250 + 1e-6 &&
            y >= r * 250 - 1e-6 &&
            y <= (r + 1) * 250 + 1e-6,
        ).toBe(true);
    }
    expect(pts).toHaveLength(5);
  });

  it('lists every road and node under some tile', () => {
    const byTile = roadsByTile(zone, size);
    const roads = new Set([...byTile.roads.values()].flat());
    expect(roads.size).toBe(zone.roads.length);
    expect([...byTile.nodes.values()].flat()).toHaveLength(zone.nodes.length);
  });

  it('builds a tile’s roads the same whatever else is loaded', () => {
    const roads = new RoadNetwork(zone);
    const byTile = roadsByTile(zone, size);
    const all = patchedTerrain(tiles.keys());
    let built = 0;
    for (const k of ['0,0', '1,0', '-2,1', '2,-1']) {
      const [c, r] = keyOf(k);
      const args = [byTile.roads.get(k) ?? [], byTile.nodes.get(k) ?? []] as const;
      const a = buildRoadTile(zone, roads, patchedTerrain(neighbours(k)), c, r, size, ...args);
      const b = buildRoadTile(zone, roads, all, c, r, size, ...args);
      expect(a).toEqual(b);
      built += a.mn.p.length + a.mj.p.length;
    }
    expect(built).toBeGreaterThan(0);
  });
});

describe('potholes in tiles (Map C2a)', () => {
  it('come and go with their tiles, still clear of the stops', () => {
    const p = new Potholes([], [{ x: 0, y: 0 }]);
    p.add('0,0', [
      [1, 0, 0.8, 0],
      [40, 0, 0.8, 1],
    ]);
    p.add('1,0', [[300, 0, 0.8, 0]]);
    expect(p.list).toEqual([
      [40, 0, 0.8, 1],
      [300, 0, 0.8, 0],
    ]);
    expect(p.at(40, 0)).not.toBeNull();
    p.remove('0,0');
    expect(p.at(40, 0)).toBeNull();
    expect(p.list).toEqual([[300, 0, 0.8, 0]]);
  });

  it('are all in the tiles, each in the tile of its centre', () => {
    let n = 0;
    for (const [k, a] of tiles as Map<string, ZoneArea>) {
      const [c, r] = keyOf(k);
      for (const [x, y] of a.potholes) {
        expect([Math.floor(x / size), Math.floor(y / size)]).toEqual([c, r]);
        n++;
      }
      for (const j of a.junctions) expect([Math.floor(j.x / size), Math.floor(j.y / size)]).toEqual([c, r]);
    }
    expect(n).toBe(zone.potholes.length);
    expect(n).toBeGreaterThan(50);
  });
});
