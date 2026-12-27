import { FLY_LOW, type Flyovers } from './flyovers';
import type { ZoneArea } from './zone';

/**
 * R4: kerbs on the main roads, from the zone build (tools/build_zone.py): a low kerb along the outer edge of
 * each trunk and primary road, open wherever another road, a service road or a filling station meets it, and a
 * median between the two halves of a dual carriageway, open where a road crosses between them. Keep the
 * widths in step with the build.
 */
export const KERB_W = 0.3;
export const KERB_H = 0.15;
/** 1.25 times the keke's width (owner: about the keke's width, at most 1.5 times). */
export const MEDIAN_W = 1.75;
export const MEDIAN_H = 0.22;
/** Edge to edge: where the two halves are further apart than this, each has a kerb along its inner edge. */
export const MEDIAN_MAX = 2.1;

export type KerbPiece = readonly [number, number, number, number];

/** A piece as a counter-clockwise rectangle `half` either side of its middle line. */
export function stripPolygon([x0, y0, x1, y1]: KerbPiece, half: number): number[] {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = (-(y1 - y0) / len) * half;
  const ny = ((x1 - x0) / len) * half;
  return [x0 - nx, y0 - ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny, x0 + nx, y0 + ny];
}

/** True when a piece is up on a flyover's deck, or down in an underpass, rather than on the ground. */
export function onDeck([x0, y0, x1, y1]: KerbPiece, fly?: Flyovers): boolean {
  return !!fly && fly.offGround((x0 + x1) / 2, (y0 + y1) / 2) >= FLY_LOW;
}

/** An area's kerbs and medians as solid strips, on the ground and up on a flyover's deck. */
export function kerbPolygons(
  area: Pick<ZoneArea, 'kerbs' | 'medians'>,
  fly?: Flyovers,
): { ground: number[][]; deck: number[][] } {
  const ground: number[][] = [];
  const deck: number[][] = [];
  for (const [list, half] of [
    [area.kerbs, KERB_W / 2],
    [area.medians, MEDIAN_W / 2],
  ] as const) {
    for (const k of list) (onDeck(k, fly) ? deck : ground).push(stripPolygon(k, half));
  }
  return { ground, deck };
}
