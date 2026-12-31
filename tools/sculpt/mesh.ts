/** Turns shapes into triangles, and thins them out where the surface is flat (M5, Baba in 3D). */
import { length, type Shape, type Vec } from './shapes';

export interface Mesh {
  /** x, y, z of each point. */
  points: number[];
  /** Three points to a triangle. */
  faces: number[];
}

/** The slope of a shape at a point: the way its surface faces there. */
export function facing(shape: Shape, x: number, y: number, z: number, e = 0.001): [number, number, number] {
  const a = shape(x + e, y, z) - shape(x - e, y, z);
  const b = shape(x, y + e, z) - shape(x, y - e, z);
  const c = shape(x, y, z + e) - shape(x, y, z - e);
  const l = length(a, b, c) || 1;
  return [a / l, b / l, c / l];
}

/** The 12 edges of a cube, as pairs of corners. */
const EDGES: [Vec, Vec][] = [];
for (let a = 0; a < 8; a++) {
  for (const bit of [1, 2, 4]) {
    const corner = (v: number): Vec => [v & 1, (v >> 1) & 1, (v >> 2) & 1];
    if (!(a & bit)) EDGES.push([corner(a), corner(a | bit)]);
  }
}

/** The surface of `shape` inside the box from `lo` to `hi`, in steps of `step` metres (surface nets). */
export function skin(shape: Shape, lo: Vec, hi: Vec, step: number): Mesh {
  const [nx, ny, nz] = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / step) + 1) as [number, number, number];
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const grid = new Float64Array(nx * ny * nz);
  // In blocks: one with its middle far from the surface is all inside or all outside, and needs no closer look.
  const size = 4;
  for (let k0 = 0; k0 < nz; k0 += size)
    for (let j0 = 0; j0 < ny; j0 += size)
      for (let i0 = 0; i0 < nx; i0 += size) {
        const c = (size - 1) / 2;
        const middle = shape(lo[0] + (i0 + c) * step, lo[1] + (j0 + c) * step, lo[2] + (k0 + c) * step);
        const far = Math.abs(middle) > size * step * 2;
        for (let k = k0; k < Math.min(nz, k0 + size); k++)
          for (let j = j0; j < Math.min(ny, j0 + size); j++)
            for (let i = i0; i < Math.min(nx, i0 + size); i++)
              grid[at(i, j, k)] = far ? middle : shape(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step);
      }
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const points: number[] = [];
  const faces: number[] = [];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let n = 0;
        const sum = [0, 0, 0];
        for (const [a, b] of EDGES) {
          const p = grid[at(i + a[0], j + a[1], k + a[2])]!;
          const q = grid[at(i + b[0], j + b[1], k + b[2])]!;
          if (p < 0 === q < 0) continue;
          const t = p / (p - q);
          for (let c = 0; c < 3; c++) sum[c]! += a[c]! + (b[c]! - a[c]!) * t;
          n++;
        }
        if (!n) continue;
        id[at(i, j, k)] = points.length / 3;
        let x = lo[0] + (i + sum[0]! / n) * step;
        let y = lo[1] + (j + sum[1]! / n) * step;
        let z = lo[2] + (k + sum[2]! / n) * step;
        // Onto the surface itself, so edges come out clean, but never far out of this step's cube.
        for (let pass = 0; pass < 3; pass++) {
          const d = Math.max(-step / 3, Math.min(step / 3, shape(x, y, z)));
          const f = facing(shape, x, y, z, step * 0.1);
          x -= f[0] * d;
          y -= f[1] * d;
          z -= f[2] * d;
        }
        points.push(x, y, z);
      }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) faces.push(a, c, b, a, d, c);
    else faces.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const inside = grid[at(i, j, k)]! < 0;
        const v = (a: number, b: number, c: number) => id[at(i - a, j - b, k - c)]!;
        if (inside !== grid[at(i + 1, j, k)]! < 0) quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), !inside);
        if (inside !== grid[at(i, j + 1, k)]! < 0) quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), !inside);
        if (inside !== grid[at(i, j, k + 1)]! < 0) quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), !inside);
      }
  return { points, faces };
}

