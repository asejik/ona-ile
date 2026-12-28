/**
 * The General Post Office, Ilorin (REAL-1): the concrete frame of seven bays across its front, three rows of
 * windows, its name in big letters, the sloping roof, the flag and the mast. Modelled by hand after a photograph
 * (NOTICE.md); the photograph shows only the front, so the sides and back are plain. Pure geometry, as in
 * landmarks.ts: triangles are world [x, y, z] with z up from the building's floor, counter-clockwise from outside.
 */
import { boxCorners, prismParts } from './landmarks';
import type { Rect } from './roofs';

/** Bays across the front. */
export const PO_BAYS = 7;
/** The wall stands this far behind the front of the frame. */
export const PO_RECESS = 0.95;
/** Tops of the ground floor, the low row of windows above it, the upper floor, and the band with the name. */
const GROUND = 3.1;
const LOW_ROW = 4.6;
const UPPER = 7.9;
export const PO_FASCIA = 9.3;
/** The roof falls from front to back by this much. */
const ROOF_FALL = 1.1;
const ROOF_T = 0.18;
export const PO_NAME = ['GENERAL', 'POST', 'OFFICE', 'ILORIN'] as const;
/** Letters: height, width and stroke. */
const LETTER_H = 0.78;
const LETTER_W = 0.62;
const STROKE = 0.15;
const LETTER_GAP = 0.24;

export interface PostOfficeMesh {
  /** The concrete frame, the band above it and the wall behind. */
  frame: number[];
  /** The wall inside the frame, in its shade. */
  wall: number[];
  glass: number[];
  /** Window bars, frames and grilles. */
  bars: number[];
  dark: number[];
  letters: number[];
  roof: number[];
  /** The roof's edge and underside. */
  eaves: number[];
  aircon: number[];
  pole: number[];
  flagGreen: number[];
  flagWhite: number[];
  mast: number[];
  /** The side walls' tops, between the back wall's height and the sloping roof. */
  gables: number[];
  /** Height of the walls at the back, under the low side of the roof. */
  back: number;
}

/** Each letter as strokes on a grid one letter wide (0 to 1) and one high (0 to 1): [x0, y0, x1, y1]. */
const LETTERS: Record<string, [number, number, number, number][]> = {
  G: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [0, 0, 1, 0],
    [1, 0, 1, 0.5],
    [0.5, 0.5, 1, 0.5],
  ],
  E: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [0, 0.5, 0.85, 0.5],
    [0, 0, 1, 0],
  ],
  N: [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 1, 1, 0],
  ],
  R: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [1, 0.5, 1, 1],
    [0, 0.5, 1, 0.5],
    [0.45, 0.5, 1, 0],
  ],
  A: [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 1, 1, 1],
    [0, 0.45, 1, 0.45],
  ],
  L: [
    [0, 0, 0, 1],
    [0, 0, 1, 0],
  ],
  P: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [1, 0.45, 1, 1],
    [0, 0.45, 1, 0.45],
  ],
  O: [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 1, 1, 1],
    [0, 0, 1, 0],
  ],
  S: [
    [0, 0.5, 0, 1],
    [0, 1, 1, 1],
    [0, 0.5, 1, 0.5],
    [1, 0, 1, 0.5],
    [0, 0, 1, 0],
  ],
  T: [
    [0.5, 0, 0.5, 1],
    [0, 1, 1, 1],
  ],
  F: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [0, 0.5, 0.85, 0.5],
  ],
  I: [[0.5, 0, 0.5, 1]],
  C: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [0, 0, 1, 0],
  ],
  U: [
    [0, 0, 0, 1],
    [1, 0, 1, 1],
    [0, 0, 1, 0],
  ],
  Y: [
    [0, 1, 0.5, 0.5],
    [1, 1, 0.5, 0.5],
    [0.5, 0, 0.5, 0.5],
  ],
};

/** A word's width in metres, at `k` times the size of the Post Office's letters. */
export const wordWidth = (w: string, k = 1) => (w.length * LETTER_W + (w.length - 1) * LETTER_GAP) * k;

