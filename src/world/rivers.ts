/**
 * R3a: rivers run in channels cut into the ground, and the roads cross them on bridges.
 *
 * The channel is cut at the ground grid's corners (so the drawn ground and `Terrain` agree), deepest along
 * the river and easing out to nothing a little way off. A road crossing a river keeps the ground's height
 * from before the cut: that stretch is the bridge's deck, with parapets along its edges.
 */
import type { Zone } from './zone';

type Pt = [number, number];

/** How deep the channel is (game metres), how far from the river it stays that deep, and where it ends. */
export const CHANNEL = { depth: 3.5, full: 8, edge: 24 } as const;
/** Parapets stand where the ground under the deck is at least this far down. */
const PARAPET_FROM = 0.3;
/** The deck ends where the cut under the road is less than this (the step is hidden in the road's slope). */
const DECK_END = 0.05;
/** How far a bridge may reach from the river along its road, each way. */
const REACH = 80;
const CELL = 40;

/** The rivers' centre lines, kept in a grid of cells for quick lookups nearby. */
export class Channels {
  /** Per segment: ax, ay, bx, by. */
  private readonly segs: number[] = [];
  private readonly cells = new Map<number, number[]>();

  constructor(rivers: Zone['rivers']) {
    for (const river of rivers) {
      for (let k = 1; k < river.p.length; k++) {
        const [ax, ay] = river.p[k - 1]!;
        const [bx, by] = river.p[k]!;
        const s = this.segs.length / 4;
        this.segs.push(ax, ay, bx, by);
        const m = CHANNEL.edge;
        for (
          let cx = Math.floor((Math.min(ax, bx) - m) / CELL);
          cx <= Math.floor((Math.max(ax, bx) + m) / CELL);
          cx++
        )
          for (
            let cy = Math.floor((Math.min(ay, by) - m) / CELL);
            cy <= Math.floor((Math.max(ay, by) + m) / CELL);
            cy++
          ) {
            const key = cellKey(cx, cy);
            const list = this.cells.get(key);
            if (list) list.push(s);
            else this.cells.set(key, [s]);
          }
      }
    }
  }

  get empty(): boolean {
    return this.segs.length === 0;
  }

  /** Distance to the nearest river centre line, if one is within the channel's reach; else Infinity. */
  distance(x: number, y: number): number {
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!list) return Infinity;
    let best = Infinity;
    for (const s of list) best = Math.min(best, segDist(x, y, this.segs, s * 4));
    return best;
  }

  /** How far the ground is lowered at (x, y). */
  depth(x: number, y: number): number {
    const d = this.distance(x, y);
    if (d <= CHANNEL.full) return CHANNEL.depth;
    if (d >= CHANNEL.edge) return 0;
    const t = (d - CHANNEL.full) / (CHANNEL.edge - CHANNEL.full);
    return CHANNEL.depth * (1 - t * t * (3 - 2 * t));
  }
}

const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);

function segDist(x: number, y: number, s: readonly number[], o: number): number {
  return distTo(x, y, s[o]!, s[o + 1]!, s[o + 2]!, s[o + 3]!);
}

/** Distance from (x, y) to the segment from (ax, ay) to (bx, by). */
function distTo(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const ex = bx - ax;
  const ey = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
  return Math.hypot(x - ax - t * ex, y - ay - t * ey);
}

/** Distance from a point to a polyline. */
export function lineDist(x: number, y: number, pts: readonly Pt[]): number {
  let best = Infinity;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]!;
    const b = pts[k]!;
    best = Math.min(best, distTo(x, y, a[0], a[1], b[0], b[1]));
  }
  return best;
}

export interface Bridge {
  /** The road (index in the zone's roads) whose crossing this is. */
  road: number;
  /** It and the roads it runs on into, on either side. */
  chain: number[];
  /** True where the road crosses the river; false for a road joining another bridge's deck. */
  crossing: boolean;
  /** The deck's centre line, from one end to the other. */
  pts: Pt[];
  /** Half the deck's width: the road's, plus room for the parapets. */
  hw: number;
  /** Bounding box of the deck: x0, y0, x1, y1. */
  box: [number, number, number, number];
  /** Where the road crosses the river's centre line, and the river's half-width there. */
  at: Pt;
  river: number;
  /** The parapets: lines along the deck's outer edges, where the ground below has dropped away. */
  parapets: Pt[][];
  /** Piers on the river's banks: a point on the deck's centre line and the deck's heading there. */
  piers: { p: Pt; h: number }[];
}

