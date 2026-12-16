/**
 * Landmark shapes (Map B2b): the dome and minaret of a mosque, a church's front tower, filling-station
 * canopies and market stalls. Pure geometry, so it is unit-tested; src/render paints it and src/world/collision
 * makes the solid parts solid. Triangles are world [x, y, z] with z up, counter-clockwise seen from outside.
 */
import type { Rect } from './roofs';

/** A rectangle on the ground: centre, unit axis u, half length a along u and half depth b across it. */
export type Box = [number, number, number, number, number, number];

/** Corners of a box, counter-clockwise seen from above, flat [x0, y0, x1, y1, ...]. */
export function boxCorners([cx, cy, ux, uy, a, b]: Box): number[] {
  const vx = -uy;
  const vy = ux;
  const at = (s: number, t: number) => [cx + ux * s + vx * t, cy + uy * s + vy * t];
  return [...at(-a, -b), ...at(a, -b), ...at(a, b), ...at(-a, b)];
}

/** The sides, top and bottom of a polygon (convex, counter-clockwise from above) raised from z0 to z1. */
export function prismParts(
  p: number[],
  z0: number,
  z1: number,
): { sides: number[]; top: number[]; bottom: number[] } {
  const sides: number[] = [];
  const top: number[] = [];
  const bottom: number[] = [];
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[2 * i]!;
    const ay = p[2 * i + 1]!;
    const bx = p[2 * j]!;
    const by = p[2 * j + 1]!;
    sides.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1);
  }
  for (let i = 1; i + 1 < n; i++) {
    top.push(p[0]!, p[1]!, z1, p[2 * i]!, p[2 * i + 1]!, z1, p[2 * i + 2]!, p[2 * i + 3]!, z1);
    bottom.push(p[0]!, p[1]!, z0, p[2 * i + 2]!, p[2 * i + 3]!, z0, p[2 * i]!, p[2 * i + 1]!, z0);
  }
  return { sides, top, bottom };
}

/** Sides and top of a polygon raised from z0 to z1, and its underside when it can be seen from below. */
export function prism(p: number[], z0: number, z1: number, bottom = false): number[] {
  const parts = prismParts(p, z0, z1);
  return bottom ? [...parts.sides, ...parts.top, ...parts.bottom] : [...parts.sides, ...parts.top];
}

/** A regular polygon of `sides` corners around (cx, cy), counter-clockwise. */
export function ring(cx: number, cy: number, r: number, sides: number, turn = 0): number[] {
  const out: number[] = [];
  for (let k = 0; k < sides; k++) {
    const ang = turn + (k / sides) * Math.PI * 2;
    out.push(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
  }
  return out;
}

/** A point roof (pyramid or cone) over a polygon at z0, rising to an apex at z1. */
export function spire(p: number[], z0: number, z1: number): number[] {
  const n = p.length / 2;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += p[2 * i]! / n;
    cy += p[2 * i + 1]! / n;
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push(p[2 * i]!, p[2 * i + 1]!, z0, p[2 * j]!, p[2 * j + 1]!, z0, cx, cy, z1);
  }
  return out;
}

/** A dome: a slightly raised half sphere on a circle of radius r at height z0. */
export function dome(cx: number, cy: number, r: number, z0: number, sides = 12, rings = 4): number[] {
  const out: number[] = [];
  const pt = (k: number, i: number) => {
    const phi = (k / rings) * (Math.PI / 2);
    const th = (i / sides) * Math.PI * 2;
    return [
      cx + r * Math.cos(phi) * Math.cos(th),
      cy + r * Math.cos(phi) * Math.sin(th),
      z0 + r * 1.1 * Math.sin(phi),
    ];
  };
  for (let k = 0; k < rings; k++) {
    for (let i = 0; i < sides; i++) {
      const A = pt(k, i);
      const B = pt(k, i + 1);
      const C = pt(k + 1, i + 1);
      const D = pt(k + 1, i);
      out.push(...A, ...B, ...C);
      // The top ring closes to a point: its second triangle would have no area.
      if (k + 1 < rings) out.push(...A, ...C, ...D);
    }
  }
  return out;
}

