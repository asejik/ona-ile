/**
 * Baba in 3D (M5): sculpted here from soft shapes, after his portrait (src/story/looks.ts). `npm run baba` writes
 * him to src/render/baba.bin; tests/unit/baba.test.ts checks that the file still matches this code. All our own work.
 */
import { writeGlb, type Bone } from './glb';
import { facing, hide, skin, thin } from './mesh';
import { both, clamp01, cut, ellipsoid, join, length, mix, ramp, rod, type Shape, type Vec } from './shapes';

type Colour = [number, number, number];
/** #RRGGBB as linear light. */
const linear = (hex: string): Colour =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Colour;
const blend = (a: Colour, b: Colour, t: number): Colour => a.map((v, i) => mix(v, b[i]!, t)) as Colour;

const SKIN = linear('#8E5A38');
const SKIN_DARK = linear('#6B4026');
const BLUSH = linear('#A2482F');
const HAIR = linear('#EFEAE0');
const CLOTH = linear('#7D5730');
const TROUSERS = linear('#5F3F20');
const FILA = linear('#73502B');
const FILA_LINING = linear('#4A3018');
const GOLD = linear('#E0B63A');
const EYE = linear('#FBF7EE');
const IRIS = linear('#4A2612');
const PUPIL = linear('#120805');
const GLINT = linear('#FFFFFF');
const MOUTH = linear('#5B1712');
const TEETH = linear('#FFFDF6');
const SANDALS = linear('#3B2415');

/** The middle of his head. */
const H = 1.4;
/** The middle of each eye, on his left; the right one mirrors it. */
const EYES: Vec = [0.06, H + 0.043, 0.122];
/**
 * His arms as sculpted. The left one hangs at rest. The right one, which he waves with (a greeting with the left
 * hand can be taken as rude), is held out to the side, half way between hanging and waving, so that the sleeve
 * bends about as much either way.
 */
const RIGHT: [Vec, Vec, Vec] = [
  [-0.17, 1.06, 0],
  [-0.32, 0.93, 0.01],
  [-0.5, 0.9, 0.03],
];
const LEFT: [Vec, Vec, Vec] = [
  [0.17, 1.06, 0],
  [0.3, 0.87, 0],
  [0.27, 0.75, 0.1],
];

export const BONES: Bone[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'chest', parent: 'root', at: [0, 0.72, 0] },
  { name: 'head', parent: 'chest', at: [0, 1.2, -0.01] },
  { name: 'lids', parent: 'head', at: [0, EYES[1], EYES[2]] },
  { name: 'arm', parent: 'chest', at: RIGHT[0] },
  { name: 'forearm', parent: 'arm', at: RIGHT[1] },
];
const bone = (name: string) => BONES.findIndex((b) => b.name === name);
type Hold = [number, number][];
const [ROOT, CHEST, HEAD, LIDS, ARM, FOREARM] = ['root', 'chest', 'head', 'lids', 'arm', 'forearm'].map(bone) as [
  number, number, number, number, number, number,
];
const only =
  (b: number) =>
  (): Hold => [[b, 1]];
/** The top turns with his chest, and its hem stays over his legs. */
const upper = (y: number): Hold => {
  const t = ramp(0.55, 0.85, y);
  return [
    [ROOT, 1 - t],
    [CHEST, t],
  ];
};

interface Part {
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
  /** How his faces move it, where that is not the same as the skin around it. */
  moves?: 'brows' | 'teeth';
}

/** The top edge of his open mouth: it curves up at the corners. */
const bow = (x: number) => 5.2 * x * x;
const LIP = H - 0.082;

/**
 * He is sculpted smiling. For the calm and sad faces his mouth closes to a line, and the beard below comes up with
 * it; when he is sad its corners sink and his brows rise in the middle. How far a point moves for that, up and out.
 */