/** A word in strokes, its lower left corner at (s, z): each four corners, counter-clockwise from the front. */
export function lettering(word: string, s: number, z: number, k = 1): [number, number][][] {
  const out: [number, number][][] = [];
  const h = (STROKE / 2) * k;
  const [iw, ih] = [(LETTER_W - STROKE) * k, (LETTER_H - STROKE) * k];
  for (const letter of word) {
    for (const [x0, y0, x1, y1] of LETTERS[letter]!) {
      const p: [number, number] = [s + h + x0 * iw, z + h + y0 * ih];
      const q: [number, number] = [s + h + x1 * iw, z + h + y1 * ih];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const [dx, dz] = [((q[0] - p[0]) / l) * h, ((q[1] - p[1]) / l) * h];
      out.push([
        [p[0] - dx + dz, p[1] - dz - dx],
        [q[0] + dx + dz, q[1] + dz - dx],
        [q[0] + dx - dz, q[1] + dz + dx],
        [p[0] - dx - dz, p[1] - dz + dx],
      ]);
    }
    s += (LETTER_W + LETTER_GAP) * k;
  }
  return out;
}

/**
 * The model on a building's rectangle, its front the wall from (ax, ay) to (bx, by), left to right as seen from
 * the street. The rectangle is as deep as `depth` behind it.
 */
