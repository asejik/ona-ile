/**
 * Lays flat shapes exactly on the ground. The ground is drawn as a grid of cells, each split into two triangles
 * (see Terrain): a shape cut along the same lines lies flat on every triangle it covers, so the ground never
 * shows through it, however wide it is or however the hill bends under it.
 */
import type { ZoneGrid } from '../world/zone';

type Pt = readonly [number, number];

/** Cuts a convex polygon along the line where `side` is 0: the part where it is negative, and the rest. */
function cut(poly: readonly Pt[], side: (p: Pt) => number): [Pt[], Pt[]] {
  const under: Pt[] = [];
  const over: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const sp = side(p);
    const sq = side(q);
    if (sp <= 0) under.push(p);
    if (sp >= 0) over.push(p);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      // Worked out from the same end whichever way round the edge runs, so neighbours meet without a crack.
      const [a, b, sa, sb] = p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]) ? [p, q, sp, sq] : [q, p, sq, sp];
      const t = sa / (sa - sb);
      const m: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      under.push(m);
      over.push(m);
    }
  }
  return [under, over];
}

/** Hands `emit` the pieces of a convex polygon, each within one triangle of the ground (all of it if flat). */
export function drape(
  poly: readonly Pt[],
  grid: ZoneGrid | null,
  emit: (piece: readonly Pt[]) => void,
): void {
  if (!grid) return emit(poly);
  const { x0, y0, step } = grid;
  const slices = (
    part: readonly Pt[],
    axis: 0 | 1,
    from: number,
    each: (p: readonly Pt[], k: number) => void,
  ) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of part) {
      lo = Math.min(lo, p[axis]);
      hi = Math.max(hi, p[axis]);
    }
    const last = Math.ceil((hi - from) / step) - 1;
    let rest = part;
    let k = Math.floor((lo - from) / step);
    for (; k < last; k++) {
      const edge = from + (k + 1) * step;
      const [under, over] = cut(rest, (p) => p[axis] - edge);
      if (under.length > 2) each(under, k);
      rest = over;
    }
    if (rest.length > 2) each(rest, k);
  };
  slices(poly, 0, x0, (column, i) =>
    slices(column, 1, y0, (cell, j) => {
      const [cx, cy] = [x0 + i * step, y0 + j * step];
      for (const half of cut(cell, (p) => p[0] - cx - (p[1] - cy))) if (half.length > 2) emit(half);
    }),
  );
}