/** The deck's width beyond the road's edge: room for the road's shoulder and drains, then the parapet. */
export const DECK_MARGIN = 1.6;
/** The parapet's distance out from the road's edge (its middle), its thickness and height. */
export const PARAPET = { out: 1.4, thick: 0.3, height: 0.85 } as const;

/**
 * Every place a road crosses a river, as a bridge. `cut(x, y)` is how far the ground there was lowered
 * (Terrain.cutAt). OpenStreetMap splits a road at each end of its bridge, so a bridge follows its road into
 * the stretch on either side until the cut runs out (or a junction).
 */
export function findBridges(
  zone: Pick<Zone, 'roads' | 'nodes' | 'rivers'>,
  cut: (x: number, y: number) => number,
): Bridge[] {
  const { roads, nodes, rivers } = zone;
  // C3b: how many roads meet at each node, and their numbers added up: where there are two, taking one from the
  // sum leaves the other. (A list per node took a good part of the city's start-up.)
  const count = new Uint8Array(nodes.length);
  const sum = new Float64Array(nodes.length);
  const last = new Int32Array(nodes.length).fill(-1);
  roads.forEach((r, i) => {
    for (const n of r.p) {
      if (last[n] === i) continue;
      last[n] = i;
      if (count[n]! < 255) count[n]!++;
      sum[n]! += i;
    }
  });
  const pt = (n: number): Pt => [nodes[n]![0], nodes[n]![1]];
  /** The road that carries on from road `ri` at its end node `n`, if the road simply continues there. */
  const next = (ri: number, n: number): number | null => {
    if (count[n] !== 2) return null;
    const other = sum[n]! - ri;
    const q = roads[other]!;
    return q.p[0] === n || q.p[q.p.length - 1] === n ? other : null;
  };
  const bridges: Bridge[] = [];
  // C2b: the rivers' segments in a grid of cells, numbered river by river, so a road segment checks only
  // those in its cells, in the same order as checking every river (the city has 17,000 roads and 62 rivers).
  const rsegs: [Pt, Pt][] = [];
  const rcells = new Map<number, number[]>();
  for (const river of rivers)
    for (let m = 1; m < river.p.length; m++) {
      const a = river.p[m - 1]!;
      const b = river.p[m]!;
      forCells(a, b, (key) => {
        const list = rcells.get(key);
        if (list) list.push(rsegs.length);
        else rcells.set(key, [rsegs.length]);
      });
      rsegs.push([a, b]);
    }
  // Nearly every road has no river anywhere near it (C3b).
  const boxes = roadBoxes({ roads, nodes });
  const wet = new CellMask(rcells.keys());
  roads.forEach((road, ri) => {
    if (!wet.touches(boxes, ri * 4, 0)) return;
    const own = road.p.map(pt);
    const crossings: Pt[] = [];
    for (let k = 1; k < own.length; k++) {
      const near = new Set<number>();
      forCells(own[k - 1]!, own[k]!, (key) => rcells.get(key)?.forEach((i) => near.add(i)));
      for (const i of [...near].sort((a, b) => a - b)) {
        const q = cross(own[k - 1]!, own[k]!, rsegs[i]![0], rsegs[i]![1]);
        if (q) crossings.push(q);
      }
    }
    if (!crossings.length) return;
    // The road with the stretches before and after it.
    const chain: Pt[] = [...own];
    const used = new Set([ri]);
    for (const end of [0, 1] as const) {
      let cur = ri;
      let node = end ? road.p[road.p.length - 1]! : road.p[0]!;
      let length = 0;
      while (length < REACH) {
        const q = next(cur, node);
        if (q === null || used.has(q)) break;
        used.add(q);
        const qp = roads[q]!.p;
        // Its points running away from the shared node.
        const away = (qp[0] === node ? qp : [...qp].reverse()).slice(1);
        const pts = away.map(pt);
        let prev = pt(node);
        for (const p of pts) {
          length += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
          prev = p;
        }
        if (end) chain.push(...pts);
        else chain.unshift(...pts.reverse());
        node = away[away.length - 1]!;
        cur = q;
      }
    }
    const along = lengths(chain);
    const total = along[along.length - 1]!;
    const spans: [number, number, Pt][] = [];
    for (const c of crossings) {
      const s = project(chain, along, c);
      let s0 = s;
      let s1 = s;
      while (s0 > 0 && cut(...pointAt(chain, along, s0)) >= DECK_END) s0 = Math.max(0, s0 - 1);
      while (s1 < total && cut(...pointAt(chain, along, s1)) >= DECK_END) s1 = Math.min(total, s1 + 1);
      const last = spans[spans.length - 1];
      if (last && s0 <= last[1]) last[1] = Math.max(last[1], s1);
      else spans.push([s0, s1, c]);
    }
    for (const [s0, s1, c] of spans) {
      const pts = slice(chain, along, s0, s1);
      const hw = road.w / 2 + DECK_MARGIN;
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      bridges.push({
        road: ri,
        chain: [...used],
        crossing: true,
        pts,
        hw,
        box: [Math.min(...xs) - hw, Math.min(...ys) - hw, Math.max(...xs) + hw, Math.max(...ys) + hw],
        at: c,
        river: riverHalfWidth(rivers, c),
        parapets: [],
        piers: piers(pts, rivers, c),
      });
    }
  });
  // A road joining on a deck leaves it at the deck's height too, until the cut under it runs out.
  const onBridges = new Set(bridges.flatMap((b) => b.chain));
  for (const b of [...bridges]) {
    for (const ri of boxesTouching(boxes, b.box)) {
      if (onBridges.has(ri)) continue;
      const road = roads[ri]!;
      road.p.forEach((n, k) => {
        const [x, y] = pt(n);
        if (!onDeck(b, x, y)) return;
        for (const dir of [-1, 1]) {
          const line: Pt[] = [];
          for (let i = k; i >= 0 && i < road.p.length; i += dir) line.push(pt(road.p[i]!));
          if (line.length < 2) continue;
          const along = lengths(line);
          const total = along[along.length - 1]!;
          let s1 = 0;
          while (s1 < total && s1 < REACH && cut(...pointAt(line, along, s1)) >= DECK_END)
            s1 = Math.min(total, s1 + 1);
          if (s1 < 1) continue;
          const pts = slice(line, along, 0, s1);
          const hw = road.w / 2 + DECK_MARGIN;
          const xs = pts.map((p) => p[0]);
          const ys = pts.map((p) => p[1]);
          bridges.push({
            road: ri,
            chain: [ri],
            crossing: false,
            pts,
            hw,
            box: [Math.min(...xs) - hw, Math.min(...ys) - hw, Math.max(...xs) + hw, Math.max(...ys) + hw],
            at: [x, y],
            river: riverHalfWidth(rivers, [x, y]),
            parapets: [],
            piers: [],
          });
          onBridges.add(ri);
        }
      });
    }
  }
  // Parapets along each deck's outer edges, where the ground has dropped away and no other road's surface
  // is there (the other half of a dual carriageway, or a road joining).
  for (const b of bridges) {
    const reach = [b.box[0] - 60, b.box[1] - 60, b.box[2] + 60, b.box[3] + 60];
    const others: { r: (typeof roads)[number]; pts: Pt[] }[] = [];
    for (const i of boxesTouching(boxes, reach)) {
      if (b.chain.includes(i)) continue;
      const r = roads[i]!;
      const pts = r.p.map(pt);
      if (pts.some(([x, y]) => near(b.box, x, y, 60))) others.push({ r, pts });
    }
    for (const side of [1, -1]) {
      const off = side * (b.hw - DECK_MARGIN + PARAPET.out);
      let run: Pt[] = [];
      for (const p of offsetLine(densify(b.pts, 2), off)) {
        const keep =
          cut(p[0], p[1]) >= PARAPET_FROM &&
          !others.some(({ r, pts }) => lineDist(p[0], p[1], pts) < r.w / 2);
        if (keep) run.push(p);
        else {
          if (run.length > 1) b.parapets.push(run);
          run = [];
        }
      }
      if (run.length > 1) b.parapets.push(run);
    }
  }
  return bridges;
}

