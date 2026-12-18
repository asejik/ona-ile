import { describe, expect, it } from 'vitest';
import { KEKE } from '../../src/sim/vehicle';
import { Obstacles } from '../../src/world/collision';
import { insideReach, offsetPolygon, roundaboutIslands } from '../../src/world/props';
import { realZone } from './fixtures';

// R2: roundabout islands follow their ring road's real shape, so the ring is never cut off.
const zone = realZone();
const islands = roundaboutIslands(zone);
const rings = zone.roads.filter((r) => r.rb);

/** Distance from a point to the nearest ring road centre line. */
const toRing = (x: number, y: number) => {
  let best = Infinity;
  for (const r of rings) {
    for (let k = 1; k < r.p.length; k++) {
      const [ax, ay] = zone.nodes[r.p[k - 1]!]!;
      const [bx, by] = zone.nodes[r.p[k]!]!;
      const ex = bx - ax;
      const ey = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
      best = Math.min(best, Math.hypot(x - ax - t * ex, y - ay - t * ey));
    }
  }
  return best;
};

describe('polygon offset', () => {
  it('moves a square out or in by d, whichever way round it is given', () => {
    const ccw = [0, 0, 10, 0, 10, 10, 0, 10];
    const cw = [0, 0, 0, 10, 10, 10, 10, 0];
    for (const sq of [ccw, cw]) {
      const out = offsetPolygon(sq, 1);
      expect(Math.min(...out)).toBeCloseTo(-1);
      expect(Math.max(...out)).toBeCloseTo(11);
      expect(insideReach(offsetPolygon(sq, -2), 5, 5)).toBeCloseTo(3);
    }
  });
});

describe('roundabout islands (R2)', () => {
  it('give every island with a ring road its ring’s own shape', () => {
    expect(islands.length).toBeGreaterThanOrEqual(5);
    for (const i of islands) {
      expect(i.poly.length).toBeGreaterThan(40);
      // The centre (where the warden stands) is inside, with room for him and the sign posts.
      expect(i.island).toBeGreaterThan(4);
    }
    // Ajase Ipo Road / Unity Road roundabout is an oval: much wider one way than the other.
    const oval = islands.find((i) => i.name.startsWith('Ajase Ipo Road'))!;
    const xs = oval.poly.filter((_, k) => k % 2 === 0);
    const ys = oval.poly.filter((_, k) => k % 2 === 1);
    const spans = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].sort(
      (a, b) => a - b,
    );
    expect(spans[1]! / spans[0]!).toBeGreaterThan(1.3);
  });

  it('never cover their ring road: the whole island stays inside the road’s inner edge', () => {
    for (const i of islands) {
      const ring = rings.find((r) =>
        r.p.some((n) => Math.hypot(zone.nodes[n]![0] - i.x, zone.nodes[n]![1] - i.y) < i.r * 1.6),
      )!;
      for (let k = 0; k < i.poly.length; k += 2) {
        expect(toRing(i.poly[k]!, i.poly[k + 1]!), i.name).toBeGreaterThan(ring.w / 2);
      }
    }
  });

  it('let the keke drive all the way round every ring without touching the island', () => {
    const solid = new Obstacles({ roundabouts: zone.roundabouts, roads: zone.roads, nodes: zone.nodes });
    for (const r of rings) {
      for (let k = 1; k < r.p.length; k++) {
        const [ax, ay] = zone.nodes[r.p[k - 1]!]!;
        const [bx, by] = zone.nodes[r.p[k]!]!;
        for (const t of [0, 0.5]) {
          const hit = solid.collide(ax + (bx - ax) * t, ay + (by - ay) * t, KEKE.radius);
          expect(hit.hit, `ring road ${r.p[0]}`).toBe(false);
        }
      }
    }
  });
});
