/**
 * Low-poly models built from boxes and cylinders, merged into one mesh each (one draw call per model).
 * Ported from prototype v0.1. Each model faces +x (east) at rotation 0, like the vehicle physics.
 * The PRD's hand-made glTF models replace these in M5.
 */
import * as THREE from 'three';

export type Part = [
  geometry: THREE.BufferGeometry,
  colour: string,
  x: number,
  y: number,
  z: number,
  rx?: number,
  ry?: number,
  rz?: number,
];

const BOX = (l: number, h: number, w: number) => new THREE.BoxGeometry(l, h, w);

/** Merges coloured parts into one geometry with per-vertex colours. */
export function mergeParts(list: Part[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const c = new THREE.Color();
  const one = new THREE.Vector3(1, 1, 1);
  for (const [g0, hex, x, y, z, rx = 0, ry = 0, rz = 0] of list) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
    g.applyMatrix4(m);
    const P = g.getAttribute('position').array;
    const N = g.getAttribute('normal').array;
    c.set(hex);
    for (let i = 0; i < P.length; i += 3) {
      pos.push(P[i]!, P[i + 1]!, P[i + 2]!);
      nor.push(N[i]!, N[i + 1]!, N[i + 2]!);
      col.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

export const VERTEX_COLOURS = new THREE.MeshLambertMaterial({ vertexColors: true });

/** The colour of the parts that take each vehicle's own colour, where one mesh draws many (REAL-2). */
export const TINT = '#FFFFFF';
/** The colour of the parts that take its second colour: a walker's trousers or wrapper. */
export const TINT2 = '#FEFEFE';

/** How a part swings: metres up to its pivot, and how far it turns (radians; the sign sets which leg leads). */
export interface Swing {
  pivot: number;
  turn: number;
}

/** The keke: yellow body, green stripe, dark canopy, three wheels. */
export function kekeGeometry(): THREE.BufferGeometry {
  return mergeParts(kekeParts('#1D3B2C'));
}

export function kekeParts(roof: string): Part[] {
  const body = '#F2C230';
  const stripe = '#1F6B45';
  const wheel = new THREE.CylinderGeometry(0.3, 0.3, 0.2, 12);
  const post = BOX(0.06, 1.05, 0.06);
  return [
    [BOX(2.0, 0.55, 1.25), body, -0.15, 0.62, 0],
    [BOX(2.02, 0.1, 1.27), stripe, -0.15, 0.8, 0],
    [BOX(0.7, 0.9, 0.95), body, 1.0, 0.77, 0],
    [BOX(0.08, 0.66, 1.0), '#A7CFDD', 1.32, 1.5, 0],
    [BOX(2.35, 0.09, 1.38), roof, -0.05, 1.9, 0],
    [post, '#222222', 1.0, 1.36, 0.6],
    [post, '#222222', 1.0, 1.36, -0.6],
    [post, '#222222', -1.12, 1.36, 0.62],
    [post, '#222222', -1.12, 1.36, -0.62],
    [BOX(0.42, 0.62, 1.24), roof, -1.02, 1.18, 0],
    [BOX(0.5, 0.14, 1.12), '#5A3A2A', -0.58, 0.94, 0],
    [BOX(0.32, 0.12, 0.6), '#5A3A2A', 0.42, 0.98, 0],
    [wheel, '#1D1D1D', 1.1, 0.3, 0, Math.PI / 2],
    [wheel, '#1D1D1D', -0.85, 0.3, 0.66, Math.PI / 2],
    [wheel, '#1D1D1D', -0.85, 0.3, -0.66, Math.PI / 2],
    [BOX(0.06, 0.2, 0.32), '#FFF3B8', 1.37, 0.96, 0],
  ];
}

export function carParts(body: string): Part[] {
  const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
  return [
    [BOX(4.1, 0.62, 1.76), body, 0, 0.62, 0],
    [BOX(2.1, 0.58, 1.6), '#2A3138', -0.25, 1.2, 0],
    [BOX(2.0, 0.06, 1.5), body, -0.25, 1.52, 0],
    [wheel, '#1B1B1B', 1.3, 0.34, 0.84, Math.PI / 2],
    [wheel, '#1B1B1B', 1.3, 0.34, -0.84, Math.PI / 2],
    [wheel, '#1B1B1B', -1.3, 0.34, 0.84, Math.PI / 2],
    [wheel, '#1B1B1B', -1.3, 0.34, -0.84, Math.PI / 2],
    [BOX(0.05, 0.16, 0.4), '#FFF3B8', 2.06, 0.72, 0.6],
    [BOX(0.05, 0.16, 0.4), '#FFF3B8', 2.06, 0.72, -0.6],
    [BOX(0.05, 0.14, 0.36), '#B3261E', -2.06, 0.72, 0.62],
    [BOX(0.05, 0.14, 0.36), '#B3261E', -2.06, 0.72, -0.62],
  ];
}

/** An okada, a motorcycle taxi (REAL-2), with its rider's legs; the rider's body is drawn with the other drivers. */
export function okadaParts(body: string): Part[] {
  const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.12, 12);
  const trousers = '#2B2B33';
  return [
    [wheel, '#1B1B1B', 0.72, 0.32, 0, Math.PI / 2],
    [wheel, '#1B1B1B', -0.68, 0.32, 0, Math.PI / 2],
    [BOX(1.3, 0.12, 0.12), '#3A3A3A', 0, 0.5, 0],
    [BOX(0.5, 0.26, 0.3), body, 0.25, 0.72, 0],
    [BOX(0.7, 0.12, 0.3), '#1E1E1E', -0.3, 0.74, 0],
    [BOX(0.08, 0.6, 0.08), '#3A3A3A', 0.62, 0.74, 0, 0, 0, 0.35],
    [BOX(0.06, 0.06, 0.66), '#2A2A2A', 0.52, 1.02, 0],
    [BOX(0.06, 0.14, 0.18), '#FFF3B8', 0.72, 0.88, 0],
    [BOX(0.05, 0.1, 0.16), '#B3261E', -0.92, 0.72, 0],
    [BOX(0.3, 0.08, 0.2), body, -0.76, 0.68, 0],
    [BOX(0.46, 0.15, 0.15), trousers, 0.02, 0.82, 0.21],
    [BOX(0.46, 0.15, 0.15), trousers, 0.02, 0.82, -0.21],
    [BOX(0.14, 0.5, 0.14), trousers, 0.2, 0.55, 0.21],
    [BOX(0.14, 0.5, 0.14), trousers, 0.2, 0.55, -0.21],
  ];
}

/** A commuter minibus (REAL-2): a box body with a short nose, windows all round, a coloured band. */
export function busParts(body: string): Part[] {
  const wheel = new THREE.CylinderGeometry(0.38, 0.38, 0.26, 12);
  const glass = '#2A3138';
  return [
    [BOX(5.9, 1.45, 2.0), body, -0.35, 1.22, 0],
    [BOX(0.8, 0.8, 1.9), body, 2.95, 0.9, 0],
    [BOX(4.9, 0.55, 2.04), glass, -0.55, 1.52, 0],
    [BOX(0.08, 0.6, 1.76), glass, 2.6, 1.55, 0],
    [BOX(0.08, 0.5, 1.6), glass, -3.3, 1.55, 0],
    [BOX(5.92, 0.16, 2.03), '#1F6B45', -0.35, 0.92, 0],
    [BOX(5.6, 0.08, 1.8), body, -0.4, 1.98, 0],
    [BOX(3.2, 0.1, 1.3), '#5A5F63', -0.7, 2.07, 0],
    [wheel, '#1B1B1B', 2.25, 0.38, 0.94, Math.PI / 2],
    [wheel, '#1B1B1B', 2.25, 0.38, -0.94, Math.PI / 2],
    [wheel, '#1B1B1B', -2.1, 0.38, 0.94, Math.PI / 2],
    [wheel, '#1B1B1B', -2.1, 0.38, -0.94, Math.PI / 2],
    [BOX(0.05, 0.2, 0.36), '#FFF3B8', 3.36, 0.92, 0.66],
    [BOX(0.05, 0.2, 0.36), '#FFF3B8', 3.36, 0.92, -0.66],
    [BOX(0.05, 0.3, 0.2), '#B3261E', -3.31, 0.95, 0.84],
    [BOX(0.05, 0.3, 0.2), '#B3261E', -3.31, 0.95, -0.84],
  ];
}

export interface PersonStyle {
  seated?: boolean;
  skin?: string;
  pants?: string;
  cap?: string;
  /** Leave out the right arm, so it can be animated separately (wardens). */
  noRightArm?: boolean;
}

/** A simple standing or seated figure. Expressive characters arrive with the art pipeline (M5). */
export function personGeometry(cloth: string, o: PersonStyle = {}): THREE.BufferGeometry {
  return mergeParts(personParts(cloth, o));
}

export function personParts(cloth: string, o: PersonStyle = {}): Part[] {
  const yb = o.seated ? -0.18 : 0;
  const parts: Part[] = [];
  if (!o.seated) parts.push([BOX(0.24, 0.8, 0.36), o.pants ?? '#2B2B33', 0, 0.4, 0]);
  parts.push([new THREE.CylinderGeometry(0.2, 0.25, 0.72, 8), cloth, 0, yb + 1.16, 0]);
  parts.push([BOX(0.12, 0.62, 0.12), cloth, 0, yb + 1.13, -0.31]);
  if (!o.noRightArm) parts.push([BOX(0.12, 0.62, 0.12), cloth, 0, yb + 1.13, 0.31]);
  parts.push([new THREE.SphereGeometry(0.17, 10, 8), o.skin ?? '#6B4128', 0.02, yb + 1.68, 0]);
  if (o.cap) parts.push([new THREE.CylinderGeometry(0.18, 0.18, 0.12, 10), o.cap, 0, yb + 1.82, 0]);
  return parts;
}

/**
 * Someone on foot, as few triangles as can be read from a keke: top in TINT, trousers or wrapper in TINT2, a cap
 * or head tie to match the top. `swings` says which parts swing as they walk (see TintedGroup).
 */
export function walkerParts(wrapper: boolean): { parts: Part[]; swings: (Swing | undefined)[] } {
  const skin = '#5A3622';
  const limb = (z: number, turn: number): [Part, Swing][] => [
    [[BOX(0.11, 0.56, 0.11), TINT, 0, 1.13, z], { pivot: 1.4, turn }],
    [[BOX(0.09, 0.1, 0.09), skin, 0, 0.82, z], { pivot: 1.4, turn }],
  ];
  const leg = (z: number, turn: number): [Part, Swing][] => [
    [[BOX(0.15, 0.78, 0.15), TINT2, 0, 0.45, z], { pivot: 0.84, turn }],
    [[BOX(0.24, 0.07, 0.12), '#2B2118', 0.04, 0.035, z], { pivot: 0.84, turn }],
  ];
  const foot = (z: number, turn: number): [Part, Swing] => [
    [BOX(0.22, 0.12, 0.1), skin, 0.03, 0.06, z],
    { pivot: 0.84, turn: turn * 0.5 },
  ];
  const all: [Part, Swing?][] = [
    [[new THREE.CylinderGeometry(0.17, wrapper ? 0.2 : 0.22, 0.6, 7), TINT, 0, 1.12, 0]],
    [[new THREE.CylinderGeometry(0.06, 0.07, 0.12, 5, 1, true), skin, 0, 1.46, 0]],
    [[new THREE.SphereGeometry(0.135, 7, 6), skin, 0.01, 1.6, 0]],
    ...limb(-0.25, 0.8),
    ...limb(0.25, -0.8),
    ...(wrapper
      ? ([
          [[new THREE.CylinderGeometry(0.2, 0.23, 0.74, 7), TINT2, 0, 0.49, 0]],
          foot(-0.09, -1),
          foot(0.09, 1),
          [[new THREE.CylinderGeometry(0.17, 0.13, 0.15, 7), TINT, -0.02, 1.71, 0]],
        ] as [Part, Swing?][])
      : ([
          ...leg(-0.1, -1),
          ...leg(0.1, 1),
          [[new THREE.CylinderGeometry(0.125, 0.14, 0.11, 7), TINT, 0, 1.71, 0]],
        ] as [Part, Swing?][])),
  ];
  return { parts: all.map(([p]) => p), swings: all.map(([, s]) => s) };
}

/** A shallow basin of goods (TINT2) carried on the head; its foot is at the height a walker's head tie ends. */
export const headTrayParts = (): Part[] => [
  [new THREE.CylinderGeometry(0.3, 0.2, 0.12, 9), '#B9BDC1', 0, 1.83, 0],
  [new THREE.SphereGeometry(0.13, 6, 3), TINT2, 0.1, 1.92, 0.09],
  [new THREE.SphereGeometry(0.13, 6, 3), TINT2, -0.12, 1.92, 0.05],
  [new THREE.SphereGeometry(0.13, 6, 3), TINT2, 0.03, 1.93, -0.13],
];

/** The table every trader has: +x faces the road. Goods in TINT2. */
const tableParts = (): Part[] => [
  [BOX(0.7, 0.06, 1.5), '#8A6239', 0, 0.74, 0],
  [BOX(0.6, 0.71, 0.06), '#6E4C2B', 0, 0.355, -0.68],
  [BOX(0.6, 0.71, 0.06), '#6E4C2B', 0, 0.355, 0.68],
  [new THREE.CylinderGeometry(0.2, 0.14, 0.14, 7), '#D9D4C7', 0.08, 0.84, -0.45],
  [new THREE.SphereGeometry(0.17, 6, 3), TINT2, 0.08, 0.92, -0.45],
  [BOX(0.34, 0.2, 0.4), '#A9743A', 0.05, 0.87, 0.05],
  [BOX(0.28, 0.06, 0.34), TINT2, 0.05, 0.98, 0.05],
  [new THREE.CylinderGeometry(0.2, 0.14, 0.14, 7), '#D9D4C7', 0.08, 0.84, 0.5],
  [new THREE.SphereGeometry(0.17, 6, 3), TINT2, 0.08, 0.92, 0.5],
];

/** A trader's table under a big umbrella (TINT). */
export const umbrellaStallParts = (): Part[] => [
  ...tableParts(),
  [new THREE.CylinderGeometry(0.03, 0.03, 2.3, 5), '#E9E4D8', -0.42, 1.15, 0],
  [new THREE.ConeGeometry(1.25, 0.42, 8), TINT, -0.3, 2.36, 0],
];

/** GERI-1: cooked food under an umbrella (TINT): akara (TINT2) in a wide pan on the fire, and a warmer of rice. */
export const foodStallParts = (): Part[] => [
  [BOX(0.7, 0.06, 0.8), '#8A6239', 0, 0.74, 0.4],
  [BOX(0.6, 0.71, 0.06), '#6E4C2B', 0, 0.355, 0.05],
  [BOX(0.6, 0.71, 0.06), '#6E4C2B', 0, 0.355, 0.75],
  [new THREE.CylinderGeometry(0.22, 0.22, 0.34, 8), '#B83220', 0.02, 0.94, 0.52],
  [new THREE.CylinderGeometry(0.23, 0.23, 0.07, 8), '#E9E4D8', 0.02, 1.14, 0.52],
  [new THREE.CylinderGeometry(0.15, 0.12, 0.07, 7), '#D9D4C7', 0.12, 0.8, 0.14],
  [new THREE.CylinderGeometry(0.2, 0.26, 0.45, 7), '#4A4440', 0.05, 0.225, -0.42],
  [new THREE.CylinderGeometry(0.4, 0.24, 0.16, 9), '#2E2B29', 0.05, 0.53, -0.42],
  [new THREE.CylinderGeometry(0.36, 0.36, 0.02, 9), '#C98A2B', 0.05, 0.605, -0.42],
  ...[
    [0.15, -0.14],
    [-0.15, 0.06],
    [0.05, 0.18],
    [-0.08, -0.17],
    [0.2, 0.1],
  ].map(([x, z]): Part => [new THREE.SphereGeometry(0.07, 5, 3), TINT2, 0.05 + x!, 0.63, -0.42 + z!]),
  [new THREE.CylinderGeometry(0.03, 0.03, 2.3, 5), '#E9E4D8', -0.42, 1.15, 0],
  [new THREE.ConeGeometry(1.25, 0.42, 8), TINT, -0.3, 2.36, 0],
];

/** A trader's table in a wooden shed: posts, a plank back painted in TINT and a sloping zinc roof. */
export function shedStallParts(): Part[] {
  const post = (x: number, z: number, h: number): Part => [BOX(0.08, h, 0.08), '#5E4328', x, h / 2, z];
  return [
    ...tableParts(),
    post(0.5, -1, 2.25),
    post(0.5, 1, 2.25),
    post(-1.35, -1, 2),
    post(-1.35, 1, 2),
    [BOX(0.05, 1.5, 2), TINT, -1.38, 1.05, 0],
    [BOX(2.3, 0.05, 2.4).rotateZ(0.13), '#9AA0A3', -0.4, 2.17, 0],
  ];
}

/** An electricity pole: +x is the way the wires run, off the arm at WIRE_H. */
export const WIRE_H = 7.25;
export const WIRE_SPREAD = 0.62;
export const powerPoleParts = (): Part[] => [
  [new THREE.CylinderGeometry(0.1, 0.16, 8.3, 6), '#8F8578', 0, 3.85, 0],
  [BOX(0.1, 0.1, 1.5), '#6E6459', 0, WIRE_H - 0.12, 0],
  ...[-WIRE_SPREAD, 0, WIRE_SPREAD].map((z): Part => [
    BOX(0.07, 0.16, 0.07),
    '#D8D2C6',
    0,
    z ? WIRE_H - 0.02 : 8.02,
    z,
  ]),
];

/** STOP (white-bordered octagon) and GO (circle with an arrow) signs, as DESIGN.md §6 asks. */
export function signalTexture(kind: 'stop' | 'go'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const shape = (r: number) => {
    g.beginPath();
    if (kind === 'stop') {
      for (let i = 0; i < 8; i++) {
        const a = Math.PI / 8 + (i * Math.PI) / 4;
        g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
      }
      g.closePath();
    } else g.arc(64, 64, r, 0, Math.PI * 2);
  };
  g.fillStyle = '#FFFFFF';
  shape(62);
  g.fill();
  g.fillStyle = kind === 'stop' ? '#B83220' : '#38A95B';
  shape(55);
  g.fill();
  g.fillStyle = kind === 'stop' ? '#FFFFFF' : '#1C1812';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `800 ${kind === 'stop' ? 34 : 38}px "Baloo 2", sans-serif`;
  g.fillText(kind === 'stop' ? 'STOP' : 'GO', 64, kind === 'stop' ? 68 : 58);
  if (kind === 'go') {
    g.beginPath();
    g.moveTo(44, 86);
    g.lineTo(78, 86);
    g.lineTo(78, 78);
    g.lineTo(90, 90);
    g.lineTo(78, 102);
    g.lineTo(78, 94);
    g.lineTo(44, 94);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface WardenModel {
  group: THREE.Group;
  arm: THREE.Group;
  sign: THREE.Sprite;
}

const UMBRELLAS = ['#1F6B45', '#C0392B', '#2F5D8A'];

/**
 * A warden on a podium under an umbrella, with a raisable arm and a STOP/GO sign above. `low` is for one under a
 * flyover: the sign is smaller and beside them, so it stays below the deck.
 */
export function wardenModel(index: number, stop: THREE.Texture, go: THREE.Texture, low = false): WardenModel {
  const group = new THREE.Group();
  const podium = new THREE.Mesh(
    new THREE.CylinderGeometry(0.6, 0.7, 0.4, 14),
    new THREE.MeshLambertMaterial({ color: '#E9E4D8' }),
  );
  podium.position.y = 0.2;
  const body = new THREE.Mesh(
    personGeometry('#F4F4F0', { pants: '#1F2A44', cap: '#151515', noRightArm: true }),
    VERTEX_COLOURS,
  );
  body.position.y = 0.4;
  body.castShadow = true;
  const arm = new THREE.Group();
  arm.position.set(0, 1.82, 0.31);
  const sleeve = new THREE.Mesh(BOX(0.12, 0.64, 0.12), new THREE.MeshLambertMaterial({ color: '#F4F4F0' }));
  sleeve.position.y = -0.3;
  arm.add(sleeve);
  const umbrella = new THREE.Mesh(
    new THREE.ConeGeometry(1.4, 0.6, 10),
    new THREE.MeshLambertMaterial({ color: UMBRELLAS[index % UMBRELLAS.length]! }),
  );
  umbrella.position.y = 3.3;
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6),
    new THREE.MeshLambertMaterial({ color: '#333333' }),
  );
  pole.position.set(-0.45, 2.1, 0);
  const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: go, fog: false }));
  sign.scale.setScalar(low ? 1.7 : 2.4);
  if (low) sign.position.set(0, 2.7, -2.2);
  else sign.position.y = 4.9;
  sign.userData.textures = { stop, go };
  group.add(podium, body, arm, umbrella, pole, sign);
  group.position.y = 0.42;
  return { group, arm, sign };
}