/** Leaves out the triangles that lie wholly inside `hider`, where nobody can see them. */
export function hide(mesh: Mesh, hider: Shape, depth = 0.002): Mesh {
  const hidden = (v: number) =>
    hider(mesh.points[v * 3]!, mesh.points[v * 3 + 1]!, mesh.points[v * 3 + 2]!) < -depth;
  const faces: number[] = [];
  for (let f = 0; f < mesh.faces.length; f += 3) {
    const t = mesh.faces.slice(f, f + 3);
    if (!t.every(hidden)) faces.push(...t);
  }
  return tidy(mesh.points, faces);
}

/** Drops the points no triangle uses, and numbers the rest in the order they are used. */
function tidy(points: ArrayLike<number>, faces: number[]): Mesh {
  const map = new Map<number, number>();
  const kept: number[] = [];
  const out = faces.map((v) => {
    let n = map.get(v);
    if (n === undefined) {
      n = map.size;
      map.set(v, n);
      kept.push(points[v * 3]!, points[v * 3 + 1]!, points[v * 3 + 2]!);
    }
    return n;
  });
  return { points: kept, faces: out };
}

interface Edge {
  cost: number;
  a: number;
  b: number;
  /** The two ends' versions when it was priced: an edge whose ends have moved since is out of date. */
  va: number;
  vb: number;
  to: Vec;
}

