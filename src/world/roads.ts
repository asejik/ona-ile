import { FLY_LOW } from './flyovers';
import type { Zone } from './zone';

export interface Segment {
  a: number;
  b: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Half the road width. */
  hw: number;
  /** Index into Zone.roads. */
  road: number;
  /** R3b: 1 when the segment has left the ground, on a flyover's deck or in an underpass (0 on the ramps' feet). */
  lift: 0 | 1;
}

export interface Edge {
  to: number;
  len: number;
  /** False when this direction breaks a one-way rule. */
  ok: boolean;
  /** R5: false when the other way along this edge (from `to` back to this node) breaks a one-way rule. */
  okBack: boolean;
  /** Width of the road this edge belongs to, in metres. */
  w: number;
  /** R3b: 1 when the edge is on a flyover's deck (see Segment.lift). */
  lift: 0 | 1;
}

export interface RoadHit {
  /** Distance from the road edge: negative inside the road, positive outside. */
  dist: number;
  /** The nearest segment, or -1 when none is near. */
  seg: number;
}

const CELL = 20;
const FAR = 99;

/** The road network: segments, adjacency, and a spatial grid for "how far from the road am I?". */
export class RoadNetwork {
  readonly segments: Segment[] = [];
  readonly adjacency: Edge[][];
  /** Widest road meeting at each node, in metres (0 for nodes not on a road). */
  readonly nodeWidth: Float32Array;
  /** Nodes in the largest connected piece of the network (used for routing). */
  readonly mainNodes: number[];
  private readonly main: Uint8Array;
  /**
   * Map C2b: the grid as packed arrays over the network's extent (the city's 380,000 cells as separate lists
   * took over 100 MB): cell k's segments are cellSegs[cellStart[k]] up to cellSegs[cellStart[k + 1]].
   */
  private readonly gx0: number;
  private readonly gy0: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellStart: Int32Array;
  private readonly cellSegs: Int32Array;

