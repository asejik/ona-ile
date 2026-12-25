import { describe, expect, it } from 'vitest';
import { Obstacles, areaPolygons } from '../../src/world/collision';
import { Flyovers } from '../../src/world/flyovers';
import { furnishTile } from '../../src/world/furnish';
import { roundaboutIslands } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { TileStreamer, tileDistance, tileKey, tilesNear } from '../../src/world/tiles';
import { parseZone, type ZoneArea } from '../../src/world/zone';
import zoneJson from '../fixtures/zones/zone1-post-office.json?raw';
import { realTiles, realZone } from './fixtures';

const index = parseZone(JSON.parse(zoneJson));
const tiles = realTiles();
const size = index.tiles!.size;
const fly = new Flyovers(index);

describe('tile geometry (Map C1)', () => {
  it('measures the distance to a tile and finds the tiles near a point', () => {
    expect(tileDistance(10, 10, 0, 0, 250)).toBe(0);
    expect(tileDistance(-30, 10, 0, 0, 250)).toBe(30);
    expect(tileDistance(-30, -40, 0, 0, 250)).toBe(50);
    const near = tilesNear(125, 125, 100, 250).map(([c, r]) => tileKey(c, r));
    expect(near).toEqual(['0,0']);
    expect(tilesNear(0, 0, 10, 250)).toHaveLength(4);
  });
});

describe('the tiled zone file', () => {
  it('has an index with no per-area data and a file for every listed tile', () => {
    expect(index.buildings).toHaveLength(0);
    expect(index.trees).toHaveLength(0);
    expect(index.tiles!.keys.length).toBe(tiles.size);
    for (const [c, r] of index.tiles!.keys) expect(tiles.has(tileKey(c, r))).toBe(true);
  });

  it('puts every building, wall, tree and landmark in the tile of its centre', () => {
    for (const [k, a] of tiles) {
      const [c, r] = k.split(',').map(Number) as [number, number];
      const inTile = (x: number, y: number) => tileDistance(x, y, c, r, size) === 0;
      for (const b of a.buildings) {
        const n = (b.length - 1) / 2;
        let x = 0;
        let y = 0;
        for (let i = 0; i < n; i++) {
          x += b[1 + 2 * i]!;
          y += b[2 + 2 * i]!;
        }
        expect(inTile(x / n, y / n)).toBe(true);
      }
      for (const w of [...a.walls, ...a.gates])
        expect(inTile((w[0] + w[2]) / 2, (w[1] + w[3]) / 2)).toBe(true);
      for (const t of [...a.trees, ...a.canopies, ...a.stalls]) expect(inTile(t[0], t[1])).toBe(true);
      for (const [bi] of a.worship) expect(a.buildings[bi]).toBeDefined();
      expect(a.fronts).toHaveLength(a.buildings.length);
    }
  });

  it('merges back into the whole zone', () => {
    const z = realZone();
    expect(z.buildings.length).toBeGreaterThan(9000);
    expect(z.worship.length).toBeGreaterThanOrEqual(7);
    for (const [bi] of z.worship) expect(z.buildings[bi]).toBeDefined();
  });
});

describe('furnishing a tile', () => {
  const roads = new RoadNetwork(index);
  const islands = roundaboutIslands(index);
  /** A furnisher that has loaded `keys` (in that order) into its collision grid. */
  const furnisher = (keys: string[]) => {
    const solid = new Obstacles(index);
    const loaded = new Map<string, ZoneArea>();
    for (const k of keys) {
      loaded.set(k, tiles.get(k)!);
      solid.addGroup(k, areaPolygons(tiles.get(k)!));
    }
    return (c: number, r: number) =>
      furnishTile(
        { zone: index, roads, islands, fly, solid, size, area: (cc, rr) => loaded.get(tileKey(cc, rr)) },
        tiles.get(tileKey(c, r))!,
        c,
        r,
      );
  };
  // The tile with the most kiosk-worthy road: Unity Road crosses it.
  const busiest = [...tiles.keys()].sort(
    (a, b) => tiles.get(b)!.buildings.length - tiles.get(a)!.buildings.length,
  )[0]!;
  const [bc, br] = busiest.split(',').map(Number) as [number, number];
  const ring = [...tiles.keys()].filter((k) => {
    const [c, r] = k.split(',').map(Number) as [number, number];
    return Math.abs(c - bc) <= 1 && Math.abs(r - br) <= 1;
  });

  it('comes out the same whatever order the tiles loaded in, and whatever else is loaded', () => {
    const a = furnisher(ring)(bc, br);
    const b = furnisher([...ring].reverse())(bc, br);
    const c = furnisher([...tiles.keys()])(bc, br);
    expect(b.kiosks).toEqual(a.kiosks);
    expect(b.posts).toEqual(a.posts);
    expect(b.trees).toEqual(a.trees);
    expect(c.kiosks).toEqual(a.kiosks);
    expect(c.posts).toEqual(a.posts);
    expect(c.trees).toEqual(a.trees);
  });

  it('keeps its props inside the tile, clear of buildings and of each other', () => {
    const all = furnisher([...tiles.keys()]);
    const solid = new Obstacles(realZone());
    let kiosks = 0;
    let posts = 0;
    for (const k of tiles.keys()) {
      const [c, r] = k.split(',').map(Number) as [number, number];
      const f = all(c, r);
      kiosks += f.kiosks.length;
      posts += f.posts.length;
      for (const kk of f.kiosks) {
        const cx = (kk.poly[0]! + kk.poly[4]!) / 2;
        const cy = (kk.poly[1]! + kk.poly[5]!) / 2;
        expect(tileDistance(cx, cy, c, r, size)).toBe(0);
        expect(solid.collide(cx, cy, 1.5).hit).toBe(false);
        for (const p of f.posts) expect(Math.hypot(p.x - cx, p.y - cy)).toBeGreaterThan(1.5);
      }
    }
    // 120 before tiling; kiosks now keep off junction corners (the posts' place) and tree trunks.
    expect(kiosks).toBeGreaterThan(90);
    // Every junction still gets its post, as before tiling (signs.test.ts checks the 90% rule on the whole zone).
    expect(posts).toBeGreaterThanOrEqual(Math.floor(realZone().junctions.length * 0.9));
  });
});

