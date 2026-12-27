/**
 * R3b: flyovers. A road on a bridge that passes over other roads (build_zone.py gives it `rise`: how high its
 * deck stands above the ground at each of its points) has a deck on ramps and pillars, and the world has two
 * levels there: the ground, and the deck. A keke goes up a level when it drives up a ramp past FLY_LOW and
 * down again at the ramp's foot. Below FLY_LOW the ramp's foot is shared: both levels stand on it, and the
 * ground roads that run alongside have moved out from under the ramp before it rises past FLY_LOW.
 * GERI-1: a road can leave the ground downwards too, into an underpass's cutting (underpass.ts); level 1 is the
 * road that has left the ground, whichever way.
 */
import { lineDist, offsetLine, PARAPET } from './rivers';
import { isSunk, underpassesOf, type Underpasses } from './underpass';
import type { Zone } from './zone';

type Pt = [number, number];

/** Metres of rise below which the ramp's foot is shared by both levels (keep in step with build_zone.py). */
export const FLY_LOW = 0.6;
/** The deck's width past the road's edge: shoulder, drains and the parapet (keep in step with build_zone.py). */
export const FLY_MARGIN = 1.6;
/** The deck's thickness under the road. */
export const FLY_DECK = 1.0;
/** Metres of rise from which a keke fits under the deck. */
export const FLY_CLEAR = 3.4;
/** Where the ramp is too low to drive under: solid from this rise (the side walls start at FLY_LOW). */
const BLOCK_FROM = 1.2;
/** Metres between pillars along the deck. */
const PILLAR_EVERY = 20;
/** Half a pillar's side. */
export const PILLAR_HALF = 0.7;
/** Room between a pillar's middle and the edge of a road below. */
const PILLAR_PAD = PILLAR_HALF * 1.5 + 1.2;

export interface Flyover {
  /** Index into Zone.roads. */
  road: number;
  /** The centre line, a point every 2 m, with its distance along and the deck's rise at each. */
  pts: Pt[];
  along: number[];
  rise: number[];
  /** Half the deck's width. */
  hw: number;
  /** Bounding box of the deck: [x0, y0, x1, y1]. */
  box: [number, number, number, number];
}

/** Small cells: a deck has a point every 2 m, and riseAt looks at every piece in its cell (C3b). */
const CELL = 10;
const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);

export class Flyovers {
  readonly list: Flyover[];
  /** GERI-1: the roads that go down instead. */
  readonly under: Underpasses;
  /** Parapets along the decks' outer edges, where the deck stands FLY_LOW or more above the ground. */
  readonly parapets: Pt[][] = [];
  /** Where pillars hold the deck up: the centre and the road's heading there. */
  readonly pillars: { p: Pt; h: number }[] = [];
  /** What the keke can't drive through on the ground: the ramps where they are too low to pass under, and the cuttings. */
  readonly ground: number[][] = [];
  /** What the keke can't drive through on level 1: the decks' parapets and the cuttings' walls. */
  readonly deck: number[][] = [];
  /** Map C2b: per grid cell, the deck segments that reach it, as flat [flyover, segment] pairs. */
  private readonly cells = new Map<number, number[]>();

