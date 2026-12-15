/**
 * Ground tint from land cover (B2c): how much each class darkens, greens or lightens the laterite ground
 * texture. Pure data, so it is unit-tested; src/render turns it into a texture.
 */
import type { ZoneCover } from './zone';

/** Colour multipliers (r, g, b) per ESA WorldCover letter. Built-up ground is the texture as drawn. */
export const COVER_TINT: Record<string, readonly [number, number, number]> = {
  b: [1, 1, 1],
  t: [0.62, 0.86, 0.52],
  s: [0.78, 0.92, 0.6],
  g: [0.8, 1.0, 0.58],
  c: [0.88, 0.98, 0.64],
  e: [1.12, 1.04, 0.94],
  w: [0.55, 0.62, 0.6],
  m: [0.66, 0.84, 0.6],
};

/** Largest multiplier the texture can carry: bytes store tint / COVER_RANGE. */
export const COVER_RANGE = 2;

/**
 * RGBA bytes, one pixel per cover cell in the grid's own order (first row south), each the average tint of
 * the cell and its eight neighbours so class edges blend over about 20 m.
 */
export function coverTintBytes(cover: ZoneCover): Uint8Array {
  const { cols, rows, c } = cover;
  const out = new Uint8Array(cols * rows * 4);
  const tint = (i: number, j: number) => {
    const ci = Math.min(cols - 1, Math.max(0, i));
    const cj = Math.min(rows - 1, Math.max(0, j));
    return COVER_TINT[c[cj * cols + ci]!] ?? COVER_TINT.b!;
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const t = tint(i + di, j + dj);
          r += t[0];
          g += t[1];
          b += t[2];
        }
      }
      const k = (j * cols + i) * 4;
      out[k] = Math.round(((r / 9) * 255) / COVER_RANGE);
      out[k + 1] = Math.round(((g / 9) * 255) / COVER_RANGE);
      out[k + 2] = Math.round(((b / 9) * 255) / COVER_RANGE);
      out[k + 3] = 255;
    }
  }
  return out;
}
