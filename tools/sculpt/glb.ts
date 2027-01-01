/**
 * Writes a sculpted character as a .glb file: one mesh on a skeleton, colours on its points, no pictures. Numbers
 * are packed small (KHR_mesh_quantization): a point takes 28 bytes and sits within 0.02 mm of where it was made.
 */
import type { Vec } from './shapes';

export interface Bone {
  name: string;
  /** The bone it hangs from, or null for the first. */
  parent: string | null;
  /** Where it turns, in the character's own metres. */
  at: Vec;
}

export interface Figure {
  name: string;
  bones: Bone[];
  points: number[];
  /** The way the surface faces at each point. */
  facings: number[];
  /** Red, green and blue in linear light, 0 to 1. */
  colours: number[];
  /** For each point, up to 4 of [bone index, share]; the shares add up to 1. */
  holds: [number, number][][];
  faces: number[];
  /** Other faces he can make: how far each point moves for one, x, y, z. */
  moods: { name: string; moves: number[] }[];
}

/** The shares of up to 4 bones as bytes that add up to exactly 255. */
function shares(hold: [number, number][]): { joints: number[]; weights: number[] } {
  const top = [...hold].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  const weights = top.map(([, w]) => Math.round((w / sum) * 255));
  weights[0]! += 255 - weights.reduce((s, w) => s + w, 0);
  const pad = (list: number[]) => [...list, 0, 0, 0, 0].slice(0, 4);
  return { joints: pad(top.map(([b], i) => (weights[i] ? b : 0))), weights: pad(weights) };
}

export function writeGlb(fig: Figure): Uint8Array<ArrayBuffer> {
  const n = fig.points.length / 3;
  if (n > 65535) throw new Error(`${n} points: too many for one mesh`);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  fig.points.forEach((v, i) => {
    lo[i % 3] = Math.min(lo[i % 3]!, v);
    hi[i % 3] = Math.max(hi[i % 3]!, v);
  });
  const mid = lo.map((v, i) => (v + hi[i]!) / 2);
  const half = Math.max(...lo.map((v, i) => (hi[i]! - v) / 2));

  const position = new Int16Array(n * 4);
  const normal = new Int8Array(n * 4);
  const colour = new Uint16Array(n * 4);
  const joints = new Uint8Array(n * 4);
  const weights = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      position[i * 4 + c] = Math.round(((fig.points[i * 3 + c]! - mid[c]!) / half) * 32767);
      normal[i * 4 + c] = Math.round(fig.facings[i * 3 + c]! * 127);
      colour[i * 4 + c] = Math.round(fig.colours[i * 3 + c]! * 65535);
    }
    colour[i * 4 + 3] = 65535;
    const s = shares(fig.holds[i]!);
    joints.set(s.joints, i * 4);
    weights.set(s.weights, i * 4);
  }
  // From the packed numbers back to metres, then to each bone's own place. The bones stand unturned.
  const bind = new Float32Array(fig.bones.length * 16);
  fig.bones.forEach((b, i) => {
    const move = mid.map((v, c) => v - b.at[c]!);
    bind.set([half, 0, 0, 0, 0, half, 0, 0, 0, 0, half, 0, ...move, 1], i * 16);
  });

  const views: { buffer: 0; byteOffset: number; byteLength: number; byteStride?: number; target?: number }[] = [];
  const blocks: Uint8Array[] = [];
  let size = 0;
  const view = (data: ArrayBufferView, extra: { byteStride?: number; target?: number } = {}) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...extra });
    const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    blocks.push(padded);
    size += padded.length;
    return views.length - 1;
  };
  const points = { target: 34962 };
  const least = (c: number) => position.reduce((m, v, i) => (i % 4 === c ? Math.min(m, v) : m), 32767);
  const most = (c: number) => position.reduce((m, v, i) => (i % 4 === c ? Math.max(m, v) : m), -32767);
  const accessors: { bufferView: number; componentType: number; normalized?: true; count: number; type: string; min?: number[]; max?: number[] }[] = [
    { bufferView: view(position, { byteStride: 8, ...points }), componentType: 5122, normalized: true, count: n, type: 'VEC3', min: [0, 1, 2].map(least), max: [0, 1, 2].map(most) },
    { bufferView: view(normal, { byteStride: 4, ...points }), componentType: 5120, normalized: true, count: n, type: 'VEC3' },
    { bufferView: view(colour, { byteStride: 8, ...points }), componentType: 5123, normalized: true, count: n, type: 'VEC4' },
    { bufferView: view(joints, { byteStride: 4, ...points }), componentType: 5121, count: n, type: 'VEC4' },
    { bufferView: view(weights, { byteStride: 4, ...points }), componentType: 5121, normalized: true, count: n, type: 'VEC4' },
    { bufferView: view(Uint16Array.from(fig.faces), { target: 34963 }), componentType: 5123, count: fig.faces.length, type: 'SCALAR' },
    { bufferView: view(bind), componentType: 5126, count: fig.bones.length, type: 'MAT4' },
  ];
  const targets = fig.moods.map(({ moves }) => {
    const packed = new Int16Array(n * 4);
    for (let i = 0; i < n; i++)
      for (let c = 0; c < 3; c++) packed[i * 4 + c] = Math.round((moves[i * 3 + c]! / half) * 32767);
    const span = (pick: (a: number, b: number) => number) =>
      [0, 1, 2].map((c) => packed.reduce((m, v, i) => (i % 4 === c ? pick(m, v) : m), 0));
    const bufferView = view(packed, { byteStride: 8, ...points });
    accessors.push({ bufferView, componentType: 5122, normalized: true, count: n, type: 'VEC3', min: span(Math.min), max: span(Math.max) });
    return { POSITION: accessors.length - 1 };
  });
  const index = (name: string) => fig.bones.findIndex((b) => b.name === name);
  const nodes = fig.bones.map((b) => {
    const from = b.parent === null ? ([0, 0, 0] as Vec) : fig.bones[index(b.parent)]!.at;
    const children = fig.bones.flatMap((c, i) => (c.parent === b.name ? [i] : []));
    return {
      name: b.name,
      translation: b.at.map((v, c) => Number((v - from[c]!).toFixed(6))),
      ...(children.length ? { children } : {}),
    };
  });
  const json = {
    asset: { version: '2.0', generator: 'ona-ile tools/build_person.mjs' },
    extensionsUsed: ['KHR_mesh_quantization'],
    extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0,
    scenes: [{ nodes: [index(fig.bones.find((b) => b.parent === null)!.name), nodes.length] }],
    nodes: [...nodes, { name: fig.name, mesh: 0, skin: 0 }],
    skins: [{ joints: fig.bones.map((_, i) => i), inverseBindMatrices: 6 }],
    meshes: [
      {
        name: fig.name,
        primitives: [
          { attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 }, indices: 5, material: 0, targets },
        ],
        extras: { targetNames: fig.moods.map((m) => m.name) },
      },
    ],
    materials: [{ name: 'colours', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: size }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const head = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(0x20);
  head.set(text);
  const out = new Uint8Array(12 + 8 + head.length + 8 + size);
  const at = new DataView(out.buffer);
  const u32 = (offset: number, v: number) => at.setUint32(offset, v, true);
  u32(0, 0x46546c67);
  u32(4, 2);
  u32(8, out.length);
  u32(12, head.length);
  u32(16, 0x4e4f534a);
  out.set(head, 20);
  u32(20 + head.length, size);
  u32(24 + head.length, 0x004e4942);
  let offset = 28 + head.length;
  for (const b of blocks) {
    out.set(b, offset);
    offset += b.length;
  }
  return out;
}
