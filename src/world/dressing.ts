/**
 * GERI-1: what stands round an underpass: solar street lights along the top of its walls and on the roundabout above
 * it, and the iron rails round the roundabout's lawn. The lights stand on the walls and inside the rails, so nothing
 * here needs to be solid itself: the walls and the island already are.
 */
import { offsetPolygon, type Island } from './props';
import { densify } from './rivers';
import { stretches, type Underpasses } from './underpass';

type Pt = [number, number];

/** Metres between the lights along a wall. */
const LAMP_EVERY = 25;
/** A wall shorter than this has no light of its own. */
const LAMP_RUN = 12;
/** The rails stand this far in from the lawn's edge, and stop this far from the cutting (its walls have their own). */
const RAIL_IN = 0.45;
const RAIL_CUT = 0.8;
/** The lawn's lights stand this far inside its rails. */
const LAMP_IN = 0.6;
/** The lawn's top above the ground: as buildIslands draws it. */
export const LAWN_TOP = 0.42;

export interface Lamp {
  x: number;
  y: number;
  /** The way its arm reaches: over the road it lights. */
  h: number;
  /** The island it stands on, or null for one on a wall. */
  island: Island | null;
}

/** The islands an underpass runs through: they have a lawn with rails. */
export const lawns = (islands: readonly Island[]): Island[] => islands.filter((i) => i.parts[0] !== i.poly);

/** The lines of the rails round an island's lawn. */
export function lawnRails(under: Underpasses, island: Island): Pt[][] {
  const inner = offsetPolygon(island.poly, -RAIL_IN);
  const ring = inner.flatMap((_, i): Pt[] => (i % 2 ? [] : [[inner[i]!, inner[i + 1]!]]));
  const line = densify([...ring, ring[0]!], 1);
  const open = (p: Pt) => !under.near(p[0], p[1], RAIL_CUT);
  // Start at the cutting, so no rail is split where the outline happens to start.
  const from = Math.max(
    0,
    line.findIndex((p) => !open(p)),
  );
  return stretches([...line.slice(from), ...line.slice(1, from + 1)], open);
}

export function underpassLamps(under: Underpasses, islands: readonly Island[]): Lamp[] {
  const out: Lamp[] = [];
  for (const run of under.rails) {
    const len = lengthOf(run);
    if (len < LAMP_RUN) continue;
    const n = Math.max(1, Math.round(len / LAMP_EVERY));
    for (let k = 0; k < n; k++) {
      const [x, y, h] = along(run, ((k + 0.5) * len) / n);
      // Over the road in the cutting, whichever side of the wall it is.
      const side = under.depthAt(x - Math.sin(h) * 1.5, y + Math.cos(h) * 1.5) >= 0 ? 1 : -1;
      out.push({ x, y, h: h + (side * Math.PI) / 2, island: null });
    }
  }
  for (const island of lawns(islands))
    for (const run of lawnRails(under, island)) {
      const len = lengthOf(run);
      if (len < LAMP_RUN) continue;
      for (const t of [0.2, 0.8]) {
        const [x, y] = along(run, t * len);
        const h = Math.atan2(y - island.y, x - island.x);
        out.push({ x: x - Math.cos(h) * LAMP_IN, y: y - Math.sin(h) * LAMP_IN, h, island });
      }
    }
  return out;
}

const lengthOf = (line: readonly Pt[]) =>
  line.slice(1).reduce((sum, b, k) => sum + Math.hypot(b[0] - line[k]![0], b[1] - line[k]![1]), 0);

/** The point `s` metres along a line, and the line's direction there. */
function along(line: readonly Pt[], s: number): [number, number, number] {
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1]!, line[k]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s <= l || k === line.length - 1) {
      const t = l ? Math.min(1, s / l) : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[1] - a[1], b[0] - a[0])];
    }
    s -= l;
  }
  return [line[0]![0], line[0]![1], 0];
}