function faceMove(sad: boolean, x: number, y: number, z: number, part: Part['moves']): Vec {
  if (part === 'brows') return sad ? [0, mix(0.013, -0.009, ramp(0.02, 0.11, Math.abs(x))), 0] : [0, 0, 0];
  const front = ramp(0.04, 0.12, z);
  const top = LIP + bow(x);
  const bottom = H - 0.094 + bow(x) * 0.55 - 0.04 * Math.sqrt(Math.max(0, 1 - (x / 0.068) ** 2));
  const open = Math.max(0, top - bottom) * 0.86;
  const shut = y >= top ? 0 : y > bottom ? ((top - y) / (top - bottom)) * open : open * ramp(H - 0.27, bottom, y);
  const nearMouth = Math.exp(-(((y - H + 0.075) / 0.05) ** 2));
  const sink = sad ? -0.024 * ramp(0.012, 0.07, Math.abs(x)) * nearMouth : 0;
  // Behind closed lips.
  return [0, front * (shut + sink), part === 'teeth' ? -0.03 : 0];
}

function headParts(): Part[] {
  const ex = EYES[0];
  const skull = join(
    0.05,
    ellipsoid([0, H + 0.03, 0], [0.158, 0.175, 0.16]),
    ellipsoid([0, H - 0.09, 0.025], [0.128, 0.1, 0.125]),
    both(ellipsoid([0.082, H - 0.03, 0.09], [0.062, 0.05, 0.055])),
    rod([0, 1.12, -0.02], [0, 1.28, -0.01], 0.075),
  );
  const nose = join(
    0.03,
    ellipsoid([0, H - 0.012, 0.178], [0.034, 0.032, 0.036]),
    both(ellipsoid([0.03, H - 0.022, 0.158], [0.024, 0.02, 0.026])),
    rod([0, H + 0.05, 0.145], [0, H, 0.17], 0.017, 0.022),
  );
  const ears = both(
    cut(
      ellipsoid([0.165, H + 0.005, -0.01], [0.026, 0.05, 0.036], -0.15),
      ellipsoid([0.187, H + 0.008, 0.008], [0.014, 0.03, 0.02]),
      0.012,
    ),
  );
  const sockets = both(ellipsoid([ex, H + 0.045, 0.15], [0.04, 0.036, 0.034]));
  const bags = both(ellipsoid([0.062, H + 0.008, 0.142], [0.034, 0.014, 0.012]));
  const face = join(0.03, join(0.022, cut(skull, sockets, 0.03), nose, ears), bags);
  const lids = both((x, y, z) =>
    Math.max(ellipsoid(EYES, [0.0425, 0.0405, 0.0405])(x, y, z), H + 0.06 - y - 0.18 * (x - ex)),
  );
  const balls = both(ellipsoid(EYES, [0.038, 0.037, 0.037]));

  const lips = ellipsoid([0, H - 0.094, 0.146], [0.066, 0.04, 0.054]);
  const mouth: Shape = (x, y, z) => lips(x, y - bow(x) * 0.55, z);
  const smile: Shape = (x, y, z) => Math.max(mouth(x, y, z), y - LIP - bow(x));
  // One row of teeth, just proud of the dark of his mouth, with rounded ends.
  const teeth: Shape = (x, y, z) => {
    const up = y - (H - 0.09) - bow(x) * 0.9;
    const side = length(Math.max(Math.abs(x) - 0.036, 0), Math.max(Math.abs(up) - 0.001, 0), 0) - 0.0105;
    return Math.max(mouth(x, y, z) - 0.0025, side, 0.15 - z);
  };
  const brows = both(
    join(
      0.03,
      rod([0.03, H + 0.107, 0.157], [0.064, H + 0.113, 0.148], 0.0115, 0.015),
      rod([0.064, H + 0.113, 0.148], [0.11, H + 0.088, 0.112], 0.015, 0.008),
    ),
  );
  const whiskers = cut(
    join(
      0.05,
      ellipsoid([0, H - 0.135, 0.045], [0.146, 0.105, 0.12]),
      ellipsoid([0, H - 0.185, 0.06], [0.112, 0.085, 0.088]),
      both(rod([0.15, H + 0.035, -0.005], [0.138, H - 0.09, 0.02], 0.022, 0.045)),
    ),
    join(0.02, ellipsoid([0, H - 0.018, 0.16], [0.108, 0.058, 0.09]), (x, y, z) => mouth(x, y, z) - 0.004),
    0.02,
  );
  const beard: Shape = (x, y, z) =>
    whiskers(x, y, z) + 0.0028 * Math.sin(x * 70) * Math.sin(y * 62 + 1) * Math.sin(z * 55);
  const moustache = both(
    join(
      0.02,
      rod([0.01, H - 0.055, 0.188], [0.048, H - 0.062, 0.17], 0.0165, 0.0155),
      rod([0.048, H - 0.062, 0.17], [0.094, H - 0.05, 0.13], 0.0155, 0.006),
    ),
  );
  // His fila: a gold band, and a soft crown folded over to one side.
  const cap = join(
    0.028,
    ellipsoid([0.012, H + 0.165, -0.012], [0.16, 0.135, 0.16], -0.1),
    ellipsoid([-0.098, H + 0.232, -0.015], [0.105, 0.05, 0.115], 0.62),
    ellipsoid([-0.176, H + 0.158, -0.015], [0.036, 0.078, 0.085], 0.1),
  );
  const crown = cut(cap, (_x, y, z) => y - 0.18 * z - (H + 0.118), 0.012);
  const band: Shape = (x, y, z) => {
    const up = Math.abs(y - (H + 0.125) - 0.16 * z);
    const out = length(x, 0, (z + 0.008) / 1.02) - 0.16;
    return length(Math.max(out, 0), Math.max(up - 0.019, 0), 0) - 0.007;
  };
  const glints: Shape = (x, y, z) =>
    Math.min(length(x - 0.063, y - H - 0.049, z - 0.1625), length(x + 0.049, y - H - 0.049, z - 0.1625)) - 0.0044;
  const iris = both(ellipsoid([0.056, H + 0.04, 0.15], [0.0195, 0.0205, 0.0115]));
  const pupil = both(ellipsoid([0.0555, H + 0.04, 0.156], [0.0115, 0.012, 0.0078]));
  const hair = join(0.001, beard, moustache);
  const hat = join(0.001, crown, band);

  const on = only(HEAD);
  return [
    {
      shape: face,
      box: [[-0.22, 1.08, -0.2], [0.22, 1.62, 0.25]],
      step: 0.0075,
      slack: 0.0006,
      colour: (x, y, z) => {
        const cheek = Math.exp(-((Math.abs(x) - 0.09) ** 2 + (y - H + 0.03) ** 2) / 0.0016) * ramp(0.02, 0.08, z);
        return blend(blend(SKIN, BLUSH, 0.38 * cheek), SKIN_DARK, 0.35 * ramp(1.29, 1.25, y));
      },
      hold: (_x, y) => {
        const t = ramp(1.14, 1.27, y);
        return [
          [CHEST, 1 - t],
          [HEAD, t],
        ];
      },
      under: join(0.001, hair, hat),
    },
    { shape: lids, box: [[-0.12, H + 0.02, 0.06], [0.12, H + 0.1, 0.18]], step: 0.004, slack: 0.0002, colour: blend(SKIN, SKIN_DARK, 0.25), hold: only(LIDS) },
    { shape: balls, box: [[-0.12, H - 0.01, 0.07], [0.12, H + 0.1, 0.18]], step: 0.006, slack: 0.0004, colour: EYE, hold: on, under: join(0.001, face, iris) },
    { shape: iris, box: [[-0.1, H, 0.12], [0.1, H + 0.08, 0.18]], step: 0.0035, slack: 0.0003, colour: IRIS, hold: on, under: join(0.0005, balls, pupil) },
    { shape: pupil, box: [[-0.1, H, 0.12], [0.1, H + 0.08, 0.18]], step: 0.0025, slack: 0.0002, colour: PUPIL, hold: on, under: iris },
    { shape: glints, box: [[-0.09, H + 0.03, 0.14], [0.09, H + 0.07, 0.18]], step: 0.0018, slack: 0.0003, colour: GLINT, hold: on, under: pupil },
    { shape: brows, box: [[-0.14, H + 0.06, 0.08], [0.14, H + 0.15, 0.19]], step: 0.006, slack: 0.0006, colour: HAIR, hold: on, under: face, moves: 'brows' },
    { shape: beard, box: [[-0.2, 1.08, -0.09], [0.2, 1.47, 0.24]], step: 0.008, slack: 0.0006, colour: HAIR, hold: on, under: join(0.001, face, moustache) },
    { shape: moustache, box: [[-0.12, H - 0.13, 0.08], [0.12, H - 0.02, 0.22]], step: 0.006, slack: 0.0006, colour: HAIR, hold: on, under: join(0.001, face, beard) },
    { shape: smile, box: [[-0.08, H - 0.15, 0.08], [0.08, H - 0.04, 0.22]], step: 0.005, slack: 0.0006, colour: MOUTH, hold: on, under: join(0.001, beard, moustache, face) },
    { shape: teeth, box: [[-0.07, H - 0.13, 0.09], [0.07, H - 0.04, 0.22]], step: 0.003, slack: 0.0002, colour: TEETH, hold: on, under: join(0.0005, smile, moustache, beard), moves: 'teeth' },
    { shape: crown, box: [[-0.26, H + 0.06, -0.22], [0.2, H + 0.36, 0.2]], step: 0.009, slack: 0.0008, colour: FILA, hold: on, under: join(0.001, band, skull) },
    {
      shape: band,
      box: [[-0.2, H + 0.06, -0.21], [0.2, H + 0.19, 0.21]],
      step: 0.0055,
      slack: 0.0002,
      colour: (x, _y, z) => (length(x, 0, z + 0.008) < 0.152 ? FILA_LINING : GOLD),
      hold: on,
      under: join(0.001, crown, skull),
    },
  ];
}

