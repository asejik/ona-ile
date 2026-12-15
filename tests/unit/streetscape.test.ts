import { describe, expect, it } from 'vitest';
import { Obstacles } from '../../src/world/collision';
import { realZone } from './fixtures';

// Shop fronts and compound walls are computed at build time (tools/build_zone.py).
const zone = realZone();

/** Every road segment as [ax, ay, bx, by, half width], flat. */
const segs: number[] = [];
for (const r of zone.roads) {
  for (let i = 0; i + 1 < r.p.length; i++) {
    segs.push(...zone.nodes[r.p[i]!]!, ...zone.nodes[r.p[i + 1]!]!, r.w / 2);
  }
}

/** Distance from (x, y) to the nearest road's edge. */
function roadEdgeDist(x: number, y: number): number {
  let best = Infinity;
  for (let k = 0; k < segs.length; k += 5) {
    const ax = segs[k]!;
    const ay = segs[k + 1]!;
    const dx = segs[k + 2]! - ax;
    const dy = segs[k + 3]! - ay;
    // Far segments can't be nearest; skip them cheaply.
    if (Math.abs(x - ax) > 80 + Math.abs(dx) || Math.abs(y - ay) > 80 + Math.abs(dy)) continue;
    const L = dx * dx + dy * dy;
    const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) - segs[k + 4]!);
  }
  return best;
}

describe('streetscape (map B2a)', () => {
  it('marks shop fronts on some buildings, one mask per building', () => {
    expect(zone.fronts).toHaveLength(zone.buildings.length);
    const shops = zone.fronts.filter((m) => m > 0).length;
    expect(shops).toBeGreaterThan(300);
    // Most buildings are houses.
    expect(shops).toBeLessThan(zone.buildings.length / 4);
  });

  it('puts compound walls and their gates beside the roads, never on them', () => {
    expect(zone.walls.length).toBeGreaterThan(1000);
    expect(zone.gates.length).toBeGreaterThan(500);
    for (const [x0, y0, x1, y1] of [...zone.walls, ...zone.gates]) {
      for (const t of [0, 0.5, 1]) {
        expect(roadEdgeDist(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)).toBeGreaterThan(1.2);
      }
      expect(Math.hypot(x1 - x0, y1 - y0)).toBeGreaterThanOrEqual(1.4);
    }
  });

  it('makes compound walls solid', () => {
    const obstacles = new Obstacles(zone);
    const [x0, y0, x1, y1] = zone.walls[0]!;
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    expect(obstacles.collide(mx, my, 0.5).hit).toBe(true);
  });
});