export interface MosqueMesh {
  /** Drum under the dome, minaret shaft and balcony: painted like the walls. */
  white: number[];
  /** Dome and the minaret's cap. */
  green: number[];
  /** Finials. */
  gold: number[];
  /** Height of the minaret's tip above the building's base. */
  tip: number;
}

/** A dome on the roof's middle and a minaret at one corner, for a mosque with a flat roof at `top`. */
export function mosqueParts(rect: Rect, top: number): MosqueMesh {
  const { cx, cy, ux, uy, a, b } = rect;
  const vx = -uy;
  const vy = ux;
  const white: number[] = [];
  const green: number[] = [];
  const gold: number[] = [];
  const rd = Math.min(7.5, Math.max(2, Math.min(a, b) * 0.55));
  white.push(...prism(ring(cx, cy, rd * 1.03, 12), top, top + 0.6));
  green.push(...dome(cx, cy, rd, top + 0.6));
  const domeTop = top + 0.6 + rd * 1.1;
  gold.push(...prism(ring(cx, cy, 0.09, 4), domeTop - 0.1, domeTop + 1.2));
  // The minaret stands at a front corner, rising well above the roof.
  const inset = Math.min(1.3, a * 0.4, b * 0.4);
  const mx = cx + ux * (a - inset) + vx * (b - inset);
  const my = cy + uy * (a - inset) + vy * (b - inset);
  const H = top + Math.max(8, top * 0.9);
  white.push(...prism(ring(mx, my, 1.0, 8, Math.PI / 8), -0.3, H));
  white.push(...prism(ring(mx, my, 1.55, 8, Math.PI / 8), H - 0.35, H, true));
  white.push(...prism(ring(mx, my, 0.75, 8, Math.PI / 8), H, H + 2.4));
  green.push(...spire(ring(mx, my, 0.95, 8, Math.PI / 8), H + 2.4, H + 4));
  gold.push(...prism(ring(mx, my, 0.06, 4), H + 3.9, H + 4.8));
  return { white, green, gold, tip: H + 4.8 };
}

export interface ChurchMesh {
  /** The tower, painted like the walls. */
  wall: number[];
  /** Its pyramid roof. */
  cap: number[];
  /** The cross on top. */
  cross: number[];
}

/** A square front tower at one end of a church whose walls stop at `top`. */
export function churchTower(rect: Rect, top: number): ChurchMesh {
  const { cx, cy, ux, uy, a, b } = rect;
  const half = Math.min(2.1, Math.max(1.2, b * 0.45), a * 0.45);
  const tx = cx - ux * (a - half);
  const ty = cy - uy * (a - half);
  const T = top + 2.5 + b * Math.tan((17 * Math.PI) / 180);
  const square = boxCorners([tx, ty, ux, uy, half, half]);
  const capTop = T + 2.2;
  const crossBox = (s: number, t: number, z0: number, z1: number) =>
    prism(boxCorners([tx, ty, ux, uy, s, t]), z0, z1);
  return {
    wall: prism(square, -0.3, T),
    cap: spire(boxCorners([tx, ty, ux, uy, half + 0.25, half + 0.25]), T, capTop),
    // Upright, and the arms across the tower's front (along v, seen from the end the tower stands at).
    cross: [
      ...crossBox(0.08, 0.08, capTop - 0.2, capTop + 1.5),
      ...crossBox(0.08, 0.45, capTop + 0.95, capTop + 1.11),
    ],
  };
}

/** Filling stations: the canopy's underside stands this high, with a fascia band above. */
export const CANOPY_H = 5.2;
export const CANOPY_FASCIA = 0.9;