/** A hand at the wrist `c`, pointing along `dir`; `thumb` is the side its thumb is on. */
function hand(c: Vec, dir: Vec, thumb: 1 | -1): Shape {
  const l = length(...dir);
  const d = dir.map((v) => v / l) as unknown as Vec;
  const flat = Math.sqrt(d[0] ** 2 + d[1] ** 2) || 1;
  const across: Vec = [d[1] / flat, -d[0] / flat, 0];
  const palm: Vec = [
    d[1] * across[2] - d[2] * across[1],
    d[2] * across[0] - d[0] * across[2],
    d[0] * across[1] - d[1] * across[0],
  ];
  const p = (u: number, v: number, w: number) =>
    [0, 1, 2].map((i) => c[i]! + d[i]! * u + across[i]! * v + palm[i]! * w) as unknown as Vec;
  const reach = [0.108, 0.124, 0.12, 0.1];
  return join(
    0.01,
    rod(p(-0.07, 0, 0), p(0, 0, 0), 0.03, 0.033),
    join(0.02, rod(p(0.01, -0.02, 0), p(0.05, -0.022, 0), 0.026, 0.026), rod(p(0.01, 0.018, 0), p(0.05, 0.02, 0), 0.026, 0.026)),
    ...[-0.038, -0.013, 0.012, 0.036].map((v, i) =>
      rod(p(0.05, v, 0), p(reach[i]!, v * 1.45, 0.006), 0.0145, 0.0118),
    ),
    rod(p(0.012, thumb * 0.03, 0), p(0.064, thumb * 0.08, 0.012), 0.0165, 0.013),
  );
}

