/** What the people sculpted in 3D share (M5): colours, hands, and turning their parts into one .glb file. */
import { writeGlb, type Bone } from './glb';
import { facing, hide, skin, thin } from './mesh';
import { join, length, mix, rod, type Shape, type Vec } from './shapes';

export type Colour = [number, number, number];
/** #RRGGBB as linear light. */
export const linear = (hex: string): Colour =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Colour;
export const blend = (a: Colour, b: Colour, t: number): Colour => a.map((v, i) => mix(v, b[i]!, t)) as Colour;

/** The bones that hold a point, by number, and the share of each. */
export type Hold = [number, number][];
export const only =
  (b: number) =>
  (): Hold => [[b, 1]];

export interface Part {
  shape: Shape;
  /** The box it fits in. */
  box: [Vec, Vec];
  /** Size of the sculpting steps, and how far thinning out may move the surface, in metres. */
  step: number;
  slack: number;
  colour: Colour | ((x: number, y: number, z: number) => Colour);
  hold: (x: number, y: number, z: number) => Hold;
  /** What covers it: triangles wholly inside are left out. */
  under?: Shape;
  /** How the other faces move it, where that is not the same as the skin around it. */
  moves?: 'brows' | 'teeth';
}

/** The way from one point to another, one metre long. */
export const along = (from: Vec, to: Vec): Vec => {
  const l = length(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  return [0, 1, 2].map((i) => (to[i]! - from[i]!) / l) as unknown as Vec;
};

/**
 * A hand at the wrist `c`, pointing along `dir`; `thumb` is the side its thumb is on. `side` is the way across it,
 * level with the body unless given, and `size` how large it is beside Baba's.
 */
export function hand(c: Vec, dir: Vec, thumb: 1 | -1, size = 1, side?: Vec): Shape {
  const l = length(...dir);
  const d = dir.map((v) => v / l) as unknown as Vec;
  const flat = Math.sqrt(d[0] ** 2 + d[1] ** 2) || 1;
  const across: Vec = side ?? [d[1] / flat, -d[0] / flat, 0];
  const palm: Vec = [
    d[1] * across[2] - d[2] * across[1],
    d[2] * across[0] - d[0] * across[2],
    d[0] * across[1] - d[1] * across[0],
  ];
  const p = (u: number, v: number, w: number) =>
    [0, 1, 2].map(
      (i) => c[i]! + d[i]! * (u * size) + across[i]! * (v * size) + palm[i]! * (w * size),
    ) as unknown as Vec;
  const bone = (a: Vec, b: Vec, ra: number, rb: number) => rod(a, b, ra * size, rb * size);
  const reach = [0.108, 0.124, 0.12, 0.1];
  return join(
    0.01,
    bone(p(-0.07, 0, 0), p(0, 0, 0), 0.03, 0.033),
    join(
      0.02,
      bone(p(0.01, -0.02, 0), p(0.05, -0.022, 0), 0.026, 0.026),
      bone(p(0.01, 0.018, 0), p(0.05, 0.02, 0), 0.026, 0.026),
    ),
    ...[-0.038, -0.013, 0.012, 0.036].map((v, i) =>
      bone(p(0.05, v, 0), p(reach[i]!, v * 1.45, 0.006), 0.0145, 0.0118),
    ),
    bone(p(0.012, thumb * 0.03, 0), p(0.064, thumb * 0.08, 0.012), 0.0165, 0.013),
  );
}

/**
 * The .glb file of a person made of `parts`. `moods` are the faces they can make besides the one they are sculpted
 * with; `move` says how far a point of a part moves for one. `size` makes all of them larger or smaller.
 */
export function sculpt(
  name: string,
  bones: Bone[],
  parts: Part[],
  moods: string[],
  move: (mood: string, x: number, y: number, z: number, moves: Part['moves']) => Vec,
  size = 1,
): Uint8Array<ArrayBuffer> {
  const faces = moods.map((mood) => ({ name: mood, moves: [] as number[] }));
  const fig = { points: [] as number[], facings: [] as number[], colours: [] as number[], holds: [] as Hold[], faces: [] as number[] };
  for (const p of parts) {
    let mesh = skin(p.shape, ...p.box, p.step);
    if (p.under) mesh = hide(mesh, p.under);
    mesh = thin(mesh, p.slack);
    const first = fig.points.length / 3;
    for (let i = 0; i < mesh.points.length; i += 3) {
      const at = [mesh.points[i]!, mesh.points[i + 1]!, mesh.points[i + 2]!] as const;
      fig.points.push(...at.map((v) => v * size));
      fig.facings.push(...facing(p.shape, ...at, p.step * 0.35));
      fig.colours.push(...(typeof p.colour === 'function' ? p.colour(...at) : p.colour));
      fig.holds.push(p.hold(...at));
      for (const f of faces) f.moves.push(...move(f.name, ...at, p.moves).map((v) => v * size));
    }
    fig.faces.push(...mesh.faces.map((v) => v + first));
  }
  const sized = bones.map((b) => ({ ...b, at: b.at.map((v) => v * size) as unknown as Vec }));
  return writeGlb({ name, bones: sized, moods: faces, ...fig });
}
