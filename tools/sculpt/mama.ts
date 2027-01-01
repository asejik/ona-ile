/**
 * Mama in 3D (M5): sculpted here from soft shapes, after her portrait (src/story/looks.ts). `npm run mama` writes
 * her to src/render/mama.bin; tests/unit/mama.test.ts checks that the file still matches this code. All our own work.
 */
import type { Bone } from './glb';
import { along, blend, hand, linear, only, sculpt, type Hold, type Part } from './person';
import { both, clamp01, cut, ellipsoid, join, length, mix, ramp, rod, type Shape, type Vec } from './shapes';

const SKIN = linear('#9A6340');
const SKIN_DARK = linear('#754829');
const BLUSH = linear('#A8482F');
const BROW = linear('#2A1E19');
const HAIR = linear('#B9B2A8');
const LIPS = linear('#8E3B36');
const LIP_LINE = linear('#4A1A16');
const CLOTH = linear('#A03252');
const CLOTH_DARK = linear('#6E1F38');
const CLOTH_LIGHT = linear('#B04F6B');
const WRAPPER = blend(CLOTH, CLOTH_DARK, 0.5);
const GOLD = linear('#F2C230');
const EYE = linear('#FBF7EE');
const IRIS = linear('#4A2612');
const PUPIL = linear('#120805');
const GLINT = linear('#FFFFFF');
const SANDALS = linear('#3B2415');

/** She is sculpted at Baba's scale and made this much smaller. */
const SIZE = 0.95;
/** The middle of her head, of her mouth, and of each eye (on her left; the right one mirrors it). */
const H = 1.355;
const MOUTH = H - 0.09;
const EYES: Vec = [0.06, H + 0.04, 0.12];
/** Her arms: shoulder, elbow, wrist. Her hands are folded in front of her, the right over the left. */
const LEFT: [Vec, Vec, Vec] = [
  [0.155, 1.055, 0],
  [0.265, 0.84, 0.02],
  [0.11, 0.8, 0.255],
];
const RIGHT: [Vec, Vec, Vec] = [
  [-0.155, 1.055, 0],
  [-0.265, 0.84, 0.02],
  [-0.1, 0.825, 0.265],
];

export const BONES: Bone[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'chest', parent: 'root', at: [0, 0.72, 0] },
  { name: 'head', parent: 'chest', at: [0, 1.155, -0.01] },
  { name: 'lids', parent: 'head', at: EYES },
];
const [ROOT, CHEST, HEAD, LIDS] = [0, 1, 2, 3] as const;

/** Her mouth curves up by this much at `x`. */
const bow = (x: number) => 3.2 * x * x;

/**
 * She is sculpted with a small smile. When she is sad the corners of her mouth sink and her brows rise in the
 * middle; when she is annoyed her brows come down and together, and one corner of her mouth sinks further.
 */
function faceMove(mood: string, x: number, y: number, z: number, part: Part['moves']): Vec {
  const ax = Math.abs(x);
  const sad = mood === 'sad';
  if (part === 'brows') {
    if (sad) return [0, mix(0.016, -0.012, ramp(0.02, 0.1, ax)), 0];
    return [-Math.sign(x) * 0.006 * ramp(0.09, 0.03, ax), mix(-0.017, 0.011, ramp(0.025, 0.1, ax)), 0.002];
  }
  const near = Math.exp(-(((y - MOUTH) / 0.045) ** 2)) * ramp(0.04, 0.12, z);
  const corner = ramp(0.006, 0.05, ax) * ramp(0.13, 0.06, ax);
  if (sad) return [0, near * (-0.02 * corner + 0.004 * (1 - ramp(0, 0.03, ax))), 0];
  return [0, near * (x > 0 ? -0.018 : -0.009) * corner, near * 0.003 * (1 - corner)];
}