describe('TileStreamer', () => {
  const make = () => {
    const log: string[] = [];
    const s = new TileStreamer<string>(
      index.tiles!,
      { furnish: 300, drop: 450, data: 660, keep: 1000 },
      {
        fetch: async (c, r) => tiles.get(tileKey(c, r))!,
        loaded: (k) => log.push(`load ${k}`),
        furnish: (k) => {
          log.push(`furnish ${k}`);
          return k;
        },
        unfurnish: (k) => log.push(`drop ${k}`),
      },
    );
    return { s, log };
  };
  const settle = async (s: TileStreamer<string>, x: number, y: number) => {
    for (let i = 0; i < 20; i++) {
      s.update(x, y);
      await new Promise((r) => setTimeout(r, 0));
    }
    s.update(x, y);
  };

  it('furnishes the tiles near the keke once their neighbours have data, and drops them far away', async () => {
    const { s, log } = make();
    expect(s.ready(0, 0)).toBe(false);
    await settle(s, 0, 0);
    expect(s.ready(0, 0)).toBe(true);
    const near = tilesNear(0, 0, 300, size).filter(([c, r]) => tiles.has(tileKey(c, r)));
    expect(s.furnishedCount).toBe(near.length);
    // Never furnished before all its existing neighbours arrived.
    for (const line of log.filter((l) => l.startsWith('furnish'))) {
      const [c, r] = line.slice(8).split(',').map(Number) as [number, number];
      const at = log.indexOf(line);
      for (let dc = -1; dc <= 1; dc++)
        for (let dr = -1; dr <= 1; dr++) {
          const n = tileKey(c + dc, r + dr);
          if (tiles.has(n)) expect(log.indexOf(`load ${n}`)).toBeLessThan(at);
        }
    }
    await settle(s, 1100, 900);
    expect(log).toContain('drop 0,0');
    expect(s.ready(1100, 900)).toBe(true);
  });

  it('furnishes the tiles around the keke at once and the others a few an update, nearest first (C3b)', async () => {
    const order: string[] = [];
    const s = new TileStreamer<string>(
      index.tiles!,
      { furnish: 380, drop: 530, data: 740, keep: 1080 },
      {
        fetch: async (c, r) => tiles.get(tileKey(c, r))!,
        furnish: (k) => {
          order.push(k);
          return k;
        },
        unfurnish: () => undefined,
        furnishPerUpdate: 1,
      },
    );
    // Everything it needs is here already, so only the limit spreads the work.
    await Promise.all(tilesNear(10, 10, 1000, size).map(([c, r]) => s.request(c, r, true)));
    const here = tilesNear(10, 10, 380, size).filter(([c, r]) => tiles.has(tileKey(c, r)));
    const around = here.filter(([c, r]) => Math.abs(c) <= 1 && Math.abs(r) <= 1);
    expect(here.length).toBeGreaterThan(around.length + 2);
    s.update(10, 10);
    for (const [c, r] of around) expect(s.ready((c + 0.5) * size, (r + 0.5) * size)).toBe(true);
    expect(s.furnishedCount).toBe(around.length + 1);
    s.update(10, 10);
    expect(s.furnishedCount).toBe(around.length + 2);
    expect(order[0]).toBe('0,0');
  });

  it('ensure() furnishes tiles away from the keke', async () => {
    const { s } = make();
    await s.ensure([{ x: -1000, y: -800 }], 100);
    expect(s.ready(-1000, -800)).toBe(true);
  });

  it('tries a failed tile again later instead of giving up', async () => {
    let fail = true;
    const s = new TileStreamer<string>(
      index.tiles!,
      { furnish: 100, drop: 200, data: 400, keep: 800 },
      {
        fetch: async (c, r) => {
          if (fail) throw new Error('offline');
          return tiles.get(tileKey(c, r))!;
        },
        furnish: (k) => k,
        unfurnish: () => undefined,
      },
    );
    await settle(s, 0, 0);
    expect(s.ready(0, 0)).toBe(false);
    fail = false;
    for (let i = 0; i < 6; i++) await settle(s, 0, 0);
    expect(s.ready(0, 0)).toBe(true);
  });
});

describe('kiosks and filling stations', () => {
  it('keeps kiosks off the forecourts', () => {
    const zone = realZone();
    const solid = new Obstacles(index);
    for (const [k, a] of tiles) solid.addGroup(k, areaPolygons(a));
    const roads = new RoadNetwork(index);
    const islands = roundaboutIslands(index);
    const area = (c: number, r: number) => tiles.get(tileKey(c, r));
    for (const [k, a] of tiles) {
      const [c, r] = k.split(',').map(Number) as [number, number];
      const f = furnishTile({ zone: index, roads, islands, fly, solid, size, area }, a, c, r);
      for (const kk of f.kiosks) {
        const x = (kk.poly[0]! + kk.poly[4]!) / 2;
        const y = (kk.poly[1]! + kk.poly[5]!) / 2;
        for (const [cx, cy, ux, uy, ha, hb] of zone.canopies) {
          const s = (x - cx) * ux + (y - cy) * uy;
          const t = -(x - cx) * uy + (y - cy) * ux;
          expect(Math.abs(s) < ha + 3 && Math.abs(t) < hb + 3).toBe(false);
        }
      }
    }
  });
});