function bodyParts(): Part[] {
  const [shoulder, elbow, wrist] = RIGHT;
  const fold: Shape = (x, y, z) =>
    0.0065 * Math.sin(Math.atan2(x, z) * 9 + y * 5) * clamp01((1 - y) * 2.2) * ramp(0.3, 0.2, Math.abs(x));
  const skirt: Shape = (x, y, z) => {
    const r = mix(0.17, 0.262, clamp01((0.98 - y) / 0.46));
    return Math.max((length(x, 0, z * 1.12) - r) * 0.93, y - 0.98);
  };
  const hem: Shape = (_x, y) => y - 0.47;
  const trunk = join(
    0.09,
    rod([0, 0.98, 0], [0, 1.04, -0.005], 0.17, 0.135),
    ellipsoid([0, 0.8, 0.035], [0.215, 0.24, 0.185]),
    skirt,
  );
  const upperArm = rod(shoulder, elbow, 0.085, 0.082);
  const lowerArm = rod(elbow, wrist, 0.08, 0.094);
  const sleeve = join(0.05, upperArm, lowerArm);
  const restSleeve = join(0.05, rod(LEFT[0], LEFT[1], 0.085), rod(LEFT[1], LEFT[2], 0.083, 0.098));
  // Each cuff is a flat cut across the arm, hollow inside, so its edge is clean.
  const along = (from: Vec, to: Vec): Vec => {
    const l = length(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    return [0, 1, 2].map((i) => (to[i]! - from[i]!) / l) as unknown as Vec;
  };
  const cuff = (from: Vec, to: Vec): Shape => {
    const d = along(from, to);
    const past: Shape = (x, y, z) => (x - to[0]) * d[0] + (y - to[1]) * d[1] + (z - to[2]) * d[2] - 0.045;
    const hollow = rod(to, [0, 1, 2].map((i) => to[i]! + d[i]! * 0.2) as unknown as Vec, 0.072, 0.09);
    // Beyond the cut, close to this wrist only.
    return join(0.004, hollow, (x, y, z) =>
      Math.max(-past(x, y, z), length(x - to[0], y - to[1], z - to[2]) - 0.17),
    );
  };
  const neckHole = rod([0, 1.1, 0.02], [0, 1.3, 0.03], 0.082, 0.1);
  const loose = join(0.06, trunk, sleeve, restSleeve);
  const holes = join(0.001, neckHole, cuff(elbow, wrist), cuff(LEFT[1], LEFT[2]));
  const cloth: Shape = (x, y, z) => loose(x, y, z) + fold(x, y, z);
  const top = cut(cut(cloth, holes, 0.016), hem, 0.03);

  const collar: Shape = (x, y, z) => {
    const out = length(x, 0, (z - 0.012) * 1.02) - 0.104;
    return length(out, y - 1.15 + 0.42 * z, 0) - 0.0155;
  };
  const placket = rod([0, 1.1, 0.122], [0, 0.9, 0.192], 0.013);
  const legs: Shape = (x, y, z) =>
    Math.max(both(rod([0.095, 0.52, 0], [0.1, 0.13, 0], 0.095, 0.082))(x, y, z), 0.09 - y) +
    0.004 * Math.sin(Math.atan2(Math.abs(x) - 0.1, z) * 6);
  const step = (from: Vec, to: Vec, by: number) => {
    const d = along(from, to);
    return [0, 1, 2].map((i) => to[i]! + d[i]! * by) as unknown as Vec;
  };
  const right = hand(step(elbow, wrist, 0.075), along(elbow, wrist), -1);
  const left = hand(step(LEFT[1], LEFT[2], 0.075), [-0.05, -1, 0.42], 1);
  const feet = both(
    join(0.03, ellipsoid([0.105, 0.055, 0.045], [0.047, 0.04, 0.1]), rod([0.1, 0.06, -0.02], [0.1, 0.14, -0.01], 0.042)),
  );
  const soles: Shape = (x, y, z) =>
    Math.max(ellipsoid([0.105, 0.018, 0.04], [0.062, 0.05, 0.125])(x, y, z), y - 0.026, 0.002 - y);
  const straps: Shape = (x, y, z) =>
    Math.max(
      Math.abs(ellipsoid([0.105, 0.055, 0.045], [0.052, 0.045, 0.105])(x, y, z)) - 0.004,
      Math.abs(z - 0.075) - 0.022,
      0.02 - y,
    );
  const sandals = both(join(0.008, soles, straps));

  return [
    {
      shape: top,
      box: [[-0.6, 0.42, -0.32], [0.44, 1.36, 0.32]],
      step: 0.0125,
      slack: 0.0013,
      colour: CLOTH,
      hold: (x, y, z) => {
        const body = trunk(x, y, z);
        const arm = ramp(-0.05, 0.06, body - Math.min(upperArm(x, y, z), lowerArm(x, y, z)));
        const fore = ramp(-0.06, 0.06, upperArm(x, y, z) - lowerArm(x, y, z));
        return [
          ...upper(y).map(([b, w]): [number, number] => [b, w * (1 - arm)]),
          [ARM, arm * (1 - fore)],
          [FOREARM, arm * fore],
        ];
      },
    },
    { shape: collar, box: [[-0.14, 1.03, -0.13], [0.14, 1.24, 0.15]], step: 0.0065, slack: 0.0007, colour: GOLD, hold: only(CHEST), under: top },
    { shape: placket, box: [[-0.03, 0.87, 0.08], [0.03, 1.13, 0.24]], step: 0.006, slack: 0.0007, colour: GOLD, hold: only(CHEST), under: join(0.001, top, collar) },
    { shape: legs, box: [[-0.22, 0.05, -0.13], [0.22, 0.64, 0.13]], step: 0.012, slack: 0.0017, colour: TROUSERS, hold: only(ROOT), under: cut(loose, hem) },
    { shape: right, box: [[-0.74, 0.75, -0.08], [-0.44, 1.05, 0.14]], step: 0.006, slack: 0.0008, colour: SKIN, hold: only(FOREARM), under: top },
    { shape: left, box: [[0.16, 0.45, 0.02], [0.36, 0.78, 0.3]], step: 0.006, slack: 0.0008, colour: SKIN, hold: only(CHEST), under: top },
    { shape: feet, box: [[-0.18, 0, -0.1], [0.18, 0.2, 0.17]], step: 0.009, slack: 0.0011, colour: SKIN, hold: only(ROOT), under: join(0.001, legs, sandals) },
    { shape: sandals, box: [[-0.19, -0.01, -0.12], [0.19, 0.12, 0.19]], step: 0.0065, slack: 0.0008, colour: SANDALS, hold: only(ROOT), under: feet },
  ];
}

/** His .glb file. */
export function buildBaba(): Uint8Array<ArrayBuffer> {
  const moods = [
    { name: 'calm', moves: [] as number[] },
    { name: 'sad', moves: [] as number[] },
  ];
  const fig = { points: [] as number[], facings: [] as number[], colours: [] as number[], holds: [] as Hold[], faces: [] as number[] };
  for (const p of [...headParts(), ...bodyParts()]) {
    let mesh = skin(p.shape, ...p.box, p.step);
    if (p.under) mesh = hide(mesh, p.under);
    mesh = thin(mesh, p.slack);
    const first = fig.points.length / 3;
    for (let i = 0; i < mesh.points.length; i += 3) {
      const at = [mesh.points[i]!, mesh.points[i + 1]!, mesh.points[i + 2]!] as const;
      fig.points.push(...at);
      fig.facings.push(...facing(p.shape, ...at, p.step * 0.35));
      fig.colours.push(...(typeof p.colour === 'function' ? p.colour(...at) : p.colour));
      fig.holds.push(p.hold(...at));
      for (const m of moods) m.moves.push(...(at[1] > 1.1 ? faceMove(m.name === 'sad', ...at, p.moves) : [0, 0, 0]));
    }
    fig.faces.push(...mesh.faces.map((v) => v + first));
  }
  return writeGlb({ name: 'baba', bones: BONES, moods, ...fig });
}
