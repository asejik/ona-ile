/**
 * GERI-1: underpasses, flyovers the other way up. A main road (build_zone.py gives it a `rise` below 0: how far it
 * lies under the ground at each of its points) sinks down a ramp into a walled cutting, passes under the roads that
 * cross it on bridges, and climbs out again. The world has the same two levels there as at a flyover: 0 is the
 * ground, with the bridges, and 1 is the road that has left it. Down to FLY_LOW the ramp's foot is shared.
 *
 * The ground itself is a grid of 20 m cells, too coarse for a cutting, so it keeps its height and has `holes`:
 * the ground's mesh and the islands leave them out, and the cutting has a floor and walls of its own.
 */
import type { MapPoint } from './polygons';
import { densify, lineDist, offsetLine, PARAPET } from './rivers';
import type { Zone } from './zone';

type Pt = [number, number];

/** Metres below the ground down to which the ramp's foot is shared by both levels: FLY_LOW, as build_zone.py has it. */
export const UNDER_LOW = 0.6;
/** The cutting's width past the road's edge (keep in step with build_zone.py). */
export const UNDER_MARGIN = 1.0;
/** The thickness of the bridges over the cutting. */
export const UNDER_DECK = 1.0;
/** The bridges' width past their road's edge: its shoulder and the rail. */
const BRIDGE_MARGIN = 1.6;
/** On the ground, the cutting itself is solid from this depth on; its rails start at UNDER_LOW. */
const BLOCK_FROM = 1.2;
/** The rail along the top of the walls: its middle, past the cutting's edge. */
const RAIL_OUT = PARAPET.thick / 2;
const CELL = 10;

/** One carriageway's cutting: the sunk roads that carry on from each other. */
export interface Cutting {
  /** Indices into Zone.roads. */
  roads: number[];
  /** The centre line, a point every 2 m, and how deep the road lies at each. */
  pts: Pt[];
  depth: number[];
  /** Half the cutting's width. */
  hw: number;
}

/** A road that crosses a cutting on a bridge. */
export interface Crossing {
  road: number;
  /** Its centre line over the cutting and some way on to either side, a point every metre. */
  pts: Pt[];
  /** Half the bridge's width. */
  hw: number;
}

const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);

/** Is this road sunk into an underpass's cutting? */
export const isSunk = (r: { rise?: number[] }): boolean => !!r.rise && r.rise.some((h) => h < 0);

/** Which way a road leaves the ground: 1 up a flyover, -1 down an underpass, 0 not at all. */
export const roadLevel = (r: { rise?: number[] }): -1 | 0 | 1 => (!r.rise ? 0 : isSunk(r) ? -1 : 1);

export class Underpasses {
  readonly list: Cutting[];
  readonly crossings: Crossing[] = [];
  /** Lines along the top of the cuttings' walls; and the rails on them, which stop where a bridge crosses. */
  readonly walls: Pt[][] = [];
  readonly rails: Pt[][] = [];
  /** The rails along the bridges' edges, over the cutting. */
  readonly bridgeRails: Pt[][] = [];
  /** The openings in the ground: convex, counter-clockwise, one after another along each cutting. */
  readonly holes: Pt[][] = [];
  /** What the keke can't drive through on the ground, and down in the cutting. */
  readonly ground: number[][] = [];
  readonly below: number[][] = [];
  /** Per grid cell, the pieces of the cuttings that reach it, as flat [cutting, piece] pairs. */
  private readonly cells = new Map<number, number[]>();