function headParts(): Part[] {
  const ex = EYES[0];
  const skull = join(
    0.05,
    ellipsoid([0, H + 0.03, 0], [0.155, 0.172, 0.157]),
    ellipsoid([0, H - 0.082, 0.028], [0.137, 0.094, 0.122]),
    both(ellipsoid([0.084, H - 0.05, 0.082], [0.07, 0.062, 0.06])),
    rod([0, 1.03, -0.015], [0, H - 0.12, -0.005], 0.078, 0.082),
  );
  const nose = join(
    0.03,
    ellipsoid([0, H - 0.014, 0.172], [0.027, 0.025, 0.03]),
    both(ellipsoid([0.027, H - 0.022, 0.155], [0.021, 0.017, 0.023])),
    rod([0, H + 0.045, 0.142], [0, H, 0.163], 0.014, 0.018),
  );
  const ears = both(
    cut(
      ellipsoid([0.163, H + 0.005, -0.01], [0.022, 0.043, 0.032], -0.15),
      ellipsoid([0.183, H + 0.008, 0.006], [0.012, 0.026, 0.018]),
      0.012,
    ),
  );
  const sockets = both(ellipsoid([ex, H + 0.042, 0.15], [0.041, 0.035, 0.034]));
  const bags = both(ellipsoid([0.062, H + 0.006, 0.139], [0.034, 0.014, 0.013]));
  // Soft lines from her nose to the corners of her mouth.
  const smileLines = both(
    join(
      0.012,
      rod([0.043, H - 0.034, 0.166], [0.066, H - 0.062, 0.1545], 0.001, 0.002),
      rod([0.066, H - 0.062, 0.1545], [0.076, H - 0.092, 0.142], 0.002, 0.0005),
    ),
  );
  const face = cut(join(0.016, cut(skull, sockets, 0.03), nose, ears, bags), smileLines, 0.026);
  const lidEdge = (x: number, y: number) => H + 0.06 - y - 0.16 * (x - ex);
  const lids = both((x, y, z) => Math.max(ellipsoid(EYES, [0.0425, 0.0405, 0.0405])(x, y, z), lidEdge(x, y)));
  const overEye = ellipsoid(EYES, [0.0435, 0.0415, 0.0418]);
  const lashes = both(
    join(
      0.006,
      (x, y, z) => Math.max(Math.abs(overEye(x, y, z)) - 0.0022, Math.abs(lidEdge(x, y)) - 0.0032, 0.128 - z),
      rod([0.092, H + 0.0575, 0.139], [0.112, H + 0.07, 0.126], 0.0032, 0.0012),
      rod([0.084, H + 0.06, 0.149], [0.099, H + 0.0755, 0.142], 0.003, 0.0012),
    ),
  );
  const balls = both(ellipsoid(EYES, [0.039, 0.037, 0.037]));
  const iris = both(ellipsoid([0.056, H + 0.037, 0.149], [0.0195, 0.0205, 0.0115]));
  const pupil = both(ellipsoid([0.0555, H + 0.037, 0.155], [0.0115, 0.012, 0.0078]));
  const glints: Shape = (x, y, z) =>
    Math.min(length(x - 0.063, y - H - 0.046, z - 0.1615), length(x + 0.049, y - H - 0.046, z - 0.1615)) - 0.0044;
  const brows = both(
    join(
      0.03,
      rod([0.027, H + 0.096, 0.153], [0.062, H + 0.107, 0.146], 0.0048, 0.0062),
      rod([0.062, H + 0.107, 0.146], [0.108, H + 0.09, 0.113], 0.0062, 0.003),
    ),
  );
  // Her lips are closed, with a dark line where they meet.
  const upperLip: Shape = (x, y, z) => {
    const dip = 0.003 * Math.exp(-((x / 0.008) ** 2));
    const shape = ellipsoid([0, MOUTH + 0.005, 0.143], [0.047, 0.0095, 0.02])(x, y + dip - bow(x), z);
    return Math.max(shape, MOUTH + bow(x) - 0.002 - y);
  };
  const lowerLip: Shape = (x, y, z) =>
    Math.max(ellipsoid([0, MOUTH - 0.004, 0.143], [0.041, 0.0135, 0.022])(x, y - bow(x), z), y - MOUTH - bow(x));
  const lips = join(0.001, upperLip, lowerLip);
  const lipLine: Shape = (x, y, z) => {
    const out = 0.1425 + 0.0205 * Math.sqrt(Math.max(0, 1 - (x / 0.048) ** 2));
    return length(Math.max(Math.abs(x) - 0.042, 0), y - MOUTH - bow(x), z - out) - 0.0024;
  };
  const earrings = both(
    join(
      0.004,
      ellipsoid([0.17, H - 0.05, 0.004], [0.0125, 0.0125, 0.0125]),
      ellipsoid([0.171, H - 0.076, 0.004], [0.0095, 0.017, 0.0095]),
    ),
  );
  // Grey shows at her temples, under the gele.
  const hair: Shape = (x, y, z) =>
    ellipsoid([0, H + 0.035, -0.014], [0.1605, 0.177, 0.156])(x, y, z) +
    0.0012 * Math.sin(y * 260) +
    0.02 * (ramp(0.05, 0.085, z) + ramp(0.05, 0.015, y - H));

  // Her gele: a gold band over her brow, a gathered middle, and a wing of cloth to each side.
  const wings = both(
    join(
      0.03,
      ellipsoid([0.125, H + 0.225, -0.02], [0.115, 0.125, 0.11], -0.5),
      ellipsoid([0.2, H + 0.215, -0.02], [0.06, 0.11, 0.085], -0.45),
    ),
  );
  const mass = join(
    0.035,
    ellipsoid([0, H + 0.19, -0.02], [0.155, 0.15, 0.155]),
    wings,
    ellipsoid([0, H + 0.3, 0], [0.075, 0.06, 0.09]),
  );
  /** How far up the gele, 0 to 1; and how far outside its middle fold and its outer folds a point is. */
  const up = (y: number) => clamp01((y - H - 0.12) / 0.22);
  const middle = (x: number, y: number) => Math.abs(x) - 0.046 * Math.sin(Math.PI * up(y)) ** 0.8 - 0.003;
  const outer = (x: number, y: number) =>
    Math.abs(x) - mix(0.105, 0.085, up(y)) - 0.03 * Math.sin(Math.PI * up(y));
  const pleated: Shape = (x, y, z) =>
    mass(x, y, z) +
    ramp(-0.08, 0.03, z) *
      (0.008 * Math.exp(-((middle(x, y) / 0.011) ** 2)) + 0.009 * Math.exp(-((outer(x, y) / 0.012) ** 2))) +
    0.003 * Math.sin(Math.atan2(x, y - H - 0.02) * 26);
  const gele = cut(pleated, (_x, y, z) => y - 0.2 * z - (H + 0.1), 0.012);
  const folds: Shape = (x, y, z) =>
    Math.max(
      Math.abs(mass(x, y, z) + 0.006) - 0.0075,
      Math.min(Math.abs(middle(x, y)), Math.abs(outer(x, y))) - 0.0032,
      -z,
      H + 0.12 + 0.2 * z - y,
    );
  const band: Shape = (x, y, z) => {
    const high = Math.abs(y - (H + 0.117) - 0.2 * z);
    const out = length(x, 0, (z + 0.008) / 1.02) - 0.158;
    return length(Math.max(out, 0), Math.max(high - 0.014, 0), 0) - 0.007;
  };
  const geleColour = (x: number, y: number, z: number) => {
    if (z > 0 && middle(x, y) > 0 && outer(x, y) < 0) return CLOTH_DARK;
    return outer(x, y) > 0.03 ? CLOTH_LIGHT : CLOTH;
  };

  const on = only(HEAD);
  return [
    {
      shape: face,
      box: [[-0.22, 1.0, -0.2], [0.22, 1.58, 0.25]],
      step: 0.0075,
      slack: 0.0006,
      colour: (x, y, z) => {
        const cheek = Math.exp(-((Math.abs(x) - 0.09) ** 2 + (y - H + 0.035) ** 2) / 0.0015) * ramp(0.02, 0.08, z);
        return blend(blend(SKIN, BLUSH, 0.36 * cheek), SKIN_DARK, 0.35 * ramp(H - 0.11, H - 0.15, y));
      },
      hold: (_x, y): Hold => {
        const t = ramp(1.095, 1.225, y);
        return [
          [CHEST, 1 - t],
          [HEAD, t],
        ];
      },
      under: join(0.001, gele, band),
    },
    { shape: hair, box: [[-0.19, H, -0.19], [0.19, H + 0.16, 0.1]], step: 0.006, slack: 0.0007, colour: HAIR, hold: on, under: join(0.001, face, gele, band) },
    { shape: lids, box: [[-0.12, H + 0.02, 0.06], [0.12, H + 0.1, 0.18]], step: 0.004, slack: 0.0002, colour: blend(SKIN, SKIN_DARK, 0.4), hold: only(LIDS) },
    { shape: lashes, box: [[-0.13, H + 0.03, 0.1], [0.13, H + 0.1, 0.18]], step: 0.0022, slack: 0.0004, colour: BROW, hold: only(LIDS) },
    { shape: balls, box: [[-0.12, H - 0.01, 0.07], [0.12, H + 0.1, 0.18]], step: 0.006, slack: 0.0004, colour: EYE, hold: on, under: join(0.001, face, iris) },
    { shape: iris, box: [[-0.1, H, 0.12], [0.1, H + 0.08, 0.18]], step: 0.0035, slack: 0.0003, colour: IRIS, hold: on, under: join(0.0005, balls, pupil) },
    { shape: pupil, box: [[-0.1, H, 0.12], [0.1, H + 0.08, 0.18]], step: 0.0025, slack: 0.0002, colour: PUPIL, hold: on, under: iris },
    { shape: glints, box: [[-0.09, H + 0.03, 0.14], [0.09, H + 0.07, 0.18]], step: 0.0018, slack: 0.0003, colour: GLINT, hold: on, under: pupil },
    { shape: brows, box: [[-0.14, H + 0.05, 0.08], [0.14, H + 0.15, 0.19]], step: 0.0035, slack: 0.0004, colour: BROW, hold: on, under: face, moves: 'brows' },
    { shape: lips, box: [[-0.06, H - 0.13, 0.1], [0.06, H - 0.05, 0.19]], step: 0.003, slack: 0.0003, colour: LIPS, hold: on, under: face },
    { shape: lipLine, box: [[-0.06, H - 0.11, 0.12], [0.06, H - 0.06, 0.18]], step: 0.002, slack: 0.0003, colour: LIP_LINE, hold: on, under: join(0.0005, face, lips) },
    { shape: earrings, box: [[-0.2, H - 0.11, -0.03], [0.2, H - 0.02, 0.04]], step: 0.005, slack: 0.0005, colour: GOLD, hold: on },
    { shape: gele, box: [[-0.32, H + 0.04, -0.24], [0.32, H + 0.42, 0.2]], step: 0.008, slack: 0.0007, colour: geleColour, hold: on, under: join(0.001, band, skull) },
    { shape: folds, box: [[-0.2, H + 0.08, 0], [0.2, H + 0.4, 0.2]], step: 0.0045, slack: 0.0004, colour: GOLD, hold: on, under: join(0.001, gele, band) },
    { shape: band, box: [[-0.2, H + 0.05, -0.21], [0.2, H + 0.19, 0.21]], step: 0.0055, slack: 0.0002, colour: GOLD, hold: on, under: join(0.001, gele, skull) },
  ];
}