export function postOfficeParts(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  depth: number,
): PostOfficeMesh {
  const len = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  /** s metres along the front, t metres out of it towards the street (negative inside). */
  const at = (s: number, t: number): [number, number] => [ax + ux * s + uy * t, ay + uy * s - ux * t];
  const box = (s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, bottom = true) => {
    const [cx, cy] = at((s0 + s1) / 2, (t0 + t1) / 2);
    const p = prismParts(boxCorners([cx, cy, ux, uy, (s1 - s0) / 2, (t1 - t0) / 2]), z0, z1);
    return bottom ? [...p.sides, ...p.top, ...p.bottom] : [...p.sides, ...p.top];
  };
  /** A flat rectangle facing the street, or any four corners [s, z] counter-clockwise seen from there. */
  const face = (t: number, ...c: [number, number][]) => {
    const p = c.map(([s, z]) => [...at(s, t), z]);
    return [...p[0]!, ...p[1]!, ...p[2]!, ...p[0]!, ...p[2]!, ...p[3]!];
  };
  const plate = (s0: number, s1: number, z0: number, z1: number, t: number) =>
    face(t, [s0, z0], [s1, z0], [s1, z1], [s0, z1]);

  const m: PostOfficeMesh = {
    frame: [],
    wall: plate(0, len, -0.2, UPPER, -PO_RECESS + 0.05),
    glass: [],
    bars: [],
    dark: [],
    letters: [],
    roof: [],
    eaves: [],
    aircon: [],
    pole: [],
    flagGreen: [],
    flagWhite: [],
    mast: [],
    gables: [],
    back: PO_FASCIA - ROOF_FALL,
  };
  const bay = len / PO_BAYS;
  const FIN = 0.14;
  const PANE = -PO_RECESS + 0.09;
  const BAR = -PO_RECESS + 0.13;

  // The frame: upright fins between the bays, floors across them, and the band that carries the name.
  for (let i = 0; i <= PO_BAYS; i++) {
    const s = Math.min(len - FIN, Math.max(FIN, i * bay));
    m.frame.push(...box(s - FIN, s + FIN, -PO_RECESS, 0, -0.4, UPPER, false));
  }
  for (const z of [GROUND, LOW_ROW]) m.frame.push(...box(0, len, -PO_RECESS, -0.02, z - 0.1, z + 0.1));
  m.frame.push(...box(0, len, -PO_RECESS, 0.02, UPPER, PO_FASCIA));

  /** A window: dark glass, a frame round it and bars across it. */
  const window = (s0: number, s1: number, z0: number, z1: number, across: number, up: number) => {
    m.glass.push(...plate(s0, s1, z0, z1, PANE));
    const w = 0.045;
    for (let i = 0; i <= across; i++) {
      const s = s0 + ((s1 - s0) * i) / across;
      m.bars.push(...plate(s - w, s + w, z0, z1, BAR));
    }
    for (let i = 0; i <= up; i++) {
      const z = z0 + ((z1 - z0) * i) / up;
      m.bars.push(...plate(s0, s1, z - w, z + w, BAR));
    }
  };
  for (let i = 0; i < PO_BAYS; i++) {
    const s0 = i * bay + 0.4;
    const s1 = (i + 1) * bay - 0.4;
    const mid = (s0 + s1) / 2;
    window(s0, s1, LOW_ROW + 1.15, UPPER - 0.25, 3, 2);
    window(s0, s1, GROUND + 0.5, LOW_ROW - 0.35, 3, 1);
    if (i === 3 || i === 4) {
      // The two way in: a dark opening behind a grille, one with its door standing open.
      m.dark.push(...plate(mid - 1.1, mid + 1.1, 0, 2.6, PANE));
      if (i === 4)
        for (let k = 0; k <= 6; k++)
          m.bars.push(
            ...box(mid - 1.1 + k * 0.36, mid - 1.06 + k * 0.36, -PO_RECESS + 0.1, -PO_RECESS + 0.14, 0, 2.6),
          );
      m.bars.push(...plate(mid - 1.15, mid + 1.15, 2.0, 2.1, BAR));
    } else window(s0, s1, 0.9, 2.6, 6, 1);
    // Air conditioners under some upper windows, and the holes left where others were.
    const z = LOW_ROW + 0.45;
    if (i === 0 || i === 1 || i === 5) {
      m.aircon.push(...box(mid - 0.42, mid + 0.42, -PO_RECESS, -PO_RECESS + 0.45, z, z + 0.55));
      m.dark.push(...plate(mid - 0.34, mid + 0.34, z + 0.08, z + 0.47, -PO_RECESS + 0.47));
    } else if (i === 2 || i === 3) m.dark.push(...plate(mid - 0.38, mid + 0.38, z, z + 0.5, PANE));
  }

  // The name: four words spread along the band, each letter flat strokes just off the concrete.
  const total = PO_NAME.reduce((sum, w) => sum + wordWidth(w), 0);
  const margin = len * 0.055;
  const space = (len - 2 * margin - total) / (PO_NAME.length - 1);
  const z0 = (UPPER + PO_FASCIA) / 2 - LETTER_H / 2;
  let s = margin;
  for (const word of PO_NAME) {
    for (const stroke of lettering(word, s, z0)) m.letters.push(...face(0.1, ...stroke));
    s += wordWidth(word) + space;
  }

  // The roof: one sheet falling to the back, reaching out over the front, with a pale edge.
  const over = 0.8;
  const slope = ROOF_FALL / depth;
  const zAt = (t: number) => PO_FASCIA + t * slope;
  const c = [
    [-0.5, over],
    [len + 0.5, over],
    [len + 0.5, -depth - 0.5],
    [-0.5, -depth - 0.5],
  ].map(([a, t]) => [...at(a!, t!), zAt(t!)] as [number, number, number]);
  const up = c.map(([x, y, z]) => [x, y, z + ROOF_T] as const);
  m.roof.push(...up[0]!, ...up[1]!, ...up[2]!, ...up[0]!, ...up[2]!, ...up[3]!);
  m.eaves.push(...c[0]!, ...c[2]!, ...c[1]!, ...c[0]!, ...c[3]!, ...c[2]!);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    m.eaves.push(...c[i]!, ...c[j]!, ...up[j]!, ...c[i]!, ...up[j]!, ...up[i]!);
  }

  for (const [a, out] of [
    [0, -1],
    [len, 1],
  ] as const) {
    const lo = [...at(a, -depth), m.back];
    const f0 = [...at(a, 0), m.back];
    const f1 = [...at(a, 0), PO_FASCIA];
    m.gables.push(...(out < 0 ? [...lo, ...f0, ...f1] : [...f0, ...lo, ...f1]));
  }

  // The flag of Nigeria on a pole by the way in: green, white, green, seen from both sides.
  const ps = 3 * bay;
  m.pole.push(...box(ps - 0.04, ps + 0.04, -0.3, -0.22, -0.4, 6.6));
  const fw = 0.5;
  for (let k = 0; k < 3; k++) {
    const a0 = ps + 0.04 + k * fw;
    const f = plate(a0, a0 + fw, 5.5, 6.5, 0.06);
    const back: number[] = [];
    for (let i = 0; i < f.length; i += 9)
      back.push(...f.slice(i, i + 3), ...f.slice(i + 6, i + 9), ...f.slice(i + 3, i + 6));
    (k === 1 ? m.flagWhite : m.flagGreen).push(...f, ...back);
  }

  // The lattice mast, on the roof at the back.
  const foot = at(bay * 0.8, -depth + 1.6);
  const roofZ = zAt(-depth + 1.6);
  const MAST_H = 15;
  const STEPS = 7;
  const corner = (k: number, z: number): [number, number, number] => {
    const r = 0.95 - 0.7 * (z / MAST_H);
    const g = (k * 2 * Math.PI) / 3;
    return [foot[0] + Math.cos(g) * r, foot[1] + Math.sin(g) * r, roofZ + z];
  };
  for (let k = 0; k < 3; k++) {
    m.mast.push(...stick(corner(k, 0), corner(k, MAST_H), 0.06));
    for (let i = 0; i < STEPS; i++) {
      const [lo, hi] = [(i * MAST_H) / STEPS, ((i + 1) * MAST_H) / STEPS];
      m.mast.push(...stick(corner(k, lo), corner((k + 1) % 3, hi), 0.035));
      m.mast.push(...stick(corner(k, hi), corner((k + 1) % 3, hi), 0.035));
    }
  }
  return m;
}