/** Posts holding up a canopy and the pump islands under it, as ground polygons (solid to the keke). */
export function canopyParts(c: Box): { posts: number[][]; islands: number[][]; pumps: number[][] } {
  const [cx, cy, ux, uy, a, b] = c;
  const vx = -uy;
  const vy = ux;
  const at = (s: number, t: number): [number, number] => [cx + ux * s + vx * t, cy + uy * s + vy * t];
  const posts: number[][] = [];
  const islands: number[][] = [];
  const pumps: number[][] = [];
  for (const s of [-(a - 1.4), a - 1.4]) {
    const [x, y] = at(s * 0.5, 0);
    islands.push(boxCorners([x, y, ux, uy, Math.min(1.6, a * 0.25), 0.5]));
    pumps.push(boxCorners([x, y, ux, uy, 0.45, 0.3]));
    for (const t of [-(b - 1.6), b - 1.6]) {
      const [px, py] = at(s, t);
      posts.push(boxCorners([px, py, ux, uy, 0.22, 0.22]));
    }
  }
  return { posts, islands, pumps };
}

/** Market stalls: table height, and the sheet roof's front (aisle side) and back edges. */
export const STALL_TABLE = 0.85;
export const STALL_FRONT = 2.35;
export const STALL_BACK = 2.0;

export interface StallMesh {
  posts: number[];
  roofTop: number[];
  roofUnder: number[];
  table: number[];
  /** A heap of goods on the table. */
  goods: number[];
}

/**
 * An open market stall: four posts, a sheet roof sloping back from the aisle (+v side), and a table of
 * goods. Heights from the ground at the stall's middle.
 */
export function stallParts(s: Box): StallMesh {
  const [cx, cy, ux, uy, a, b] = s;
  const vx = -uy;
  const vy = ux;
  const at = (p: number, q: number): [number, number] => [cx + ux * p + vx * q, cy + uy * p + vy * q];
  const posts: number[] = [];
  for (const p of [-(a - 0.1), a - 0.1]) {
    for (const q of [-(b - 0.1), b - 0.1]) {
      const [x, y] = at(p, q);
      posts.push(...prism(boxCorners([x, y, ux, uy, 0.06, 0.06]), -0.2, q > 0 ? STALL_FRONT : STALL_BACK));
    }
  }
  // The roof overhangs a little; front edge high over the aisle, back edge low.
  const ra = a + 0.25;
  const rb = b + 0.3;
  const [f0x, f0y] = at(-ra, rb);
  const [f1x, f1y] = at(ra, rb);
  const [b0x, b0y] = at(-ra, -rb);
  const [b1x, b1y] = at(ra, -rb);
  const zf = STALL_FRONT + 0.05;
  const zb = STALL_BACK + 0.05;
  const roofTop = [b0x, b0y, zb, b1x, b1y, zb, f1x, f1y, zf, b0x, b0y, zb, f1x, f1y, zf, f0x, f0y, zf];
  const roofUnder = [b0x, b0y, zb - 0.02, f1x, f1y, zf - 0.02, b1x, b1y, zb - 0.02];
  roofUnder.push(b0x, b0y, zb - 0.02, f0x, f0y, zf - 0.02, f1x, f1y, zf - 0.02);
  const [tx, ty] = at(0, b * 0.25);
  const table = prism(boxCorners([tx, ty, ux, uy, a - 0.15, b * 0.45]), STALL_TABLE - 0.08, STALL_TABLE);
  const legs: number[] = [];
  for (const p of [-(a - 0.3), a - 0.3]) {
    const [lx, ly] = at(p, b * 0.25);
    legs.push(...prism(boxCorners([lx, ly, ux, uy, 0.05, b * 0.4]), -0.1, STALL_TABLE - 0.08));
  }
  const goods = spire(boxCorners([tx, ty, ux, uy, a - 0.45, b * 0.3]), STALL_TABLE, STALL_TABLE + 0.32);
  return { posts, roofTop, roofUnder, table: [...table, ...legs], goods };
}