/** One of her wide sleeves, cut flat and hollow at the wrist, and the gold edge round the cut. */
function sleeve([shoulder, elbow, wrist]: [Vec, Vec, Vec]): { cloth: Shape; edge: Shape } {
  const d = along(elbow, wrist);
  const past: Shape = (x, y, z) => (x - wrist[0]) * d[0] + (y - wrist[1]) * d[1] + (z - wrist[2]) * d[2];
  const at = (by: number) => wrist.map((v, i) => v + d[i]! * by) as unknown as Vec;
  const arm = join(0.05, rod(shoulder, elbow, 0.076, 0.082), rod(elbow, wrist, 0.08, 0.09));
  const opening = join(0.004, rod(at(-0.045), at(0.1), 0.07, 0.078), (x, y, z) => -past(x, y, z));
  return {
    cloth: cut(arm, opening, 0.012),
    edge: (x, y, z) => {
      const a = past(x, y, z);
      const out = Math.sqrt(Math.max(0, (x - wrist[0]) ** 2 + (y - wrist[1]) ** 2 + (z - wrist[2]) ** 2 - a * a));
      return length(out - 0.0885, Math.max(Math.abs(a + 0.005) - 0.005, 0), 0) - 0.01;
    },
  };
}

function bodyParts(): Part[] {
  const [left, right] = [sleeve(LEFT), sleeve(RIGHT)];
  const trunk = join(
    0.09,
    rod([0, 0.98, 0], [0, 1.04, -0.005], 0.15, 0.12),
    ellipsoid([0, 0.94, 0.055], [0.165, 0.11, 0.13]),
    ellipsoid([0, 0.76, 0.02], [0.2, 0.2, 0.17]),
    ellipsoid([0, 0.62, 0], [0.235, 0.16, 0.2]),
  );
  const fold: Shape = (x, y, z) => 0.006 * Math.sin(Math.atan2(x, z) * 10 + y * 5) * clamp01((0.8 - y) * 4);
  const neckHole = rod([0, 1.1, 0.035], [0, 1.3, 0.05], 0.085, 0.12);
  const hem: Shape = (_x, y) => y - 0.56;
  const body: Shape = (x, y, z) => trunk(x, y, z) + fold(x, y, z);
  const loose = join(0.045, body, left.cloth, right.cloth);
  const top = cut(cut(loose, neckHole, 0.014), hem, 0.02);
  const collar: Shape = (x, y, z) =>
    length(length(x, 0, (z - 0.02) * 0.98) - 0.098, y - 1.135 + 0.42 * z, 0) - 0.0135;
  /** Her wrapper, down to her ankles; `out` makes it that much wider. */
  const wrapped = (x: number, y: number, z: number, out: number) => {
    const wide = mix(0.225, 0.19, clamp01((0.6 - y) / 0.5)) + out;
    return (length(x, 0, z * 1.14) - wide + 0.005 * Math.sin(Math.atan2(x, z) * 8)) * 0.95;
  };
  const wrapper: Shape = (x, y, z) => Math.max(wrapped(x, y, z, 0), y - 0.64, 0.12 - y);
  const border: Shape = (x, y, z) => Math.max(wrapped(x, y, z, 0.003), Math.abs(y - 0.125) - 0.03);

  const unit = (v: Vec) => along([0, 0, 0], v);
  const reach = ([, elbow, wrist]: [Vec, Vec, Vec], by: number, lift = 0, out = 0) => {
    const d = along(elbow, wrist);
    return [wrist[0] + d[0] * by, wrist[1] + d[1] * by + lift, wrist[2] + d[2] * by + out] as Vec;
  };
  const leftHand = hand(reach(LEFT, 0.06), [-1, -0.12, 0.25], 1, 0.87, unit([-0.1, 0.95, 0.25]));
  const rightHand = hand(reach(RIGHT, 0.065, 0.006, 0.03), [1, -0.22, 0.12], 1, 0.87, unit([0.2, 0.95, 0.1]));
  const feet = both(ellipsoid([0.09, 0.055, 0.06], [0.044, 0.038, 0.1]));
  const sandals = both((x, y, z) =>
    Math.max(ellipsoid([0.09, 0.018, 0.055], [0.058, 0.05, 0.12])(x, y, z), y - 0.026, 0.002 - y),
  );

  return [
    {
      shape: top,
      box: [[-0.45, 0.5, -0.3], [0.45, 1.34, 0.46]],
      step: 0.0125,
      slack: 0.0013,
      colour: CLOTH,
      hold: (_x, y): Hold => {
        const t = ramp(0.55, 0.85, y);
        return [
          [ROOT, 1 - t],
          [CHEST, t],
        ];
      },
    },
    { shape: collar, box: [[-0.13, 1.02, -0.12], [0.13, 1.24, 0.16]], step: 0.006, slack: 0.0006, colour: GOLD, hold: only(CHEST), under: top },
    { shape: join(0.001, left.edge, right.edge), box: [[-0.26, 0.66, 0.1], [0.26, 0.97, 0.4]], step: 0.006, slack: 0.0006, colour: GOLD, hold: only(CHEST) },
    { shape: wrapper, box: [[-0.27, 0.06, -0.24], [0.27, 0.68, 0.24]], step: 0.0125, slack: 0.0013, colour: WRAPPER, hold: only(ROOT), under: join(0.001, border, cut(loose, hem)) },
    { shape: border, box: [[-0.24, 0.07, -0.22], [0.24, 0.18, 0.22]], step: 0.0125, slack: 0.0013, colour: GOLD, hold: only(ROOT) },
    { shape: leftHand, box: [[-0.16, 0.66, 0.18], [0.2, 0.94, 0.46]], step: 0.006, slack: 0.0008, colour: SKIN, hold: only(CHEST), under: top },
    { shape: rightHand, box: [[-0.2, 0.66, 0.18], [0.2, 0.96, 0.48]], step: 0.006, slack: 0.0008, colour: SKIN, hold: only(CHEST), under: top },
    { shape: feet, box: [[-0.15, 0, -0.06], [0.15, 0.12, 0.18]], step: 0.009, slack: 0.0011, colour: SKIN, hold: only(ROOT), under: wrapper },
    { shape: sandals, box: [[-0.17, -0.01, -0.08], [0.17, 0.05, 0.19]], step: 0.0075, slack: 0.0008, colour: SANDALS, hold: only(ROOT) },
  ];
}

/** Her .glb file. */
export const buildMama = (): Uint8Array<ArrayBuffer> =>
  sculpt(
    'mama',
    BONES,
    [...headParts(), ...bodyParts()],
    ['sad', 'annoyed'],
    (mood, x, y, z, part) => (y > 1.16 ? faceMove(mood, x, y, z, part) : [0, 0, 0]),
    SIZE,
  );