  constructor(zone: Pick<Zone, 'roads' | 'nodes'>) {
    this.list = cuttings(zone);
    if (!this.list.length) return;
    this.list.forEach((c, i) => this.index(c, i));
    this.findCrossings(zone);
    for (const c of this.list) {
      const others = this.list.filter((o) => o !== c);
      const out = c.hw + RAIL_OUT;
      for (const side of [1, -1]) {
        // The outer edges only: not inside the other half of a dual road.
        const edge = offsetLine(c.pts, side * out);
        const wall = (p: Pt, k: number) =>
          at(c.depth, k) >= UNDER_LOW && !others.some((o) => probe(o, p)[0] < o.hw + RAIL_OUT - 0.05);
        this.walls.push(...stretches(edge, wall));
        this.rails.push(...stretches(edge, (p, k) => wall(p, k) && !this.onBridge(p, RAIL_OUT)));
      }
      this.holes.push(...holesOf(c, c.hw));
    }
    for (const b of this.crossings)
      for (const side of [1, -1])
        this.bridgeRails.push(
          ...stretches(offsetLine(b.pts, side * (b.hw - BRIDGE_MARGIN + PARAPET.out)), (p) =>
            this.list.some((c) => {
              const [d, depth] = probe(c, p);
              return d < c.hw + PARAPET.thick && depth >= UNDER_LOW;
            }),
          ),
        );
    for (const run of this.walls) this.below.push(...strips(run));
    for (const run of [...this.rails, ...this.bridgeRails]) this.ground.push(...strips(run));
    // The open cutting, for whatever stands or walks: nothing is on the ground there but the bridges.
    for (const c of this.list) {
      const [left, right] = [offsetLine(c.pts, c.hw), offsetLine(c.pts, -c.hw)];
      for (let k = 1; k < c.pts.length; k++) {
        if (Math.min(c.depth[k - 1]!, c.depth[k]!) < BLOCK_FROM) continue;
        const quad = [left[k - 1]!, right[k - 1]!, right[k]!, left[k]!];
        if (quad.some((p) => this.onBridge(p, 0)) || this.onBridge(c.pts[k]!, 0)) continue;
        this.ground.push(quad.flat());
      }
    }
  }

  /** How far the road lies below the ground at (x, y), the deepest of the cuttings there, or -1 outside them. */
  depthAt(x: number, y: number): number {
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL)));
    let best = -1;
    if (!list) return best;
    for (let j = 0; j < list.length;) {
      const i = list[j]!;
      const c = this.list[i]!;
      let d = Infinity;
      let depth = 0;
      for (; j < list.length && list[j] === i; j += 2) {
        const k = list[j + 1]!;
        const [dk, t] = toPiece(c.pts[k - 1]!, c.pts[k]!, x, y);
        if (dk < d) {
          d = dk;
          depth = c.depth[k - 1]! + (c.depth[k]! - c.depth[k - 1]!) * t;
        }
      }
      // A little past the edge, so the cutting's own edge is always in it.
      if (d <= c.hw + 0.05) best = Math.max(best, depth);
    }
    return best;
  }

  /** Is (x, y) on or under one of the bridges over a cutting? */
  bridged(x: number, y: number): boolean {
    return this.depthAt(x, y) > 0 && this.onBridge([x, y], BRIDGE_MARGIN - PARAPET.out);
  }

  /** Is there an opening in the ground within `m` metres of (x, y)? */
  near(x: number, y: number, m: number): boolean {
    return this.list.some((c) => {
      const [d, depth] = probe(c, [x, y]);
      return d < c.hw + m && depth > 0;
    });
  }

  /** The openings that reach into a box. */
  holesIn(x0: number, y0: number, x1: number, y1: number): readonly (readonly MapPoint[])[] {
    return this.holes.filter(
      (h) =>
        h.some((p) => p[0] > x0) &&
        h.some((p) => p[0] < x1) &&
        h.some((p) => p[1] > y0) &&
        h.some((p) => p[1] < y1),
    );
  }

  /** Between a bridge's rails, or up to `m` metres past their middles. */
  private onBridge(p: Pt, m: number): boolean {
    return this.crossings.some((b) => lineDist(p[0], p[1], b.pts) < b.hw - BRIDGE_MARGIN + PARAPET.out + m);
  }

  private index(c: Cutting, i: number): void {
    const m = c.hw + 0.05;
    for (let k = 1; k < c.pts.length; k++) {
      const [ax, ay] = c.pts[k - 1]!;
      const [bx, by] = c.pts[k]!;
      for (let cx = Math.floor((Math.min(ax, bx) - m) / CELL); cx * CELL <= Math.max(ax, bx) + m; cx++)
        for (let cy = Math.floor((Math.min(ay, by) - m) / CELL); cy * CELL <= Math.max(ay, by) + m; cy++) {
          const list = this.cells.get(cellKey(cx, cy));
          if (list) list.push(i, k);
          else this.cells.set(cellKey(cx, cy), [i, k]);
        }
    }
  }

  private findCrossings(zone: Pick<Zone, 'roads' | 'nodes'>): void {
    const all = this.list.flatMap((c) => c.pts);
    const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
    const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
    zone.roads.forEach((r, road) => {
      if (r.rise) return;
      const near = r.p.some((i) => {
        const [x, y] = zone.nodes[i]!;
        return x > x0 - 50 && x < x1 + 50 && y > y0 - 50 && y < y1 + 50;
      });
      if (!near) return;
      let pts = densify(
        r.p.map((i): Pt => [zone.nodes[i]![0], zone.nodes[i]![1]]),
        1,
      );
      const open = (p: Pt) => this.depthAt(p[0], p[1]) >= UNDER_LOW;
      if (r.p[0] === r.p.at(-1)) {
        // A roundabout's ring has no end: start it somewhere on the ground.
        const from = pts.findIndex((p) => !open(p));
        pts = [...pts.slice(from), ...pts.slice(1, from + 1)];
      }
      for (let k = 0; k < pts.length; k++) {
        if (!open(pts[k]!)) continue;
        let last = k;
        while (last + 1 < pts.length && open(pts[last + 1]!)) last++;
        // Far enough on that the bridge's corners reach the ground where it crosses at a slant.
        this.crossings.push({
          road,
          pts: pts.slice(Math.max(0, k - 12), last + 13),
          hw: r.w / 2 + BRIDGE_MARGIN,
        });
        k = last;
      }
    });
  }
}

