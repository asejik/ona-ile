import { describe, expect, it } from 'vitest';
import { Obstacles } from '../../src/world/collision';
import { Flyovers } from '../../src/world/flyovers';
import { roundaboutIslands } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { MAX_BLADES, lowPosts, pickBlades, placeSignPosts, signText } from '../../src/world/signs';
import { realZone } from './fixtures';

const zone = realZone();
const roads = new RoadNetwork(zone);
const islands = roundaboutIslands(zone);
const buildings = new Obstacles(zone);
const posts = placeSignPosts(zone, roads, islands, (x, y) => buildings.collide(x, y, 0.6).hit);

describe('sign posts (NAV-2, NAV-3)', () => {
  it('nearly every junction gets a post', () => {
    const ordinary = zone.junctions.filter((j) => j.rb === undefined);
    const withPlates = posts.filter((p) => p.plates.length > 0);
    expect(withPlates.length).toBeGreaterThanOrEqual(Math.floor(ordinary.length * 0.9));
  });

  it('corner posts stand off the road and outside buildings, close to their junction', () => {
    const onIsland = (p: { x: number; y: number }) =>
      islands.some((i) => Math.hypot(p.x - i.x, p.y - i.y) < i.island);
    for (const p of posts.filter((p) => !onIsland(p))) {
      expect(roads.nearest(p.x, p.y).dist).toBeGreaterThan(0.8);
      expect(buildings.collide(p.x, p.y, 0.6).hit).toBe(false);
      const near = Math.min(...zone.junctions.map((j) => Math.hypot(j.x - p.x, j.y - p.y)));
      expect(near).toBeLessThan(18);
    }
  });

  it('roundabout posts stand on the island, clear of the warden in the middle', () => {
    for (const isl of islands) {
      const on = posts.filter((p) => Math.hypot(p.x - isl.x, p.y - isl.y) < isl.island);
      for (const p of on) expect(Math.hypot(p.x - isl.x, p.y - isl.y)).toBeGreaterThan(1.2);
    }
    const onIslands = posts.filter((p) => islands.some((i) => Math.hypot(p.x - i.x, p.y - i.y) < i.island));
    expect(onIslands.length).toBeGreaterThanOrEqual(3);
  });

  it('a post carries at most three blades, one per place', () => {
    let blades = 0;
    for (const p of posts) {
      expect(p.blades.length).toBeLessThanOrEqual(MAX_BLADES);
      expect(new Set(p.blades.map((b) => b.to)).size).toBe(p.blades.length);
      blades += p.blades.length;
    }
    expect(blades).toBeGreaterThan(50);
  });

  it('picks the nearest places first', () => {
    const b = pickBlades([
      { h: 0, road: 'A', to: 'Far', d: 700 },
      { h: 90, road: 'B', to: 'Near', d: 100 },
      { h: 180, road: 'C', to: 'Near', d: 150 },
      { h: 270, road: 'D', to: 'Mid', d: 300 },
      { h: 45, road: 'E', to: 'Farther', d: 790 },
      { h: 135, road: 'F' },
    ]);
    expect(b.map((x) => x.to)).toEqual(['Near', 'Mid', 'Far']);
    expect(b[0]!.h).toBeCloseTo(Math.PI / 2, 5);
  });

  it('shortens two-road roundabout names for the blade', () => {
    expect(signText('Ahmadu Bello Way / Sulu Gambari Road Roundabout')).toBe('Ahmadu Bello Way Roundabout');
    expect(signText('Post Office Roundabout')).toBe('Post Office Roundabout');
    expect(signText('Obo Market')).toBe('Obo Market');
  });
});

describe('minimap names', async () => {
  const { shortName } = await import('../../src/ui/minimap');
  it('shortens suffixes so names fit the small map', () => {
    expect(shortName('Sulu Gambari Road')).toBe('Sulu Gambari Rd');
    expect(shortName('Mubo Street')).toBe('Mubo St');
    expect(shortName('Ahmadu Bello Way')).toBe('Ahmadu Bello Way');
  });
});

describe('signs under a flyover', () => {
  const fly = new Flyovers(zone);
  const low = placeSignPosts(
    zone,
    roads,
    islands,
    (x, y) => buildings.collide(x, y, 0.6).hit,
    undefined,
    (x, y) => fly.over(x, y, 2.5),
  );
  const under = low.filter((p) => fly.over(p.x, p.y, 2.5));

  it('stay below the deck: at most three boards a post, all of them still there', () => {
    expect(under.length).toBeGreaterThan(1);
    for (const p of under) expect(p.plates.length + p.blades.length).toBeLessThanOrEqual(3);
    const names = (list: typeof posts) =>
      list.flatMap((p) => [...p.plates.map((x) => x.name), ...p.blades.map((x) => x.to)]).sort();
    // Below the Murtala Muhammad Way flyovers. The Unity Roundabout's island reaches out past its deck, so every
    // post on an island counts, under the deck or beside it.
    for (const name of ['Post Office Roundabout', 'Ajase Ipo Road / Unity Road Roundabout']) {
      const rb = zone.roundabouts.find((b) => b.name === name)!;
      const on = (list: typeof posts) => list.filter((p) => Math.hypot(p.x - rb.x, p.y - rb.y) < rb.r);
      expect(on(under).length).toBeGreaterThan(0);
      expect(names(on(low))).toEqual(names(on(posts)));
    }
  });

  it('do not stand in each other or in the warden', () => {
    const at = [...under, ...islands];
    under.forEach((p, i) =>
      at.forEach((q, j) => {
        if (i !== j) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(1.2);
      }),
    );
  });

  it('share the boards out blades first', () => {
    const plate = (name: string) => ({ name, h: 0 });
    const blade = (to: string) => ({ to, h: 0 });
    const out = lowPosts([plate('A'), plate('B')], [blade('1'), blade('2'), blade('3'), blade('4')]);
    expect(out.map((p) => [p.blades.map((b) => b.to), p.plates.map((x) => x.name)])).toEqual([
      [['1', '2', '3'], []],
      [['4'], ['A', 'B']],
    ]);
  });
});