  constructor(zone: Pick<Zone, 'roads' | 'nodes'>) {
    this.under = underpassesOf(zone);
    this.list = zone.roads.flatMap((r, road) => (r.rise && !isSunk(r) ? [flyover(zone, road)] : []));
    // Each deck segment goes in the cells its box, widened to the deck's edge, touches: flyover by flyover,
    // segment by segment, so riseAt meets them in the same order as walking every deck.
    for (const [i, f] of this.list.entries()) {
      const m = f.hw + 0.05;
      for (let k = 1; k < f.pts.length; k++) {
        const [ax, ay] = f.pts[k - 1]!;
        const [bx, by] = f.pts[k]!;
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
            const list = this.cells.get(cellKey(cx, cy));
            if (list) list.push(i, k);
            else this.cells.set(cellKey(cx, cy), [i, k]);
          }
      }
    }
    const ground = zone.roads.flatMap((r) => {
      if (r.rise) return [];
      const pts = r.p.map((k): Pt => [zone.nodes[k]![0], zone.nodes[k]![1]]);
      const box = boxOf(pts);
      // Only the roads that could be under a deck (C3b): its pillars stand inside its box.
      const pad = r.w / 2 + PILLAR_PAD;
      const under = this.list.some(
        ({ box: b }) =>
          box[0] - pad <= b[2] && b[0] <= box[2] + pad && box[1] - pad <= b[3] && b[1] <= box[3] + pad,
      );
      return under ? [{ w: r.w, pts, box }] : [];
    });
    const onGroundRoad = (p: Pt, pad: number) =>
      ground.some(
        (g) => near(g.box, p[0], p[1], g.w / 2 + pad) && lineDist(p[0], p[1], g.pts) < g.w / 2 + pad,
      );
    for (const f of this.list) {
      const others = this.list.filter((o) => o !== f);
      const inOther = (p: Pt, pad: number) =>
        others.some((o) => near(o.box, p[0], p[1], 0) && lineDist(p[0], p[1], o.pts) < o.hw - pad);
      const w = zone.roads[f.road]!.w;
      for (const side of [1, -1]) {
        // Parapets on the deck, on the outer edges (not inside the other half of a dual flyover).
        const rail = offsetLine(f.pts, side * (w / 2 + PARAPET.out));
        this.runs(rail, (k) => f.rise[k]! >= FLY_LOW && !inOther(rail[k]!, 0.3), this.parapets);
        // On the ground, a wall along each outer edge where the ramp is too low to pass under.
        const edge = offsetLine(f.pts, side * f.hw);
        const walls: Pt[][] = [];
        this.runs(
          edge,
          (k) => f.rise[k]! >= FLY_LOW && f.rise[k]! < FLY_CLEAR && !inOther(edge[k]!, 0.3),
          walls,
        );
        for (const run of walls)
          for (let k = 1; k < run.length; k++) this.ground.push(wall([...run[k - 1]!, ...run[k]!]));
      }
      // The ramp itself, solid where it is too low to drive under.
      const left = offsetLine(f.pts, f.hw);
      const right = offsetLine(f.pts, -f.hw);
      for (let k = 1; k < f.pts.length; k++) {
        const lo = Math.min(f.rise[k - 1]!, f.rise[k]!);
        const hi = Math.max(f.rise[k - 1]!, f.rise[k]!);
        if (lo >= BLOCK_FROM && hi < FLY_CLEAR)
          this.ground.push([...left[k - 1]!, ...right[k - 1]!, ...right[k]!, ...left[k]!]);
      }
      // Pillars where the deck is high enough to drive under, clear of the roads below.
      let last = -Infinity;
      for (let k = 0; k < f.pts.length; k++) {
        const p = f.pts[k]!;
        if (f.rise[k]! < FLY_CLEAR + 0.5 || f.along[k]! - last < PILLAR_EVERY) continue;
        if (onGroundRoad(p, PILLAR_PAD)) continue;
        if (this.pillars.some((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) < 6)) continue;
        const a = f.pts[Math.max(0, k - 1)]!;
        const b = f.pts[Math.min(f.pts.length - 1, k + 1)]!;
        const h = Math.atan2(b[1] - a[1], b[0] - a[0]);
        this.pillars.push({ p, h });
        this.ground.push(square(p, h, PILLAR_HALF));
        last = f.along[k]!;
      }
    }
    for (const run of this.parapets)
      for (let k = 1; k < run.length; k++) this.deck.push(wall([...run[k - 1]!, ...run[k]!]));
    this.ground.push(...this.under.ground);
    this.deck.push(...this.under.below);
  }

  /** The deck's rise at (x, y): the highest of the decks over it, or -1 where there is none. */
  riseAt(x: number, y: number): number {
    let best = -1;
    // Only segments within a deck's half-width of (x, y) can put it on that deck, and those are all in its
    // cell, in order; so the nearest segment of each deck nearby is the same one a full walk finds.
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!list) return best;
    for (let j = 0; j < list.length;) {
      const f = this.list[list[j]!]!;
      let d = Infinity;
      let r = 0;
      for (; j < list.length && this.list[list[j]!] === f; j += 2) {
        const k = list[j + 1]!;
        const [ax, ay] = f.pts[k - 1]!;
        const [bx, by] = f.pts[k]!;
        const ex = bx - ax;
        const ey = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
        const dk = Math.hypot(x - ax - t * ex, y - ay - t * ey);
        if (dk < d) {
          d = dk;
          r = f.rise[k - 1]! + (f.rise[k]! - f.rise[k - 1]!) * t;
        }
      }
      // A little past the edge, so the deck's own edge is always on it.
      if (d <= f.hw + 0.05) best = Math.max(best, r);
    }
    return best;
  }

  /** Is any deck or ramp overhead within `m` metres of (x, y)? For things too tall to stand under one. */
  over(x: number, y: number, m: number): boolean {
    if (this.riseAt(x, y) > 0) return true;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      if (this.riseAt(x + Math.cos(a) * m, y + Math.sin(a) * m) > 0) return true;
    }
    return false;
  }

  /**
   * How far above the ground something on `level` (0 the ground, 1 the deck) stands at (x, y): below 0 in an
   * underpass's cutting.
   */
  lift(x: number, y: number, level: number): number {
    const r = this.riseAt(x, y);
    if (r > 0) return level >= 1 || r < FLY_LOW ? r : 0;
    const d = this.under.depthAt(x, y);
    return d > 0 && (level >= 1 || d < FLY_LOW) ? -d : 0;
  }

  /** How far the road that has left the ground at (x, y) is from it, up or down, or -1 where there is none. */
  offGround(x: number, y: number): number {
    return Math.max(this.riseAt(x, y), this.under.depthAt(x, y));
  }

  /** Points where `keep` holds, in unbroken runs of two or more. */
  private runs(line: Pt[], keep: (k: number) => boolean, out: Pt[][]): void {
    let run: Pt[] = [];
    line.forEach((p, k) => {
      if (keep(k)) run.push(p);
      else {
        if (run.length > 1) out.push(run);
        run = [];
      }
    });
    if (run.length > 1) out.push(run);
  }
}