/** Every road's bounding box, flat: [x0, y0, x1, y1] per road. */
function roadBoxes({ roads, nodes }: Pick<Zone, 'roads' | 'nodes'>): Float64Array {
  const out = new Float64Array(roads.length * 4);
  roads.forEach((r, i) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const n of r.p) {
      const [x, y] = nodes[n]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    out.set([x0, y0, x1, y1], i * 4);
  });
  return out;
}

/** Which of `boxes` (flat, as from roadBoxes) touch box `b`, in order. */
function boxesTouching(boxes: Float64Array, b: readonly number[]): number[] {
  const out: number[] = [];
  const [x0, y0, x1, y1] = b as [number, number, number, number];
  for (let o = 0; o < boxes.length; o += 4)
    if (boxes[o]! <= x1 && x0 <= boxes[o + 2]! && boxes[o + 1]! <= y1 && y0 <= boxes[o + 3]!) out.push(o / 4);
  return out;
}

/** The cells of the CELL grid that hold something, for a quick "is there any near this box?". */
class CellMask {
  private readonly c0: number;
  private readonly r0: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly on: Uint8Array;

  constructor(keys: Iterable<number>) {
    const cells = [...keys].map((k) => [Math.floor(k / 65536) - 32768, (k % 65536) - 32768] as const);
    let [c0, r0, c1, r1] = [0, 0, -1, -1];
    if (cells.length) [c0, r0, c1, r1] = boxOf(cells);
    this.c0 = c0;
    this.r0 = r0;
    this.cols = c1 - c0 + 1;
    this.rows = r1 - r0 + 1;
    this.on = new Uint8Array(this.cols * this.rows);
    for (const [c, r] of cells) this.on[(r - r0) * this.cols + (c - c0)] = 1;
  }

