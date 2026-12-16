import { describe, expect, it } from 'vitest';
import { Obstacles } from '../../src/world/collision';
import {
  type Box,
  boxCorners,
  canopyParts,
  churchTower,
  dome,
  mosqueParts,
  prism,
  ring,
  stallParts,
} from '../../src/world/landmarks';
import { fitRect } from '../../src/world/roofs';
import { realZone } from './fixtures';

/** Normal and middle of each triangle in a flat [x, y, z] list. */
function faces(t: number[]): { n: number[]; m: number[]; area: number }[] {
  const out: { n: number[]; m: number[]; area: number }[] = [];
  for (let i = 0; i < t.length; i += 9) {
    const a = t.slice(i, i + 3);
    const b = t.slice(i + 3, i + 6);
    const c = t.slice(i + 6, i + 9);
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const n = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    out.push({
      n,
      m: [0, 1, 2].map((k) => (a[k]! + b[k]! + c[k]!) / 3),
      area: Math.hypot(n[0]!, n[1]!, n[2]!) / 2,
    });
  }
  return out;
}

/** Every face points away from the axis through (cx, cy) or up/down at a cap. */
function facesOutward(t: number[], cx: number, cy: number, zMid: number): boolean {
  return faces(t).every(
    ({ n, m }) => n[0]! * (m[0]! - cx) + n[1]! * (m[1]! - cy) + n[2]! * (m[2]! - zMid) > 0,
  );
}

const house = fitRect([0, 0, 20, 0, 20, 12, 0, 12]);

describe('landmark shapes', () => {
  it('builds prisms and domes facing outward, with no flat triangles', () => {
    const p = prism(ring(5, 5, 2, 8), 0, 6, true);
    expect(facesOutward(p, 5, 5, 3)).toBe(true);
    const d = dome(0, 0, 4, 10);
    expect(facesOutward(d, 0, 0, 10)).toBe(true);
    for (const f of faces(d)) expect(f.area).toBeGreaterThan(1e-4);
    // Half a sphere: it rises 1.1 times its radius and stays inside its circle.
    const zs = d.filter((_, i) => i % 3 === 2);
    expect(Math.max(...zs)).toBeCloseTo(14.4, 5);
    for (let i = 0; i < d.length; i += 3) expect(Math.hypot(d[i]!, d[i + 1]!)).toBeLessThanOrEqual(4 + 1e-9);
  });

  it('puts a dome on the roof and a minaret well above it at a corner', () => {
    const m = mosqueParts(house, 6);
    expect(m.tip).toBeGreaterThan(6 + 8);
    // The dome stays inside the footprint and sits on the roof.
    const xs = m.green.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-0.01);
    expect(Math.max(...xs)).toBeLessThanOrEqual(20.01);
    expect(Math.min(...m.green.filter((_, i) => i % 3 === 2))).toBeGreaterThanOrEqual(6);
    // The minaret shaft reaches the ground.
    expect(Math.min(...m.white.filter((_, i) => i % 3 === 2))).toBeLessThan(0);
  });

  it('stands a church tower with a cross at one end, above the roof', () => {
    const t = churchTower(house, 6);
    const topWall = Math.max(...t.wall.filter((_, i) => i % 3 === 2));
    expect(topWall).toBeGreaterThan(6 + 6 * Math.tan((17 * Math.PI) / 180));
    expect(Math.max(...t.cross.filter((_, i) => i % 3 === 2))).toBeGreaterThan(
      Math.max(...t.cap.filter((_, i) => i % 3 === 2)),
    );
    // At the end of the long side, inside the footprint.
    const xs = t.wall.filter((_, i) => i % 3 === 0);
    const near = (v: number) => Math.min(...xs) < v + 0.01 || Math.max(...xs) > 20 - v - 0.01;
    expect(near(0)).toBe(true);
  });

  it('keeps canopy posts and pumps under the canopy, and stall roofs sloping back', () => {
    const c: Box = [10, 5, 0.8, 0.6, 7, 4.5];
    const parts = canopyParts(c);
    expect(parts.posts).toHaveLength(4);
    const inBox = (x: number, y: number, [cx, cy, ux, uy, a, b]: Box) =>
      Math.abs((x - cx) * ux + (y - cy) * uy) <= a + 1e-9 &&
      Math.abs(-(x - cx) * uy + (y - cy) * ux) <= b + 1e-9;
    for (const q of [...parts.posts, ...parts.islands, ...parts.pumps]) {
      for (let i = 0; i < q.length; i += 2) expect(inBox(q[i]!, q[i + 1]!, c)).toBe(true);
    }
    const s = stallParts([0, 0, 1, 0, 1.5, 1.4]);
    const roof = faces(s.roofTop);
    // Up and tilted toward the back (-v, which is -y here).
    for (const f of roof) {
      expect(f.n[2]!).toBeGreaterThan(0);
      expect(f.n[1]!).toBeLessThan(0);
    }
    for (const f of faces(s.roofUnder)) expect(f.n[2]!).toBeLessThan(0);
    expect(boxCorners([0, 0, 1, 0, 2, 1])).toEqual([-2, -1, 2, -1, 2, 1, -2, 1]);
  });
});

describe('zone landmarks (from OpenStreetMap only)', () => {
  const zone = realZone();

  it('marks the mapped mosques and churches on real buildings, without shop fronts', () => {
    const mosques = zone.worship.filter(([, k]) => k === 0);
    const churches = zone.worship.filter(([, k]) => k === 1);
    expect(mosques.length).toBeGreaterThanOrEqual(3);
    expect(churches.length).toBeGreaterThanOrEqual(4);
    for (const [bi] of zone.worship) {
      expect(zone.buildings[bi]).toBeDefined();
      expect(zone.fronts[bi]).toBe(0);
    }
    // Ita Amodu General Mosque (OSM 8.4850113 N, 4.5516829 E) is one of them.
    const lon0 = (4.55 + 4.572) / 2;
    const lat0 = (8.476 + 8.494) / 2;
    const x = (4.5516829 - lon0) * Math.cos((lat0 * Math.PI) / 180) * 111320;
    const y = (8.4850113 - lat0) * 110540;
    const near = mosques.some(([bi]) => {
      const b = zone.buildings[bi]!;
      for (let i = 1; i < b.length; i += 2) if (Math.hypot(b[i]! - x, b[i + 1]! - y) < 40) return true;
      return false;
    });
    expect(near).toBe(true);
  });

  it('places canopies and stalls on open ground, solid to the keke', () => {
    expect(zone.canopies.length).toBeGreaterThanOrEqual(1);
    expect(zone.stalls.length).toBeGreaterThan(50);
    const obstacles = new Obstacles(zone);
    const solid = (x: number, y: number) => obstacles.collide(x, y, 0.4).hit;
    for (const c of zone.canopies) {
      const post = canopyParts(c).posts[0]!;
      expect(solid((post[0]! + post[4]!) / 2, (post[1]! + post[5]!) / 2)).toBe(true);
    }
    for (const s of zone.stalls.slice(0, 20)) expect(solid(s[0], s[1])).toBe(true);
    // No two stalls overlap.
    for (let i = 0; i < zone.stalls.length; i++) {
      for (let j = i + 1; j < zone.stalls.length; j++) {
        const [ax, ay] = zone.stalls[i]!;
        const [bx, by] = zone.stalls[j]!;
        expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThan(3);
      }
    }
  });
});