/**
 * Which level a vehicle is on, as it moves: it goes up when it drives up a ramp past FLY_LOW (from the ramp's
 * shared foot), and down when it is back below FLY_LOW. Coming under a deck from the side keeps it on the
 * ground. An underpass's ramp is the same, downwards; and in its cutting there is no ground but the bridges, so
 * anywhere else it is on the road below, however it got there.
 */
export class LevelTracker {
  level: 0 | 1 = 0;
  private low = false;

  constructor(private readonly fly: Flyovers) {}

  update(x: number, y: number): 0 | 1 {
    const r = this.fly.offGround(x, y);
    if (r < FLY_LOW) {
      this.level = 0;
      this.low = r >= 0;
    } else {
      if (this.low || (this.fly.under.depthAt(x, y) >= FLY_LOW && !this.fly.under.bridged(x, y)))
        this.level = 1;
      this.low = false;
    }
    return this.level;
  }
}

function flyover(zone: Pick<Zone, 'roads' | 'nodes'>, road: number): Flyover {
  const r = zone.roads[road]!;
  const src = r.p.map((k) => zone.nodes[k]!);
  const pts: Pt[] = [[src[0]![0], src[0]![1]]];
  const along = [0];
  const rise = [r.rise![0]!];
  for (let k = 1; k < src.length; k++) {
    const [ax, ay] = src[k - 1]!;
    const [bx, by] = src[k]!;
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(len / 2));
    for (let i = 1; i <= n; i++) {
      pts.push([ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n]);
      along.push(along[along.length - 1]! + len / n);
      rise.push(r.rise![k - 1]! + ((r.rise![k]! - r.rise![k - 1]!) * i) / n);
    }
  }
  const hw = r.w / 2 + FLY_MARGIN;
  const b = boxOf(pts);
  return { road, pts, along, rise, hw, box: [b[0] - hw, b[1] - hw, b[2] + hw, b[3] + hw] };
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

function near(box: readonly number[], x: number, y: number, m: number): boolean {
  return x > box[0]! - m && x < box[2]! + m && y > box[1]! - m && y < box[3]! + m;
}

/** A thin counter-clockwise rectangle along a-b, as thick as a parapet. */
function wall([x0, y0, x1, y1]: [number, number, number, number]): number[] {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = (-(y1 - y0) / len) * (PARAPET.thick / 2);
  const ny = ((x1 - x0) / len) * (PARAPET.thick / 2);
  return [x0 - nx, y0 - ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny, x0 + nx, y0 + ny];
}

/** A square of half-side `a` around p, turned to heading h, counter-clockwise. */
function square(p: Pt, h: number, a: number): number[] {
  const c = Math.cos(h) * a;
  const s = Math.sin(h) * a;
  return [
    p[0] - c + s,
    p[1] - s - c,
    p[0] + c + s,
    p[1] + s - c,
    p[0] + c - s,
    p[1] + s + c,
    p[0] - c - s,
    p[1] - s + c,
  ];
}