/** Thins a mesh: joins neighbouring points while the surface moves by less than about `slack` metres. */
export function thin(mesh: Mesh, slack: number): Mesh {
  const P = Float64Array.from(mesh.points);
  const F = Int32Array.from(mesh.faces);
  const count = P.length / 3;
  const around: Set<number>[] = Array.from({ length: count }, () => new Set());
  // Each point's quadric: the sum of squared distances to the planes of the triangles it stands for.
  const Q = new Float64Array(count * 10);
  /** How many triangles that is. */
  const share = new Float64Array(count);
  const version = new Int32Array(count);
  const plane = (a: number, b: number, c: number) => {
    const [ax, ay, az] = [P[a * 3]!, P[a * 3 + 1]!, P[a * 3 + 2]!];
    const [ux, uy, uz] = [P[b * 3]! - ax, P[b * 3 + 1]! - ay, P[b * 3 + 2]! - az];
    const [vx, vy, vz] = [P[c * 3]! - ax, P[c * 3 + 1]! - ay, P[c * 3 + 2]! - az];
    const n: Vec = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = length(...n) || 1e-20;
    return [n[0] / l, n[1] / l, n[2] / l, -(n[0] * ax + n[1] * ay + n[2] * az) / l] as const;
  };
  const add = (v: number, [a, b, c, d]: readonly [number, number, number, number]) => {
    const q = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
    for (let i = 0; i < 10; i++) Q[v * 10 + i]! += q[i]!;
    share[v]!++;
  };
  const uses = new Map<string, number[]>();
  for (let f = 0; f < F.length; f += 3) {
    const t = [F[f]!, F[f + 1]!, F[f + 2]!];
    const p = plane(t[0]!, t[1]!, t[2]!);
    t.forEach((v, i) => {
      around[v]!.add(f);
      add(v, p);
      const w = t[(i + 1) % 3]!;
      const key = v < w ? `${v},${w}` : `${w},${v}`;
      uses.set(key, [...(uses.get(key) ?? []), f]);
    });
  }
  // The open edge left by `hide` stays where it is.
  const fixed = new Uint8Array(count);
  for (const [key, list] of uses) if (list.length !== 2) for (const v of key.split(',')) fixed[Number(v)] = 1;

  const heap: Edge[] = [];
  const push = (e: Edge) => {
    let i = heap.length;
    heap.push(e);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up]!.cost <= e.cost) break;
      heap[i] = heap[up]!;
      i = up;
    }
    heap[i] = e;
  };
  const pop = (): Edge => {
    const top = heap[0]!;
    const last = heap.pop()!;
    const n = heap.length;
    if (!n) return top;
    let i = 0;
    for (;;) {
      let low = 2 * i + 1;
      if (low >= n) break;
      if (low + 1 < n && heap[low + 1]!.cost < heap[low]!.cost) low++;
      if (heap[low]!.cost >= last.cost) break;
      heap[i] = heap[low]!;
      i = low;
    }
    heap[i] = last;
    return top;
  };
  /** How far (x, y, z) is, squared, from the planes both points stand for, on average. */
  const cost = (a: number, b: number, x: number, y: number, z: number) => {
    const q = (i: number) => Q[a * 10 + i]! + Q[b * 10 + i]!;
    const sum =
      x * (q(0) * x + 2 * (q(1) * y + q(2) * z + q(3))) +
      y * (q(4) * y + 2 * (q(5) * z + q(6))) +
      z * (q(7) * z + 2 * q(8)) +
      q(9);
    return Math.max(0, sum) / (share[a]! + share[b]!);
  };
  /** Prices joining two points: the best of their ends and middle. */
  const price = (a: number, b: number) => {
    if (fixed[a] || fixed[b]) return;
    const [ax, ay, az] = [P[a * 3]!, P[a * 3 + 1]!, P[a * 3 + 2]!];
    const [bx, by, bz] = [P[b * 3]!, P[b * 3 + 1]!, P[b * 3 + 2]!];
    // A long edge costs a little more, so flat parts keep well-shaped triangles for the light and the joints.
    const long = 2e-5 * ((ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2);
    const [mx, my, mz] = [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2];
    const middle = cost(a, b, mx, my, mz);
    const atA = cost(a, b, ax, ay, az);
    const atB = cost(a, b, bx, by, bz);
    const least = Math.min(middle, atA, atB);
    if (least + long > slack * slack) return;
    const to: Vec = least === middle ? [mx, my, mz] : least === atA ? [ax, ay, az] : [bx, by, bz];
    push({ cost: least + long, a, b, va: version[a]!, vb: version[b]!, to });
  };
  for (const key of uses.keys()) {
    const [a, b] = key.split(',').map(Number) as [number, number];
    price(a, b);
  }
  const corners = (f: number) => [F[f]!, F[f + 1]!, F[f + 2]!];
  const neighbours = (v: number) => {
    const n = new Set<number>();
    for (const f of around[v]!) for (const w of corners(f)) if (w !== v) n.add(w);
    return n;
  };
  while (heap.length) {
    const { a, b, va, vb, to } = pop();
    if (version[a] !== va || version[b] !== vb) continue;
    const nb = neighbours(b);
    const shared = [...neighbours(a)].filter((v) => nb.has(v));
    if (shared.length !== 2) continue;
    // Not if a triangle would turn over.
    const turns = [a, b].some((v) =>
      [...around[v]!].some((f) => {
        const t = corners(f);
        if (t.includes(a) && t.includes(b)) return false;
        const before = plane(t[0]!, t[1]!, t[2]!);
        const old = [P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!];
        P.set(to, v * 3);
        const after = plane(t[0]!, t[1]!, t[2]!);
        P.set(old, v * 3);
        return before[0] * after[0] + before[1] * after[1] + before[2] * after[2] < 0.5;
      }),
    );
    if (turns) continue;
    P.set(to, a * 3);
    for (let i = 0; i < 10; i++) Q[a * 10 + i]! += Q[b * 10 + i]!;
    share[a]! += share[b]!;
    for (const f of around[b]!) {
      const t = corners(f);
      if (t.includes(a)) {
        for (const v of t) around[v]!.delete(f);
        F[f] = -1;
      } else {
        F[f + t.indexOf(b)] = a;
        around[a]!.add(f);
      }
    }
    around[b] = new Set();
    version[a]!++;
    version[b]!++;
    for (const v of neighbours(a)) price(a, v);
  }
  const faces: number[] = [];
  for (let f = 0; f < F.length; f += 3) if (F[f]! >= 0) faces.push(...corners(f));
  return tidy(P, faces);
}
