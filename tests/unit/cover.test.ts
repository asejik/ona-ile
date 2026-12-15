import { describe, expect, it } from 'vitest';
import { COVER_RANGE, COVER_TINT, coverTintBytes } from '../../src/world/cover';
import type { ZoneCover } from '../../src/world/zone';
import { realZone } from './fixtures';

// Land cover is resampled from ESA WorldCover at build time (tools/build_zone.py).
const zone = realZone();
const cover = zone.cover!;

function classAt(x: number, y: number): string {
  const i = Math.floor((x - cover.x0) / cover.step);
  const j = Math.floor((y - cover.y0) / cover.step);
  return cover.c[j * cover.cols + i]!;
}

/** Share of the canopy trees that stand on vegetated ground, with the trees moved by (dx, dy). */
function treesOnGreen(dx: number, dy: number): number {
  const green = zone.trees.filter(([x, y]) => 'tsgcm'.includes(classAt(x + dx, y + dy))).length;
  return green / zone.trees.length;
}

describe('zone land cover', () => {
  it('covers the ground grid with known classes', () => {
    expect(cover).not.toBeNull();
    expect(cover.c.length).toBe(cover.cols * cover.rows);
    expect(cover.c).toMatch(/^[tsgcbewm]+$/);
    const [x0, y0, x1, y1] = zone.bounds;
    expect(cover.x0).toBeLessThanOrEqual(x0 - 250);
    expect(cover.y0).toBeLessThanOrEqual(y0 - 250);
    expect(cover.x0 + cover.cols * cover.step).toBeGreaterThanOrEqual(x1 + 250);
    expect(cover.y0 + cover.rows * cover.step).toBeGreaterThanOrEqual(y1 + 250);
  });

  it('is mostly built-up, with some trees and grass', () => {
    const share = (k: string) => cover.c.split(k).length / cover.c.length;
    expect(share('b')).toBeGreaterThan(0.6);
    expect(share('t')).toBeGreaterThan(0.03);
    expect(share('g')).toBeGreaterThan(0.005);
  });

  it('lines up with the canopy trees', () => {
    // Trees come from a different source (Meta canopy); if the two grids line up, far more of them fall
    // on vegetated cells than when the trees are moved a few hundred metres.
    const here = treesOnGreen(0, 0);
    expect(here).toBeGreaterThan(0.15);
    expect(here).toBeGreaterThan(2 * treesOnGreen(200, 150));
  });
});

describe('coverTintBytes', () => {
  const grid = (c: string, cols: number): ZoneCover => ({
    x0: 0,
    y0: 0,
    step: 10,
    cols,
    rows: c.length / cols,
    c,
    attribution: '',
  });
  const byte = (m: number) => Math.round((m * 255) / COVER_RANGE);

  it('leaves built-up ground as drawn', () => {
    const out = coverTintBytes(grid('bbbbbbbbb', 3));
    expect(out.length).toBe(9 * 4);
    for (let k = 0; k < 9; k++)
      expect([...out.slice(k * 4, k * 4 + 4)]).toEqual([byte(1), byte(1), byte(1), 255]);
  });

  it('greens a patch of trees and blends it into its neighbours', () => {
    const out = coverTintBytes(grid('bbbbtbbbb', 3));
    const t = COVER_TINT.t!;
    // The middle cell averages itself with eight built-up neighbours.
    expect(out[4 * 4]).toBe(byte((t[0] + 8) / 9));
    expect(out[4 * 4 + 1]).toBe(byte((t[1] + 8) / 9));
    expect(out[4 * 4 + 2]).toBe(byte((t[2] + 8) / 9));
    // Its green channel stays above red and blue: the patch reads greener, not just darker.
    expect(out[4 * 4 + 1]!).toBeGreaterThan(out[4 * 4]!);
    expect(out[4 * 4 + 1]!).toBeGreaterThan(out[4 * 4 + 2]!);
  });

  it('keeps every tint inside what the texture can carry', () => {
    for (const t of Object.values(COVER_TINT)) for (const m of t) expect(m).toBeLessThanOrEqual(COVER_RANGE);
  });
});