  constructor(private readonly zone: Zone) {
    const nodes = zone.nodes;
    this.adjacency = nodes.map(() => []);
    this.nodeWidth = new Float32Array(nodes.length);
    zone.roads.forEach((road, roadIndex) => {
      const oneWay = road.ow === 1 || road.rb === 1;
      for (let i = 0; i < road.p.length - 1; i++) {
        const a = road.p[i]!;
        const b = road.p[i + 1]!;
        if (a === b) continue;
        const [ax, ay] = nodes[a]!;
        const [bx, by] = nodes[b]!;
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.05) continue;
        const lift =
          road.rise && Math.max(Math.abs(road.rise[i]!), Math.abs(road.rise[i + 1]!)) >= FLY_LOW ? 1 : 0;
        this.adjacency[a]!.push({ to: b, len, ok: true, okBack: !oneWay, w: road.w, lift });
        this.adjacency[b]!.push({ to: a, len, ok: !oneWay, okBack: true, w: road.w, lift });
        this.nodeWidth[a] = Math.max(this.nodeWidth[a]!, road.w);
        this.nodeWidth[b] = Math.max(this.nodeWidth[b]!, road.w);
        this.segments.push({ a, b, ax, ay, bx, by, hw: road.w / 2, road: roadIndex, lift });
      }
    });
    // Each segment goes in every cell its box (widened by half the road) touches; counted first, then filled.
    const boxes = new Int32Array(this.segments.length * 4);
    let gx0 = Infinity;
    let gy0 = Infinity;
    let gx1 = -Infinity;
    let gy1 = -Infinity;
    this.segments.forEach((s, i) => {
      boxes[i * 4] = Math.floor((Math.min(s.ax, s.bx) - s.hw) / CELL);
      boxes[i * 4 + 1] = Math.floor((Math.max(s.ax, s.bx) + s.hw) / CELL);
      boxes[i * 4 + 2] = Math.floor((Math.min(s.ay, s.by) - s.hw) / CELL);
      boxes[i * 4 + 3] = Math.floor((Math.max(s.ay, s.by) + s.hw) / CELL);
      gx0 = Math.min(gx0, boxes[i * 4]!);
      gx1 = Math.max(gx1, boxes[i * 4 + 1]!);
      gy0 = Math.min(gy0, boxes[i * 4 + 2]!);
      gy1 = Math.max(gy1, boxes[i * 4 + 3]!);
    });
    if (!this.segments.length) gx0 = gx1 = gy0 = gy1 = 0;
    this.gx0 = gx0;
    this.gy0 = gy0;
    this.cols = gx1 - gx0 + 1;
    this.rows = gy1 - gy0 + 1;
    const start = new Int32Array(this.cols * this.rows + 1);
    const each = (i: number, f: (cell: number) => void) => {
      for (let gx = boxes[i * 4]!; gx <= boxes[i * 4 + 1]!; gx++)
        for (let gy = boxes[i * 4 + 2]!; gy <= boxes[i * 4 + 3]!; gy++)
          f((gy - gy0) * this.cols + (gx - gx0));
    };
    for (let i = 0; i < this.segments.length; i++) each(i, (cell) => start[cell + 1]!++);
    for (let k = 0; k < this.cols * this.rows; k++) start[k + 1]! += start[k]!;
    const fill = start.slice(0, -1);
    const segs = new Int32Array(start[this.cols * this.rows]!);
    for (let i = 0; i < this.segments.length; i++) each(i, (cell) => (segs[fill[cell]!++] = i));
    this.cellStart = start;
    this.cellSegs = segs;
    this.mainNodes = this.largestComponent();
    this.main = new Uint8Array(nodes.length);
    for (const i of this.mainNodes) this.main[i] = 1;
  }

  /** Signed distance to the nearest road edge at (x, y); with `level` (R3b), only roads on that level. */
  nearest(x: number, y: number, level?: number): RoadHit {
    const gx = Math.floor(x / CELL) - this.gx0;
    const gy = Math.floor(y / CELL) - this.gy0;
    if (!(gx >= 0 && gx < this.cols && gy >= 0 && gy < this.rows)) return { dist: FAR, seg: -1 };
    const cell = gy * this.cols + gx;
    let best = FAR;
    let seg = -1;
    for (let k = this.cellStart[cell]!; k < this.cellStart[cell + 1]!; k++) {
      const i = this.cellSegs[k]!;
      const s = this.segments[i]!;
      if (level !== undefined && s.lift !== (level >= 1 ? 1 : 0)) continue;
      const ex = s.bx - s.ax;
      const ey = s.by - s.ay;
      const t = clamp(((x - s.ax) * ex + (y - s.ay) * ey) / (ex * ex + ey * ey), 0, 1);
      const d = Math.hypot(x - (s.ax + t * ex), y - (s.ay + t * ey)) - s.hw;
      if (d < best) {
        best = d;
        seg = i;
      }
    }
    return { dist: best, seg };
  }

  /** C3b: the segments in the grid cells the box touches, in order: every one that reaches into it, and a few more. */
  segmentsNear(x0: number, y0: number, x1: number, y1: number): number[] {
    const found = new Set<number>();
    const c0 = Math.max(0, Math.floor(x0 / CELL) - this.gx0);
    const c1 = Math.min(this.cols - 1, Math.floor(x1 / CELL) - this.gx0);
    const r0 = Math.max(0, Math.floor(y0 / CELL) - this.gy0);
    const r1 = Math.min(this.rows - 1, Math.floor(y1 / CELL) - this.gy0);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const cell = r * this.cols + c;
        for (let k = this.cellStart[cell]!; k < this.cellStart[cell + 1]!; k++) found.add(this.cellSegs[k]!);
      }
    return [...found].sort((a, b) => a - b);
  }

  /** Is this node in the largest connected piece of the network? */
  isMain(node: number): boolean {
    return this.main[node] === 1;
  }

  /** The node of the main network nearest to (x, y), or -1 when it has none. */
  nearestMain(x: number, y: number): number {
    const { nodes } = this.zone;
    const gx = Math.floor(x / CELL) - this.gx0;
    const gy = Math.floor(y / CELL) - this.gy0;
    let best = Infinity;
    let node = -1;
    const look = (c: number, r: number) => {
      if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return;
      const cell = r * this.cols + c;
      for (let k = this.cellStart[cell]!; k < this.cellStart[cell + 1]!; k++) {
        const s = this.segments[this.cellSegs[k]!]!;
        for (const i of [s.a, s.b]) {
          if (!this.main[i]) continue;
          const [nx, ny] = nodes[i]!;
          const d = Math.hypot(nx - x, ny - y);
          if (d < best || (d === best && i < node)) {
            best = d;
            node = i;
          }
        }
      }
    };
    // Ring by ring of cells outwards: every node within k cells' width has been seen once ring k has.
    const rings = Math.max(Math.abs(gx), Math.abs(gx - this.cols), Math.abs(gy), Math.abs(gy - this.rows));
    for (let k = 0; k <= rings && best > (k - 1) * CELL; k++) {
      for (let c = gx - k; c <= gx + k; c++) {
        look(c, gy - k);
        if (k) look(c, gy + k);
      }
      for (let r = gy - k + 1; r < gy + k; r++) {
        look(gx - k, r);
        look(gx + k, r);
      }
    }
    return node;
  }

  /** Name of the road at (x, y), or "" when off-road or unnamed; with `level`, only roads on that level. */
  roadNameAt(x: number, y: number, level?: number): string {
    const hit = this.nearest(x, y, level);
    if (hit.seg < 0 || hit.dist > 1) return '';
    return this.zone.roads[this.segments[hit.seg]!.road]!.n;
  }

  private largestComponent(): number[] {
    const n = this.zone.nodes.length;
    const comp = new Int32Array(n).fill(-1);
    let best = -1;
    let bestSize = 0;
    let c = 0;
    for (let s = 0; s < n; s++) {
      if (comp[s] !== -1 || this.adjacency[s]!.length === 0) continue;
      let size = 0;
      const stack = [s];
      comp[s] = c;
      while (stack.length) {
        const node = stack.pop()!;
        size++;
        for (const e of this.adjacency[node]!) {
          if (comp[e.to] === -1) {
            comp[e.to] = c;
            stack.push(e.to);
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        best = c;
      }
      c++;
    }
    const out: number[] = [];
    for (let i = 0; i < n; i++) if (comp[i] === best) out.push(i);
    return out;
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Points every `every` metres along a road, with the way it runs there and the distance to its nearest junction. */
export function* alongRoad(
  zone: Pick<Zone, 'nodes' | 'roads'>,
  roads: RoadNetwork,
  road: number,
  first: number,
  every: number,
): Generator<{ k: number; x: number; y: number; ux: number; uy: number; junction: number }> {
  const { p } = zone.roads[road]!;
  const at = [0];
  const corners: number[] = [];
  for (let i = 0; i < p.length; i++) {
    if (i) {
      const [ax, ay] = zone.nodes[p[i - 1]!]!;
      const [bx, by] = zone.nodes[p[i]!]!;
      at.push(at[i - 1]! + Math.hypot(bx - ax, by - ay));
    }
    // Two pieces meet at a plain point of a road; the end of one is a corner too.
    if (roads.adjacency[p[i]!]!.length !== 2) corners.push(at[i]!);
  }
  let i = 1;
  for (let d = first, k = 0; d < at.at(-1)!; d += every, k++) {
    while (at[i]! < d) i++;
    const [ax, ay] = zone.nodes[p[i - 1]!]!;
    const [bx, by] = zone.nodes[p[i]!]!;
    const len = at[i]! - at[i - 1]!;
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    const t = d - at[i - 1]!;
    let junction = Infinity;
    for (const c of corners) junction = Math.min(junction, Math.abs(c - d));
    yield { k, x: ax + ux * t, y: ay + uy * t, ux, uy, junction };
  }
}