/** Metres from the front to the traders in the yard before it. */
const YARD = 5.5;
/** The bays with an umbrella before them: the middle stays open, for the way in. */
const YARD_BAYS = [0, 1, 2, 5, 6];

/** Where the umbrella traders stand in the yard before the front, looking away from it: [x, y, heading]. */
export function yardTraders(ax: number, ay: number, bx: number, by: number): [number, number, number][] {
  const len = Math.hypot(bx - ax, by - ay);
  const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
  return YARD_BAYS.map((i) => {
    const s = ((i + 0.5) * len) / PO_BAYS;
    // Not in a dead straight row.
    const t = YARD + ((i * 7) % 3) * 0.5;
    return [ax + ux * s + uy * t, ay + uy * s - ux * t, Math.atan2(-ux, uy)];
  });
}

/** The building's rectangle seen from its front wall: how deep it goes behind it. */
export function depthBehind(rect: Rect, ax: number, ay: number, bx: number, by: number): number {
  const along = Math.abs((bx - ax) * rect.ux + (by - ay) * rect.uy) / Math.hypot(bx - ax, by - ay);
  return 2 * (along > 0.7 ? rect.b : rect.a);
}

/** A thin three-sided rod from p to q. */
function stick(p: [number, number, number], q: [number, number, number], r: number): number[] {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const;
  const l = Math.hypot(...d);
  const w = [d[0] / l, d[1] / l, d[2] / l] as const;
  // Two directions square to the rod.
  const flat = Math.abs(w[2]) < 0.9 ? ([0, 0, 1] as const) : ([1, 0, 0] as const);
  const cross = (a: readonly [number, number, number], b: readonly [number, number, number]) =>
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] as [
      number,
      number,
      number,
    ];
  const e = cross(w, flat);
  const el = Math.hypot(...e);
  const e1: [number, number, number] = [e[0] / el, e[1] / el, e[2] / el];
  const e2 = cross(w, e1);
  const ringAt = (o: readonly [number, number, number]) =>
    [0, 1, 2].map((k) => {
      const [c, s] = [Math.cos((k * 2 * Math.PI) / 3) * r, Math.sin((k * 2 * Math.PI) / 3) * r];
      return [0, 1, 2].map((i) => o[i]! + e1[i]! * c + e2[i]! * s);
    });
  const [a, b] = [ringAt(p), ringAt(q)];
  const out: number[] = [];
  for (let k = 0; k < 3; k++) {
    const j = (k + 1) % 3;
    out.push(...a[k]!, ...a[j]!, ...b[j]!, ...a[k]!, ...b[j]!, ...b[k]!);
  }
  return out;
}
