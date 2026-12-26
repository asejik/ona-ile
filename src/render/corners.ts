/**
 * Junction corners. Road strips that meet leave a sharp corner, or a thin wedge of earth where they meet at a
 * narrow angle. Each corner is filled with asphalt out to an arc touching both roads' edges, as a kerb turns
 * a real corner.
 */
import type { RoadNetwork } from '../world/roads';
import type { Vec2 } from '../world/zone';

type Pt = readonly [number, number];

/** How far along each road a corner may reach (metres). */
const REACH = 60;
/** The arc's radius where roads meet squarely, on main roads and on side streets, and at a narrow angle. */
const WIDE_R = 5;
const STREET_R = 2.5;
const NARROW_R = 1.8;
/** Angles (radians) below which two roads merge rather than cross, and above which they carry straight on. */
const NARROW = 0.9;
const STRAIGHT = 2.8;
const ARC_STEP = 0.35;

interface Arm {
  /** The road's middle line, from the junction out. */
  pts: Pt[];
  /** Half its width. */
  hw: number;
  heading: number;
}

/** A road out of `node` by one of its edges, followed until it meets another junction or changes width. */
function arm(roads: RoadNetwork, nodes: readonly Vec2[], node: number, to: number, w: number): Arm {
  const pts: Pt[] = [nodes[node]!, nodes[to]!];
  let [before, at] = [node, to];
  let len = Math.hypot(pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1]);
  while (len < REACH) {
    const edges = roads.adjacency[at]!;
    const next = edges.length === 2 ? edges.find((e) => e.to !== before) : undefined;
    if (!next || next.lift || Math.abs(next.w - w) > 0.1) break;
    pts.push(nodes[next.to]!);
    len += next.len;
    [before, at] = [at, next.to];
  }
  // The way it leaves, past any very short first piece.
  const [ox, oy] = pts[0]!;
  const p = pts.find(([x, y]) => Math.hypot(x - ox, y - oy) > 3) ?? pts[pts.length - 1]!;
  return { pts, hw: w / 2, heading: Math.atan2(p[1] - oy, p[0] - ox) };
}

/** A line moved `d` metres to its left, mitred at the bends. */
function beside(pts: readonly Pt[], d: number): Pt[] {
  return pts.map((p, i) => {
    let nx = 0;
    let ny = 0;
    let ax = 0;
    let ay = 0;
    for (const [a, b] of [
      [pts[i - 1], p],
      [p, pts[i + 1]],
    ]) {
      if (!a || !b) continue;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      ax = -(b[1] - a[1]) / l;
      ay = (b[0] - a[0]) / l;
      nx += ax;
      ny += ay;
    }
    const l = Math.hypot(nx, ny) || 1;
    const m = d / l / Math.max(0.5, (ax * nx + ay * ny) / l);
    return [p[0] + nx * m, p[1] + ny * m];
  });
}

/** Where two lines first cross: the piece of each, how far along it (0 to 1), and the point. */
function crossing(
  a: readonly Pt[],
  b: readonly Pt[],
): { i: number; t: number; j: number; u: number; at: Pt } | null {
  for (let sum = 0; sum <= a.length + b.length - 4; sum++) {
    for (let i = Math.max(0, sum - b.length + 2); i <= Math.min(sum, a.length - 2); i++) {
      const j = sum - i;
      const [p, q, r, s] = [a[i]!, a[i + 1]!, b[j]!, b[j + 1]!];
      const [ex, ey, fx, fy] = [q[0] - p[0], q[1] - p[1], s[0] - r[0], s[1] - r[1]];
      const det = ex * fy - ey * fx;
      if (Math.abs(det) < 1e-9) continue;
      const t = ((r[0] - p[0]) * fy - (r[1] - p[1]) * fx) / det;
      const u = ((r[0] - p[0]) * ey - (r[1] - p[1]) * ex) / det;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { i, t, j, u, at: [p[0] + ex * t, p[1] + ey * t] };
    }
  }
  return null;
}

/** The point on a road's edge nearest `c`, on piece `i` of its middle line; `side` is 1 for its left edge. */
function touch(a: Arm, i: number, c: Pt, side: number): Pt {
  const [p, q] = [a.pts[i]!, a.pts[i + 1]!];
  const [ex, ey] = [q[0] - p[0], q[1] - p[1]];
  const l = Math.hypot(ex, ey) || 1;
  const t = Math.min(1, Math.max(0, ((c[0] - p[0]) * ex + (c[1] - p[1]) * ey) / (l * l)));
  return [p[0] + ex * t - (ey / l) * a.hw * side, p[1] + ey * t + (ex / l) * a.hw * side];
}

/** The corner between road `a` and the next one round, `b` (counter-clockwise), or null where none fits. */
function corner(a: Arm, b: Arm, r: number): Pt[] | null {
  // The arc's middle is `r` from both edges: where the lines that far out cross.
  const hit = crossing(beside(a.pts, a.hw + r), beside(b.pts, -(b.hw + r)));
  if (!hit) return null;
  const c = hit.at;
  const from = touch(a, hit.i, c, 1);
  const to = touch(b, hit.j, c, -1);
  const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]);
  let turn = Math.atan2(to[1] - c[1], to[0] - c[0]) - a0;
  while (turn > Math.PI) turn -= Math.PI * 2;
  while (turn < -Math.PI) turn += Math.PI * 2;
  const n = Math.max(1, Math.ceil(Math.abs(turn) / ARC_STEP));
  const arc: Pt[] = [from];
  for (let k = 1; k < n; k++)
    arc.push([c[0] + Math.cos(a0 + (turn * k) / n) * r, c[1] + Math.sin(a0 + (turn * k) / n) * r]);
  arc.push(to);
  return [...a.pts.slice(0, hit.i + 1), ...arc, ...b.pts.slice(1, hit.j + 1).reverse()];
}

/** The asphalt that rounds off the corners at a road node on the ground, as outlines from the node round. */
export function junctionCorners(roads: RoadNetwork, nodes: readonly Vec2[], node: number): Pt[][] {
  const edges = roads.adjacency[node]!;
  if (edges.length < 3 || edges.some((e) => e.lift)) return [];
  const arms = edges.map((e) => arm(roads, nodes, node, e.to, e.w)).sort((p, q) => p.heading - q.heading);
  const out: Pt[][] = [];
  arms.forEach((a, k) => {
    const b = arms[(k + 1) % arms.length]!;
    let angle = b.heading - a.heading;
    if (angle <= 0) angle += Math.PI * 2;
    if (angle > STRAIGHT) return;
    const r = angle < NARROW ? NARROW_R : Math.min(a.hw, b.hw) >= 4 ? WIDE_R : STREET_R;
    const poly = corner(a, b, r) ?? corner(a, b, r / 2);
    if (poly) return void out.push(poly);
    // Two roads that part and never get far enough from each other: asphalt all the way between them.
    const [p, q] = [a.pts[a.pts.length - 1]!, b.pts[b.pts.length - 1]!];
    if (angle < NARROW && Math.hypot(p[0] - q[0], p[1] - q[1]) < a.hw + b.hw + 2 * r)
      out.push([...a.pts, ...b.pts.slice(1).reverse()]);
  });
  return out;
}
