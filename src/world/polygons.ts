/** Convex polygons on the map, as lists of points. */
export type MapPoint = readonly [number, number];

/**
 * What is left of a convex polygon with a convex, counter-clockwise `hole` taken out of it, as convex pieces (the
 * polygon itself, as given, when they don't overlap).
 */
export function subtractConvex(
  poly: readonly MapPoint[],
  hole: readonly MapPoint[],
): (readonly MapPoint[])[] {
  const out: MapPoint[][] = [];
  let rest: readonly MapPoint[] = poly;
  for (let k = 0; k < hole.length; k++) {
    const [ax, ay] = hole[k]!;
    const [bx, by] = hole[(k + 1) % hole.length]!;
    const l = Math.hypot(bx - ax, by - ay) || 1;
    // Metres to the left of this edge: inside the hole.
    const side = (p: MapPoint) => ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax)) / l;
    const inside: MapPoint[] = [];
    const outside: MapPoint[] = [];
    for (let i = 0; i < rest.length; i++) {
      const p = rest[i]!;
      const q = rest[(i + 1) % rest.length]!;
      const [sp, sq] = [side(p), side(q)];
      if (sp >= 0) inside.push(p);
      if (sp <= 0) outside.push(p);
      if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
        const t = sp / (sp - sq);
        const m: MapPoint = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        inside.push(m);
        outside.push(m);
      }
    }
    if (areaOf(inside) < 1e-4) return [poly];
    if (areaOf(outside) > 1e-4) out.push(outside);
    rest = inside;
  }
  return out;
}

/** What is left of a convex polygon with every one of `holes` taken out. */
export function subtractAll(
  poly: readonly MapPoint[],
  holes: readonly (readonly MapPoint[])[],
): (readonly MapPoint[])[] {
  let pieces: (readonly MapPoint[])[] = [poly];
  for (const h of holes) pieces = pieces.flatMap((p) => (boxesMeet(p, h) ? subtractConvex(p, h) : [p]));
  return pieces;
}

function areaOf(poly: readonly MapPoint[]): number {
  let a = 0;
  for (let i = 1; i + 1 < poly.length; i++)
    a +=
      (poly[i]![0] - poly[0]![0]) * (poly[i + 1]![1] - poly[0]![1]) -
      (poly[i + 1]![0] - poly[0]![0]) * (poly[i]![1] - poly[0]![1]);
  return Math.abs(a) / 2;
}

function boxesMeet(a: readonly MapPoint[], b: readonly MapPoint[]): boolean {
  for (const axis of [0, 1] as const) {
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of a) [a0, a1] = [Math.min(a0, p[axis]), Math.max(a1, p[axis])];
    for (const p of b) [b0, b1] = [Math.min(b0, p[axis]), Math.max(b1, p[axis])];
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}