  /** Is there one in the cells of the box at `boxes[o]`, widened by `pad`? */
  touches(boxes: Float64Array, o: number, pad: number): boolean {
    const c0 = Math.max(0, Math.floor((boxes[o]! - pad) / CELL) - this.c0);
    const r0 = Math.max(0, Math.floor((boxes[o + 1]! - pad) / CELL) - this.r0);
    const c1 = Math.min(this.cols - 1, Math.floor((boxes[o + 2]! + pad) / CELL) - this.c0);
    const r1 = Math.min(this.rows - 1, Math.floor((boxes[o + 3]! + pad) / CELL) - this.r0);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (this.on[r * this.cols + c]) return true;
    return false;
  }
}

function boxOf(pts: readonly (readonly [number, number])[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

const overlaps = (a: readonly number[], b: readonly number[]) =>
  a[0]! <= b[2]! && b[0]! <= a[2]! && a[1]! <= b[3]! && b[1]! <= a[3]!;

/** Calls `f` with the key of every grid cell the box of segment a-b touches. */
function forCells(a: readonly number[], b: readonly number[], f: (key: number) => void): void {
  for (
    let cx = Math.floor(Math.min(a[0]!, b[0]!) / CELL);
    cx <= Math.floor(Math.max(a[0]!, b[0]!) / CELL);
    cx++
  )
    for (
      let cy = Math.floor(Math.min(a[1]!, b[1]!) / CELL);
      cy <= Math.floor(Math.max(a[1]!, b[1]!) / CELL);
      cy++
    )
      f(cellKey(cx, cy));
}

function near(box: readonly number[], x: number, y: number, m: number): boolean {
  return x > box[0]! - m && x < box[2]! + m && y > box[1]! - m && y < box[3]! + m;
}

/** Is (x, y) on a bridge's deck? */
export function onDeck(b: Bridge, x: number, y: number): boolean {
  return near(b.box, x, y, 0) && lineDist(x, y, b.pts) <= b.hw;
}

/** Where the deck passes over each bank: a little way out from the water on both sides of the crossing. */
function piers(pts: readonly Pt[], rivers: Zone['rivers'], at: Pt): { p: Pt; h: number }[] {
  const out: { p: Pt; h: number }[] = [];
  const bank = riverHalfWidth(rivers, at) + 1.5;
  const line = densify(pts, 0.5);
  // Only whether a point is nearer than `bank` matters, so river segments further than that from the deck are
  // left out.
  const box = boxOf(line);
  const reach = [box[0] - bank, box[1] - bank, box[2] + bank, box[3] + bank];
  const near: Pt[][] = [];
  for (const r of rivers)
    for (let m = 1; m < r.p.length; m++) {
      const seg = [r.p[m - 1]!, r.p[m]!];
      if (overlaps(boxOf(seg), reach)) near.push(seg);
    }
  const dist = line.map(([x, y]) => near.reduce((d, seg) => Math.min(d, lineDist(x, y, seg)), Infinity));
  for (let k = 1; k < line.length; k++) {
    if (dist[k - 1]! < bank === dist[k]! < bank) continue;
    const [ax, ay] = line[k - 1]!;
    const [bx, by] = line[k]!;
    out.push({ p: [(ax + bx) / 2, (ay + by) / 2], h: Math.atan2(by - ay, bx - ax) });
  }
  return out;
}

function riverHalfWidth(rivers: Zone['rivers'], [x, y]: Pt): number {
  let best = Infinity;
  let hw = 4;
  for (const r of rivers) {
    const d = lineDist(x, y, r.p);
    if (d < best) {
      best = d;
      hw = r.w / 2;
    }
  }
  return hw;
}

function cross(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const cr = (o: Pt, p: Pt, q: Pt) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cr(c, d, a);
  const d2 = cr(c, d, b);
  const d3 = cr(a, b, c);
  const d4 = cr(a, b, d);
  if (d1 > 0 === d2 > 0 || d3 > 0 === d4 > 0) return null;
  const t = d1 / (d1 - d2);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function lengths(pts: readonly Pt[]): number[] {
  const out = [0];
  for (let k = 1; k < pts.length; k++)
    out.push(out[k - 1]! + Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![1] - pts[k - 1]![1]));
  return out;
}

function pointAt(pts: readonly Pt[], along: readonly number[], s: number): Pt {
  let k = 1;
  while (k < pts.length - 1 && along[k]! < s) k++;
  const l = along[k]! - along[k - 1]! || 1;
  const t = Math.max(0, Math.min(1, (s - along[k - 1]!) / l));
  const [ax, ay] = pts[k - 1]!;
  const [bx, by] = pts[k]!;
  return [ax + (bx - ax) * t, ay + (by - ay) * t];
}

/** How far along the line its nearest point to `p` is. */
function project(pts: readonly Pt[], along: readonly number[], [x, y]: Pt): number {
  let best = Infinity;
  let s = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1]!;
    const ex = pts[k]![0] - ax;
    const ey = pts[k]![1] - ay;
    const l2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / l2));
    const d = Math.hypot(x - ax - t * ex, y - ay - t * ey);
    if (d < best) {
      best = d;
      s = along[k - 1]! + t * Math.sqrt(l2);
    }
  }
  return s;
}

