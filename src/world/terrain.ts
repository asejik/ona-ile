/**
 * The ground's height (M4c): a regular grid from the zone file, read the same way the ground mesh is built
 * (each cell split into two triangles along the same diagonal), so anything placed with `heightAt` sits
 * exactly on the drawn ground. Zones without terrain are flat.
 *
 * Map C2a: the grid's values come in the tiles' patches. A cell is read from the patch of the tile that
 * owns it (the tile its south-west corner lies in), so every lookup gives the same height whichever tiles
 * are loaded. Where no patch is loaded the ground is at 0: only far beyond the fog.
 *
 * R3a: with `channels`, the rivers are cut into the ground at the grid's corners (`groundAt`, and the ground
 * mesh through `carve`). `heightAt` is the surface things stand on: the ground, or a bridge's deck, which keeps
 * the height the ground had before the cut.
 */
import type { Flyovers } from './flyovers';
import { onDeck, type Bridge, type Channels } from './rivers';
import type { Underpasses } from './underpass';
import type { TerrainPatch, ZoneGrid, ZoneTerrain } from './zone';

/** Side of the cells the bridges' decks are looked up in. */
const DECK_CELL = 50;
const key = (c: number, r: number) => (c + 4096) * 8192 + (r + 4096);

export class Terrain {
  private readonly meta: ZoneGrid | null;
  private readonly whole: number[] | null;
  private readonly patches = new Map<number, TerrainPatch>();
  /** How far each grid corner is cut down for the rivers (NaN until first asked). */
  private readonly cuts: Float32Array | null;
  private decks: readonly Bridge[] = [];
  /** C3b: the decks whose box touches each cell, so a height looks at the ones nearby, not at every bridge. */
  private readonly deckCells = new Map<number, Bridge[]>();
  private fly: Flyovers | null = null;

  /** A whole grid (with `h`), or the grid's shape with tiles of `tileSize` metres adding their patches. */
  constructor(
    t: ZoneTerrain | ZoneGrid | null,
    private readonly tileSize = 250,
    private readonly channels: Channels | null = null,
  ) {
    this.meta = t;
    this.whole = t && 'h' in t ? t.h : null;
    this.cuts = t && channels && !channels.empty ? new Float32Array(t.cols * t.rows).fill(NaN) : null;
  }

  /** The bridges whose decks `heightAt` stands on. */
  setBridges(bridges: readonly Bridge[]): void {
    this.decks = bridges;
    this.deckCells.clear();
    for (const b of bridges)
      for (let c = Math.floor(b.box[0] / DECK_CELL); c <= Math.floor(b.box[2] / DECK_CELL); c++)
        for (let r = Math.floor(b.box[1] / DECK_CELL); r <= Math.floor(b.box[3] / DECK_CELL); r++) {
          const list = this.deckCells.get(key(c, r));
          if (list) list.push(b);
          else this.deckCells.set(key(c, r), [b]);
        }
  }

  get bridges(): readonly Bridge[] {
    return this.decks;
  }

  /** How far grid corner (i, j) is cut down for the rivers. */
  private cutCorner(i: number, j: number): number {
    if (!this.cuts) return 0;
    const t = this.meta!;
    const k = j * t.cols + i;
    let v = this.cuts[k]!;
    if (Number.isNaN(v)) {
      v = this.channels!.depth(t.x0 + i * t.step, t.y0 + j * t.step);
      this.cuts[k] = v;
    }
    return v;
  }

  /** A tile's patch with the rivers cut into it, for the ground mesh. */
  carve(patch: TerrainPatch): TerrainPatch {
    if (!this.cuts) return patch;
    const t = this.meta!;
    return {
      ...patch,
      h: patch.h.map((v, k) => {
        const i = Math.min(t.cols - 1, patch.i + (k % patch.w));
        const j = Math.min(t.rows - 1, patch.j + Math.floor(k / patch.w));
        return Math.round((v - this.cutCorner(i, j)) * 100) / 100;
      }),
    };
  }

  /** The grid's shape (null when the zone is flat). */
  get grid(): ZoneGrid | null {
    return this.meta;
  }

  addPatch(col: number, row: number, patch: TerrainPatch): void {
    this.patches.set(key(col, row), patch);
  }

  removePatch(col: number, row: number): void {
    this.patches.delete(key(col, row));
  }

  /** Height of grid corner (i, j) as stored in `patch` (or the whole grid). */
  private corner(patch: TerrainPatch | null, i: number, j: number): number {
    if (!patch) return this.whole![j * this.meta!.cols + i]!;
    const pi = Math.min(patch.w - 1, Math.max(0, i - patch.i));
    const pj = Math.min(patch.h.length / patch.w - 1, Math.max(0, j - patch.j));
    return patch.h[pj * patch.w + pi]!;
  }