const known = new WeakMap<object, Underpasses>();
/** The zone's underpasses, worked out once. */
export function underpassesOf(zone: Pick<Zone, 'roads' | 'nodes'>): Underpasses {
  let u = known.get(zone.roads);
  if (!u) known.set(zone.roads, (u = new Underpasses(zone)));
  return u;
}

/** The openings along a cutting, `hw` metres to either side of its middle: as few as follow its bends. */
export function holesOf(c: Cutting, hw: number): Pt[][] {
  const open = c.pts.filter((_, k) => Math.max(c.depth[k]!, c.depth[k + 1] ?? 0, c.depth[k - 1] ?? 0) > 0);
  if (open.length < 2) return [];
  const line = straighten(open, 0.02);
  const [left, right] = [mitred(line, hw), mitred(line, -hw)];
  return line.slice(1).map((_, k) => [left[k]!, right[k]!, right[k + 1]!, left[k + 1]!]);
}

/** The sunk roads, joined up where one carries on from another. */
function cuttings(zone: Pick<Zone, 'roads' | 'nodes'>): Cutting[] {
  const sunk = zone.roads.map((_, i) => i).filter((i) => isSunk(zone.roads[i]!));
  const starts = new Map(sunk.map((i) => [zone.roads[i]!.p[0]!, i]));
  const ends = new Set(sunk.map((i) => zone.roads[i]!.p.at(-1)!));
  return sunk
    .filter((i) => !ends.has(zone.roads[i]!.p[0]!))
    .map((head) => {
      const roads: number[] = [];
      const pts: Pt[] = [];
      const depth: number[] = [];
      for (let i: number | undefined = head; i !== undefined; i = starts.get(zone.roads[i]!.p.at(-1)!)) {
        const r = zone.roads[i]!;
        roads.push(i);
        r.p.forEach((node, k) => {
          const b = zone.nodes[node]!;
          const a = pts.at(-1);
          if (!a) {
            pts.push([b[0], b[1]]);
            depth.push(-r.rise![k]!);
            return;
          }
          const d0 = depth.at(-1)!;
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 0.01) return;
          const n = Math.max(1, Math.ceil(len / 2));
          for (let j = 1; j <= n; j++) {
            pts.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
            depth.push(d0 + ((-r.rise![k]! - d0) * j) / n);
          }
        });
      }
      return { roads, pts, depth, hw: zone.roads[head]!.w / 2 + UNDER_MARGIN };
    });
}

