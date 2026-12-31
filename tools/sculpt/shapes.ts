/**
 * Soft shapes for sculpting characters in code (M5, Baba in 3D). A shape gives the distance from a point to its
 * surface, negative inside, so shapes can be joined, cut and blended. Metres; y is up and the character faces +z.
 */
export type Vec = readonly [number, number, number];
export type Shape = (x: number, y: number, z: number) => number;

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
/** 0 below `a`, 1 above `b`, smooth in between. */
export const ramp = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const length = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** An egg shape of half-sizes `r`, leaned over by `lean` radians (its top towards -x). */
export function ellipsoid(c: Vec, r: Vec, lean = 0): Shape {
  const cos = Math.cos(lean);
  const sin = Math.sin(lean);
  return (x, y, z) => {
    const dx = x - c[0];
    const dy = y - c[1];
    const X = dx * cos + dy * sin;
    const Y = -dx * sin + dy * cos;
    const Z = z - c[2];
    const k0 = length(X / r[0], Y / r[1], Z / r[2]);
    const k1 = length(X / r[0] ** 2, Y / r[1] ** 2, Z / r[2] ** 2);
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };
}

/** A rounded rod from `a` to `b`, `ra` thick at one end and `rb` at the other. */
export function rod(a: Vec, b: Vec, ra: number, rb = ra): Shape {
  const d: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return (x, y, z) => {
    const h = clamp01(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / dd);
    return length(x - a[0] - d[0] * h, y - a[1] - d[1] * h, z - a[2] - d[2] * h) - mix(ra, rb, h);
  };
}

/** Joins shapes, rounding the crease between them over about `k` metres. */
export const join =
  (k: number, ...shapes: Shape[]): Shape =>
  (x, y, z) => {
    let d = shapes[0]!(x, y, z);
    for (let i = 1; i < shapes.length; i++) {
      const e = shapes[i]!(x, y, z);
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - (h * h * k) / 4;
    }
    return d;
  };

/** `a` with `b` taken out of it, the edge rounded over about `k` metres. */
export const cut =
  (a: Shape, b: Shape, k = 0.01): Shape =>
  (x, y, z) => {
    const d = a(x, y, z);
    const e = -b(x, y, z);
    const h = Math.max(k - Math.abs(d - e), 0) / k;
    return Math.max(d, e) + (h * h * k) / 4;
  };

/** The same shape on both sides of the body. */
export const both =
  (shape: Shape): Shape =>
  (x, y, z) =>
    shape(Math.abs(x), y, z);
