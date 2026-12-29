/**
 * The security post on the Geri-Alimi roundabout (GERI-1): one storey under a flat concrete roof, a board that says
 * SECURITY, a camera mast, and the transformer and generator that news reports say serve the underpass. No picture of
 * the real one was found, so its look is ours, with no crest or badge. Pure geometry, as in postoffice.ts.
 */
import { boxCorners, prism, prismParts } from './landmarks';
import { lettering, wordWidth } from './postoffice';
import { offsetPolygon } from './props';

/** The floor, a step up from the lawn, and the top of the walls. */
const FLOOR = 0.55;
const TOP = 3.55;
/** Everything on the lawn reaches this far down, so nothing floats on a slope. */
const FOOT = -0.8;
/** The transformer and the generator stand this far from the wall, middle to wall. */
const YARD = 1.5;
/** The footprint's back wall is on the edge of the cutting, so the back comes in by this much. */
const BACK_IN = 1.4;
const SIGN = 'SECURITY';
const SIGN_SIZE = 0.6;

export interface SecurityPostMesh {
  wall: number[];
  /** The painted band round the foot of the walls. */
  band: number[];
  roof: number[];
  glass: number[];
  frame: number[];
  door: number[];
  board: number[];
  letters: number[];
  metal: number[];
  transformer: number[];
  generator: number[];
  dark: number[];
}

/** On the outline (counter-clockwise), its front the wall from corner `front` to the next one. */
export function securityPostParts(outline: number[], front: number): SecurityPostMesh {
  const n = outline.length / 2;
  const next = (front + 1) % n;
  const [fx, fy] = [
    outline[2 * next]! - outline[2 * front]!,
    outline[2 * next + 1]! - outline[2 * front + 1]!,
  ];
  const f0 = Math.hypot(fx, fy);
  const p = outline.map((v, i) => {
    if (i >> 1 === front || i >> 1 === next) return v;
    return v + ((i % 2 ? -fx : fy) / f0) * BACK_IN;
  });
  const slab = prismParts(offsetPolygon(p, 0.45), TOP, TOP + 0.28);
  const m: SecurityPostMesh = {
    wall: prismParts(p, FOOT, TOP).sides,
    band: prismParts(offsetPolygon(p, 0.03), FOOT, FLOOR + 0.85).sides,
    roof: [...slab.sides, ...slab.top, ...slab.bottom],
    glass: [],
    frame: [],
    door: [],
    board: [],
    letters: [],
    metal: [],
    transformer: [],
    generator: [],
    dark: [],
  };
  /** Wall i as a frame of its own: s metres along it, t metres out of it. */
  const wallAt = (i: number) => {
    const j = (i + 1) % n;
    const [ax, ay] = [p[2 * i]!, p[2 * i + 1]!];
    const [dx, dy] = [p[2 * j]! - ax, p[2 * j + 1]! - ay];
    const len = Math.hypot(dx, dy);
    const [ux, uy] = [dx / len, dy / len];
    const at = (s: number, t: number): [number, number] => [ax + ux * s + uy * t, ay + uy * s - ux * t];
    const face = (t: number, ...c: [number, number][]) => {
      const q = c.map(([s, z]) => [...at(s, t), z]);
      return [...q[0]!, ...q[1]!, ...q[2]!, ...q[0]!, ...q[2]!, ...q[3]!];
    };
    const plate = (s0: number, s1: number, z0: number, z1: number, t: number) =>
      face(t, [s0, z0], [s1, z0], [s1, z1], [s0, z1]);
    const box = (s: number, t: number, a: number, b: number, z0: number, z1: number) =>
      prism(boxCorners([...at(s, t), ux, uy, a, b]), z0, z1, true);
    return { len, face, plate, box };
  };
  type Wall = ReturnType<typeof wallAt>;
  /** A window with a frame and a bar down its middle. */
  const window = (w: Wall, s: number, half: number) => {
    const [z0, z1] = [FLOOR + 1, FLOOR + 2.15];
    m.frame.push(...w.plate(s - half - 0.08, s + half + 0.08, z0 - 0.08, z1 + 0.08, 0.05));
    m.glass.push(...w.plate(s - half, s + half, z0, z1, 0.07));
    m.frame.push(...w.plate(s - 0.04, s + 0.04, z0, z1, 0.09));
  };

  const f = wallAt(front);
  const mid = f.len / 2;
  m.door.push(...f.plate(mid - 0.55, mid + 0.55, FLOOR, FLOOR + 2.1, 0.08));
  m.frame.push(...f.plate(mid - 0.65, mid + 0.65, FLOOR, FLOOR + 2.2, 0.06));
  m.roof.push(...f.box(mid, 0.5, 0.9, 0.5, FOOT, FLOOR));
  for (const s of [f.len * 0.2, f.len * 0.8]) window(f, s, 0.75);
  for (let k = 1; k < n; k++) {
    const w = wallAt((front + k) % n);
    if (w.len > 4) window(w, w.len / 2, 0.6);
  }
  // The board stands on the roof's edge, over the door.
  const wide = wordWidth(SIGN, SIGN_SIZE);
  const [z0, z1] = [TOP + 0.2, TOP + 0.95];
  m.board.push(...f.box(mid, 0.4, wide / 2 + 0.25, 0.05, z0, z1));
  for (const stroke of lettering(SIGN, mid - wide / 2, (z0 + z1) / 2 - 0.39 * SIGN_SIZE, SIGN_SIZE))
    m.letters.push(...f.face(0.47, ...stroke));

  // The camera mast, at the front corner away from the yard.
  m.metal.push(...f.box(0.5, 0.9, 0.06, 0.06, FOOT, 6.4), ...f.box(0.5, 0.9, 0.7, 0.04, 6.1, 6.18));
  for (const s of [-0.15, 1.15]) m.dark.push(...f.box(s, 0.98, 0.09, 0.2, 5.88, 6.08));

  // Along the next wall round: the transformer, with its cooling fins, and the generator in its housing.
  const side = wallAt((front + 1) % n);
  const [ts, gs] = [side.len * 0.2, side.len * 0.72];
  m.roof.push(...side.box(ts, YARD, 0.75, 0.65, FOOT, FLOOR), ...side.box(gs, YARD, 1.25, 0.65, FOOT, FLOOR));
  m.transformer.push(...side.box(ts, YARD, 0.5, 0.35, FLOOR, FLOOR + 1.2));
  for (const s of [-0.36, -0.12, 0.12, 0.36])
    m.transformer.push(...side.box(ts + s, YARD, 0.03, 0.55, FLOOR + 0.2, FLOOR + 1.05));
  for (const s of [-0.3, 0, 0.3])
    m.metal.push(...side.box(ts + s, YARD, 0.05, 0.05, FLOOR + 1.2, FLOOR + 1.5));
  m.generator.push(...side.box(gs, YARD, 1.1, 0.5, FLOOR, FLOOR + 1.25));
  m.dark.push(...side.plate(gs - 0.8, gs + 0.1, FLOOR + 0.3, FLOOR + 1, YARD + 0.52));
  m.metal.push(...side.box(gs + 0.8, YARD, 0.06, 0.06, FLOOR + 1.25, FLOOR + 1.75));
  return m;
}