/** The part of the line from `s0` to `s1` along it. */
function slice(pts: readonly Pt[], along: readonly number[], s0: number, s1: number): Pt[] {
  const out: Pt[] = [pointAt(pts, along, s0)];
  for (let k = 0; k < pts.length; k++) if (along[k]! > s0 && along[k]! < s1) out.push(pts[k]!);
  out.push(pointAt(pts, along, s1));
  return out;
}

/** The line with points added so none are more than `step` apart. */
export function densify(pts: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [pts[0]!];
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1]!;
    const [bx, by] = pts[k]!;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let i = 1; i <= n; i++) out.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
  }
  return out;
}

/** The line moved sideways by `d` (to the left of its direction when positive). */
export function offsetLine(pts: readonly Pt[], d: number): Pt[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - ((b[1] - a[1]) / l) * d, p[1] + ((b[0] - a[0]) / l) * d];
  });
}

/**
 * What the keke can't drive through: the water (except where a road runs by it or over it) and the bridges'
 * parapets. Polygons as flat [x0, y0, x1, y1, ...] lists.
 */
export function riverObstacles(
  zone: Pick<Zone, 'roads' | 'nodes' | 'rivers'>,
  bridges: readonly Bridge[],
  kekeRadius: number,
): number[][] {
  const out: number[][] = [];
  // C2b: the road segments in a grid of cells, each in every cell within `reach` of it (the widest road's
  // and river's room), so a point on a river checks only the segments that could be near it.
  let reach = 0;
  for (const river of zone.rivers) reach = Math.max(reach, river.w / 2);
  reach += zone.roads.reduce((w, r) => Math.max(w, r.w / 2), 0);
  reach += kekeRadius + 2.5;
  const lines = zone.rivers.map((r) => densify(r.p, 4));
  // Only the cells the rivers' pieces are looked up in (C3b): most of the city's roads are nowhere near one.
  const cells = new Map<number, number[]>();
  for (const pts of lines)
    for (let k = 1; k < pts.length; k++) {
      const mx = (pts[k - 1]![0] + pts[k]![0]) / 2;
      const my = (pts[k - 1]![1] + pts[k]![1]) / 2;
      cells.set(cellKey(Math.floor(mx / CELL), Math.floor(my / CELL)), []);
    }
  const wet = new CellMask(cells.keys());
  const boxes = roadBoxes(zone);
  const segs: number[] = [];
  zone.roads.forEach((r, ri) => {
    if (!wet.touches(boxes, ri * 4, reach)) return;
    for (let k = 1; k < r.p.length; k++) {
      const [ax, ay] = zone.nodes[r.p[k - 1]!]!;
      const [bx, by] = zone.nodes[r.p[k]!]!;
      const s = segs.length / 5;
      segs.push(ax, ay, bx, by, ri);
      for (
        let cx = Math.floor((Math.min(ax, bx) - reach) / CELL);
        cx <= Math.floor((Math.max(ax, bx) + reach) / CELL);
        cx++
      )
        for (
          let cy = Math.floor((Math.min(ay, by) - reach) / CELL);
          cy <= Math.floor((Math.max(ay, by) + reach) / CELL);
          cy++
        )
          cells.get(cellKey(cx, cy))?.push(s);
    }
  });
  zone.rivers.forEach((river, i) => {
    const hw = river.w / 2;
    const pts = lines[i]!;
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1]!;
      const [bx, by] = pts[k]!;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      // Room for the keke on any road beside or over the water.
      const byRoad = cells
        .get(cellKey(Math.floor(mx / CELL), Math.floor(my / CELL)))!
        .some(
          (s) => segDist(mx, my, segs, s * 5) < zone.roads[segs[s * 5 + 4]!]!.w / 2 + hw + kekeRadius + 2.5,
        );
      if (byRoad) continue;
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const ox = (-(by - ay) / l) * hw;
      const oy = ((bx - ax) / l) * hw;
      out.push([ax + ox, ay + oy, ax - ox, ay - oy, bx - ox, by - oy, bx + ox, by + oy]);
    }
  });
  const t = PARAPET.thick / 2;
  for (const b of bridges)
    for (const run of b.parapets)
      for (let k = 1; k < run.length; k++) {
        const [ax, ay] = run[k - 1]!;
        const [bx, by] = run[k]!;
        const l = Math.hypot(bx - ax, by - ay) || 1;
        const ox = (-(by - ay) / l) * t;
        const oy = ((bx - ax) / l) * t;
        out.push([ax + ox, ay + oy, ax - ox, ay - oy, bx - ox, by - oy, bx + ox, by + oy]);
      }
  return out;
}
