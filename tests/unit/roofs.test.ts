import { describe, expect, it } from 'vitest';
import { OVERHANG, PITCH, fitRect, pitchedRoof, polygonArea, roofKind } from '../../src/world/roofs';

/** A w x d rectangle centred on (x, y), turned by `turn` radians, counter-clockwise. */
function rect(w: number, d: number, turn = 0, x = 0, y = 0): number[] {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const out: number[] = [];
  for (const [u, v] of [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ] as const) {
    out.push(x + u * c - v * s, y + u * s + v * c);
  }
  return out;
}

/** Normals of each triangle in a flat [x, y, z] list. */
function normals(t: number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < t.length; i += 9) {
    const a = t.slice(i, i + 3);
    const b = t.slice(i + 3, i + 6);
    const c = t.slice(i + 6, i + 9);
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    out.push([
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ]);
  }
  return out;
}

describe('fitRect', () => {
  it('finds a turned rectangle exactly, long side first', () => {
    const r = fitRect(rect(12, 8, 0.6, 100, -40));
    expect(r.a).toBeCloseTo(6);
    expect(r.b).toBeCloseTo(4);
    expect(r.cx).toBeCloseTo(100);
    expect(r.cy).toBeCloseTo(-40);
    // Long axis along the 12 m side, either way round.
    expect(Math.abs(r.ux * Math.cos(0.6) + r.uy * Math.sin(0.6))).toBeCloseTo(1);
  });

  it('keeps u on the long side when the first edge is the short one', () => {
    const r = fitRect(rect(6, 15));
    expect(r.a).toBeCloseTo(7.5);
    expect(r.b).toBeCloseTo(3);
    expect(Math.abs(r.uy)).toBeCloseTo(1);
  });
});

describe('roofKind', () => {
  it('gives a one or two floor rectangular house a pitched roof', () => {
    expect(roofKind(rect(10, 8), 1, 0).kind).toBe('hip');
    expect(roofKind(rect(10, 8), 2, 4).kind).toBe('gable');
  });

  it('keeps flat roofs on tall, very wide or odd-shaped buildings', () => {
    expect(roofKind(rect(10, 8), 3, 0).kind).toBe('flat');
    expect(roofKind(rect(40, 25), 1, 0).kind).toBe('flat');
    // An L shape fills 75% of its rectangle.
    const ell = [0, 0, 10, 0, 10, 5, 5, 5, 5, 10, 0, 10];
    expect(Math.abs(polygonArea(ell))).toBeCloseTo(75);
    expect(roofKind(ell, 1, 0).kind).toBe('flat');
  });
});

describe('pitchedRoof', () => {
  const r = fitRect(rect(12, 8, 0.3, 50, 20));
  const top = 3.35;

  for (const kind of ['hip', 'gable'] as const) {
    it(`${kind}: slopes face up and out, the underside faces down`, () => {
      const { roof } = pitchedRoof(r, kind, top);
      const ns = normals(roof);
      const down = ns.filter((n) => n[2]! < 0);
      expect(down).toHaveLength(2);
      for (const n of down) expect(Math.abs(n[0]!) + Math.abs(n[1]!)).toBeCloseTo(0);
      for (let i = 0; i < roof.length; i += 9) {
        const n = ns[i / 9]!;
        if (n[2]! < 0) continue;
        // Facing away from the building's middle.
        const cx = (roof[i]! + roof[i + 3]! + roof[i + 6]!) / 3;
        const cy = (roof[i + 1]! + roof[i + 4]! + roof[i + 7]!) / 3;
        expect(n[0]! * (cx - r.cx) + n[1]! * (cy - r.cy)).toBeGreaterThan(0);
      }
    });

    it(`${kind}: reaches past the walls by the overhang and rises to the right ridge`, () => {
      const { roof } = pitchedRoof(r, kind, top);
      let maxV = 0;
      let maxZ = -Infinity;
      for (let i = 0; i < roof.length; i += 3) {
        const dx = roof[i]! - r.cx;
        const dy = roof[i + 1]! - r.cy;
        maxV = Math.max(maxV, Math.abs(-dx * r.uy + dy * r.ux));
        maxZ = Math.max(maxZ, roof[i + 2]!);
      }
      expect(maxV).toBeCloseTo(r.b + OVERHANG);
      // The slope passes through the wall tops at the walls.
      expect(maxZ - top).toBeCloseTo(r.b * Math.tan(PITCH));
    });
  }

  it('closes a gable roof with two upright end walls', () => {
    const { gables } = pitchedRoof(r, 'gable', top);
    const ns = normals(gables);
    expect(ns).toHaveLength(2);
    for (const n of ns) {
      expect(n[2]!).toBeCloseTo(0);
      expect(Math.abs(n[0]! * r.ux + n[1]! * r.uy)).toBeGreaterThan(0);
    }
    // One faces each way along the ridge.
    expect(Math.sign(ns[0]![0]! * r.ux + ns[0]![1]! * r.uy)).toBe(
      -Math.sign(ns[1]![0]! * r.ux + ns[1]![1]! * r.uy),
    );
    expect(pitchedRoof(r, 'hip', top).gables).toHaveLength(0);
  });
});
