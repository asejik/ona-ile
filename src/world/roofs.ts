/**
 * Roof shapes for building footprints. No source says what roof a building has, so near-rectangular
 * houses of one or two floors get a low pitched roof of corrugated sheets, the common Ilorin roof, and
 * taller or oddly shaped buildings keep a flat concrete roof. Pure geometry, in world metres (x east,
 * y north, z up).
 */

/** The smallest rectangle around a footprint: centre, unit long axis u, half length a, half width b. */
export interface Rect {
  cx: number;
  cy: number;
  ux: number;
  uy: number;
  a: number;
  b: number;
}

export type RoofKind = 'hip' | 'gable' | 'flat';

/** Footprints filling at least this share of their rectangle count as rectangular. */
export const RECT_FILL = 0.82;
/** Roof slope: low, like corrugated-sheet roofs. */
export const PITCH = (17 * Math.PI) / 180;
/** How far the roof reaches past the walls. */
export const OVERHANG = 0.5;
/** Widest house span that gets a pitched roof. */
const MAX_SPAN = 18;

export function polygonArea(p: number[]): number {
  let s = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += p[2 * i]! * p[2 * j + 1]! - p[2 * j]! * p[2 * i + 1]!;
  }
  return s / 2;
}

/** Minimum-area rectangle, tried along each footprint edge (the best one lies along an edge). */
export function fitRect(p: number[]): Rect {
  const n = p.length / 2;
  let best: Rect | null = null;
  let bestArea = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = p[2 * j]! - p[2 * i]!;
    const ey = p[2 * j + 1]! - p[2 * i + 1]!;
    const len = Math.hypot(ex, ey);
    if (len < 1e-6) continue;
    const ux = ex / len;
    const uy = ey / len;
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const x = p[2 * k]!;
      const y = p[2 * k + 1]!;
      const u = x * ux + y * uy;
      const v = -x * uy + y * ux;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < bestArea - 1e-9) {
      bestArea = area;
      const cu = (u0 + u1) / 2;
      const cv = (v0 + v1) / 2;
      const r: Rect = {
        cx: cu * ux - cv * uy,
        cy: cu * uy + cv * ux,
        ux,
        uy,
        a: (u1 - u0) / 2,
        b: (v1 - v0) / 2,
      };
      // Keep u along the long side.
      best = r.a >= r.b ? r : { ...r, ux: -uy, uy: ux, a: r.b, b: r.a };
    }
  }
  return best ?? { cx: p[0] ?? 0, cy: p[1] ?? 0, ux: 1, uy: 0, a: 0, b: 0 };
}

/** Which roof a building gets; `seed` varies hip and gable between neighbours. */
export function roofKind(p: number[], levels: number, seed: number): { kind: RoofKind; rect: Rect } {
  const rect = fitRect(p);
  const fill = Math.abs(polygonArea(p)) / Math.max(1e-6, 4 * rect.a * rect.b);
  const pitched = levels <= 2 && fill >= RECT_FILL && rect.b >= 1.5 && rect.b * 2 <= MAX_SPAN;
  return { kind: pitched ? (seed % 5 < 3 ? 'hip' : 'gable') : 'flat', rect };
}

/** Triangles as [x, y, z] corners, three per triangle. */
export interface RoofMesh {
  /** Sloped roof faces and the underside of the overhang. */
  roof: number[];
  /** Gable ends: wall-coloured triangles under a gable roof. */
  gables: number[];
}

/**
 * A pitched roof over `rect` whose slopes meet the wall tops (height `top`) at the walls and run on past
 * them by OVERHANG. Each triangle faces outward from the building's middle.
 */
export function pitchedRoof(rect: Rect, kind: 'hip' | 'gable', top: number): RoofMesh {
  const { cx, cy, ux, uy } = rect;
  const vx = -uy;
  const vy = ux;
  const A = rect.a + OVERHANG;
  const B = rect.b + OVERHANG;
  const tan = Math.tan(PITCH);
  const eave = top - OVERHANG * tan;
  const ridge = eave + B * tan;
  const P = (u: number, v: number, z: number) => [cx + ux * u + vx * v, cy + uy * u + vy * v, z];
  const mid = [cx, cy, eave];
  const roof: number[] = [];
  const gables: number[] = [];
  const tri = (out: number[], a: number[], b: number[], c: number[], away: number[]) => {
    const n = cross(sub(b, a), sub(c, a));
    const centre = [(a[0]! + b[0]! + c[0]!) / 3, (a[1]! + b[1]! + c[1]!) / 3, (a[2]! + b[2]! + c[2]!) / 3];
    const d = away.length ? away : sub(centre, mid);
    if (dot(n, d) < 0) out.push(...a, ...c, ...b);
    else out.push(...a, ...b, ...c);
  };
  const p1 = P(-A, -B, eave);
  const p2 = P(A, -B, eave);
  const p3 = P(A, B, eave);
  const p4 = P(-A, B, eave);
  const run = kind === 'hip' ? Math.max(0, A - B) : A;
  const r1 = P(-run, 0, ridge);
  const r2 = P(run, 0, ridge);
  tri(roof, p1, p2, r2, []);
  tri(roof, p1, r2, r1, []);
  tri(roof, p3, p4, r1, []);
  tri(roof, p3, r1, r2, []);
  if (kind === 'hip') {
    tri(roof, p2, p3, r2, []);
    tri(roof, p4, p1, r1, []);
  } else {
    // Gable ends stand on the end walls, from the wall tops up to the ridge.
    const zb = top;
    const zr = eave + B * tan;
    for (const s of [-1, 1]) {
      const u = s * rect.a;
      tri(gables, P(u, -rect.b, zb), P(u, rect.b, zb), P(u, 0, zr), [ux * s, uy * s, 0]);
    }
  }
  // Underside of the overhang, seen from the street.
  tri(roof, p1, p2, p3, [0, 0, -1]);
  tri(roof, p1, p3, p4, [0, 0, -1]);
  return { roof, gables };
}

const sub = (a: number[], b: number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (a: number[], b: number[]) => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];