/** Distance from (x, y) to the piece a-b, and how far along it the nearest point is (0 to 1). */
function toPiece(a: Pt, b: Pt, x: number, y: number): [number, number] {
  const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
  return [Math.hypot(x - a[0] - t * ex, y - a[1] - t * ey), t];
}

/** Distance from a point to a cutting's middle line, and how deep its road is there. */
function probe(c: Cutting, [x, y]: Pt): [number, number] {
  let best = Infinity;
  let depth = 0;
  for (let k = 1; k < c.pts.length; k++) {
    const [d, t] = toPiece(c.pts[k - 1]!, c.pts[k]!, x, y);
    if (d < best) {
      best = d;
      depth = c.depth[k - 1]! + (c.depth[k]! - c.depth[k - 1]!) * t;
    }
  }
  return [best, depth];
}

/** A value along a line, at a place between its points. */
function at(list: readonly number[], k: number): number {
  const i = Math.min(list.length - 1, Math.floor(k));
  const next = list[Math.min(list.length - 1, i + 1)]!;
  return list[i]! + (next - list[i]!) * (k - i);
}

/** The stretches of a line where `keep` holds (given a point and its place along the line), to a few centimetres. */
export function stretches(line: readonly Pt[], keep: (p: Pt, k: number) => boolean): Pt[][] {
  const out: Pt[][] = [];
  const point = (k: number): Pt => {
    const [a, b, t] = [line[Math.floor(k)]!, line[Math.floor(k) + 1]!, k % 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  let run: Pt[] = [];
  let was = keep(line[0]!, 0);
  if (was) run.push(line[0]!);
  for (let k = 1; k < line.length; k++) {
    const is = keep(line[k]!, k);
    if (is !== was) {
      let [lo, hi] = [k - 1, k];
      for (let n = 0; n < 6; n++) {
        const mid = (lo + hi) / 2;
        if (keep(point(mid), mid) === was) lo = mid;
        else hi = mid;
      }
      run.push(point((lo + hi) / 2));
      if (was) {
        out.push(run);
        run = [];
      }
    }
    if (is) run.push(line[k]!);
    was = is;
  }
  if (run.length > 1) out.push(run);
  return out.filter((r) => r.length > 1);
}

/** Thin counter-clockwise rectangles along a line, as thick as a rail. */
function strips(run: readonly Pt[]): number[][] {
  return run.slice(1).map((b, k) => {
    const a = run[k]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [(-(b[1] - a[1]) / l) * RAIL_OUT, ((b[0] - a[0]) / l) * RAIL_OUT];
    return [a[0] - nx, a[1] - ny, b[0] - nx, b[1] - ny, b[0] + nx, b[1] + ny, a[0] + nx, a[1] + ny];
  });
}

/** The line without the points that lie within `tol` metres of a straight one. */
function straighten(line: readonly Pt[], tol: number): Pt[] {
  let far = 0;
  let best = tol;
  for (let k = 1; k < line.length - 1; k++) {
    const [d] = toPiece(line[0]!, line.at(-1)!, line[k]![0], line[k]![1]);
    if (d > best) [far, best] = [k, d];
  }
  if (!far) return [line[0]!, line.at(-1)!];
  return [...straighten(line.slice(0, far + 1), tol), ...straighten(line.slice(far), tol).slice(1)];
}

/** The line moved `d` metres to its left, every piece of it by the full distance. */
function mitred(line: readonly Pt[], d: number): Pt[] {
  const way = line.slice(1).map((b, k): Pt => {
    const a = line[k]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  });
  return line.map((p, k) => {
    const [a, b] = [way[Math.max(0, k - 1)]!, way[Math.min(way.length - 1, k)]!];
    const m = d / (1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * m, p[1] + (a[1] + b[1]) * m];
  });
}
