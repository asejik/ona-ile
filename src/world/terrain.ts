/**
 * The ground's height (M4c): a regular grid from the zone file, read the same way the ground mesh is built
 * (each cell split into two triangles along the same diagonal), so anything placed with `heightAt` sits
 * exactly on the drawn ground. Zones without terrain are flat.
 *
 * Map C2a: the grid's values come in the tiles' patches. A cell is read from the patch of the tile that
 * owns it (the tile its south-west corner lies in), so every lookup gives the same height whichever tiles
 * are loaded. Where no patch is loaded the ground is at 0: only far beyond the fog.
 */
import type { TerrainPatch, ZoneGrid, ZoneTerrain } from './zone';

const key = (c: number, r: number) => (c + 4096) * 8192 + (r + 4096);

export class Terrain {
  private readonly meta: ZoneGrid | null;
  private readonly whole: number[] | null;
  private readonly patches = new Map<number, TerrainPatch>();

  /** A whole grid (with `h`), or the grid's shape with tiles of `tileSize` metres adding their patches. */
  constructor(
    t: ZoneTerrain | ZoneGrid | null,
    private readonly tileSize = 250,
  ) {
    this.meta = t;
    this.whole = t && 'h' in t ? t.h : null;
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

  /** Ground height at world (x, y), in game metres. Outside the grid, the nearest edge. */
  heightAt(x: number, y: number): number {
    const t = this.meta;
    if (!t) return 0;
    const fx = Math.min(t.cols - 1.000001, Math.max(0, (x - t.x0) / t.step));
    const fy = Math.min(t.rows - 1.000001, Math.max(0, (y - t.y0) / t.step));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    let patch: TerrainPatch | null = null;
    if (!this.whole) {
      const s = this.tileSize;
      patch =
        this.patches.get(key(Math.floor((t.x0 + i * t.step) / s), Math.floor((t.y0 + j * t.step) / s))) ??
        null;
      if (!patch) return 0;
    }
    const tx = fx - i;
    const ty = fy - j;
    const h00 = this.corner(patch, i, j);
    const h10 = this.corner(patch, i + 1, j);
    const h01 = this.corner(patch, i, j + 1);
    const h11 = this.corner(patch, i + 1, j + 1);
    // Two triangles per cell, split from (i, j) to (i + 1, j + 1).
    return tx >= ty ? h00 + tx * (h10 - h00) + ty * (h11 - h10) : h00 + tx * (h11 - h01) + ty * (h01 - h00);
  }

  /** Rise per metre along heading `h` at (x, y): positive uphill. */
  grade(x: number, y: number, h: number): number {
    if (!this.meta) return 0;
    const dx = Math.cos(h);
    const dy = Math.sin(h);
    return (this.heightAt(x + dx, y + dy) - this.heightAt(x - dx, y - dy)) / 2;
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