  /**
   * Height of the surface at world (x, y), in game metres: a bridge's deck where there is one, else the
   * ground. Outside the grid, the nearest edge. R3b: on `level` 1, a flyover's deck where there is one (and
   * on both levels the shared foot of its ramps). GERI-1: in an underpass's cutting, the road down there.
   */
  heightAt(x: number, y: number, level = 0): number {
    return this.underFlyover(x, y) + (this.fly ? this.fly.lift(x, y, level) : 0);
  }

  /** Height of the ground, or of a bridge's deck, at (x, y), whatever flyover or ramp stands over it. */
  underFlyover(x: number, y: number): number {
    const near = this.deckCells.get(key(Math.floor(x / DECK_CELL), Math.floor(y / DECK_CELL)));
    if (near) for (const b of near) if (onDeck(b, x, y)) return this.sample(x, y, false);
    return this.sample(x, y, true);
  }

  /** R3b: the flyovers whose decks stand on ramps above the ground; `heightAt` on level 1 is their deck. */
  setFlyovers(fly: Flyovers): void {
    this.fly = fly;
  }

  /** GERI-1: the underpasses' cuttings, if there are any. */
  get underpasses(): Underpasses | null {
    return this.fly?.under ?? null;
  }

  /** Height of the ground at (x, y) before the rivers were cut: a bridge's deck, wherever the deck is. */
  deckAt(x: number, y: number): number {
    return this.sample(x, y, false);
  }

  /** Height of the ground at (x, y), rivers cut in, ignoring bridges. */
  groundAt(x: number, y: number): number {
    return this.sample(x, y, true);
  }

  /** How far the ground at (x, y) was cut down for the rivers, as the ground mesh draws it. */
  cutAt(x: number, y: number): number {
    const t = this.meta;
    if (!this.cuts || !t) return 0;
    const [i, j, tx, ty] = this.cell(t, x, y);
    return blend(
      tx,
      ty,
      this.cutCorner(i, j),
      this.cutCorner(i + 1, j),
      this.cutCorner(i, j + 1),
      this.cutCorner(i + 1, j + 1),
    );
  }

  private cell(t: ZoneGrid, x: number, y: number): [number, number, number, number] {
    const fx = Math.min(t.cols - 1.000001, Math.max(0, (x - t.x0) / t.step));
    const fy = Math.min(t.rows - 1.000001, Math.max(0, (y - t.y0) / t.step));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    return [i, j, fx - i, fy - j];
  }

  private sample(x: number, y: number, cut: boolean): number {
    const t = this.meta;
    if (!t) return 0;
    const [i, j, tx, ty] = this.cell(t, x, y);
    let patch: TerrainPatch | null = null;
    if (!this.whole) {
      const s = this.tileSize;
      patch =
        this.patches.get(key(Math.floor((t.x0 + i * t.step) / s), Math.floor((t.y0 + j * t.step) / s))) ??
        null;
      if (!patch) return 0;
    }
    const h = (a: number, b: number) => this.corner(patch, a, b) - (cut ? this.cutCorner(a, b) : 0);
    return blend(tx, ty, h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1));
  }

  /** Rise per metre along heading `h` at (x, y): positive uphill. */
  grade(x: number, y: number, h: number, level = 0): number {
    if (!this.meta) return 0;
    const dx = Math.cos(h);
    const dy = Math.sin(h);
    return (this.heightAt(x + dx, y + dy, level) - this.heightAt(x - dx, y - dy, level)) / 2;
  }

  /** The ground's unit normal at (x, y), in world axes (x east, y north, z up). */
  normal(x: number, y: number): [number, number, number] {
    if (!this.meta) return [0, 0, 1];
    const d = 1.5;
    const gx = (this.heightAt(x + d, y) - this.heightAt(x - d, y)) / (2 * d);
    const gy = (this.heightAt(x, y + d) - this.heightAt(x, y - d)) / (2 * d);
    const l = Math.hypot(gx, gy, 1);
    return [-gx / l, -gy / l, 1 / l];
  }
}

/** A value across a grid cell, split into two triangles from (i, j) to (i + 1, j + 1). */
function blend(tx: number, ty: number, h00: number, h10: number, h01: number, h11: number): number {
  return tx >= ty ? h00 + tx * (h10 - h00) + ty * (h11 - h10) : h00 + tx * (h11 - h01) + ty * (h01 - h00);
}
