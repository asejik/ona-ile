/**
 * Static world meshes: ground, roads, buildings, kiosks, trees and roundabout islands.
 * Ported from prototype v0.1. Everything is merged into a few large meshes to keep draw calls low.
 */
import * as THREE from 'three';
import { offsetPolygon, type Island, type Kiosk, type Tree } from '../world/props';
import { KIOSK_COLOURS, TREE_GREENS } from '../world/props';
import type { RoadNetwork } from '../world/roads';
import type { Terrain } from '../world/terrain';
import { densify, lineDist, offsetLine, PARAPET as BRIDGE_PARAPET, type Bridge } from '../world/rivers';
import { FLY_DECK, FLY_LOW, PILLAR_HALF, type Flyovers } from '../world/flyovers';
import { KERB_H, KERB_W, MEDIAN_H, MEDIAN_W, type KerbPiece } from '../world/kerbs';
import { COVER_RANGE, coverTintBytes } from '../world/cover';
import {
  CANOPY_FASCIA,
  CANOPY_H,
  boxCorners,
  canopyParts,
  churchTower,
  mosqueParts,
  prism,
  prismParts,
  stallParts,
} from '../world/landmarks';
import { PO_RECESS, depthBehind, postOfficeParts } from '../world/postoffice';
import { securityPostParts } from '../world/securitypost';
import { fitRect, pitchedRoof, roofKind } from '../world/roofs';
import { subtractAll } from '../world/polygons';
import { isSunk } from '../world/underpass';
import { TileBatch } from './batch';
import { junctionCorners } from './corners';
import { drape } from './drape';
import type { CoverPatch, TerrainPatch, Zone, ZoneArea, ZoneCover, ZoneGrid } from '../world/zone';

type Pt = readonly [number, number];
interface Buffers {
  p: number[];
  c: number[];
}

const col = (hex: string) => new THREE.Color(hex);
const UP = new THREE.Vector3(0, 1, 0);
/** A straight road piece may stray this far (metres) from the ground under it before it is split. */
const ROAD_FIT = 0.01;
/** Junction corners lie just under the asphalt of the roads they join (metres). */
const CORNER_LIFT = 0.036;
/** The main roads' asphalt stands this far above the ground (metres). */
const ROAD_SURFACE = 0.052;
/** Roads this wide or wider (tertiary and up) have open concrete drains along both sides. */
const GUTTER_ROAD_W = 8;

/**
 * Splits road segments where the ground bends under them, so the road follows the hills without cutting
 * every segment into small pieces (which would blow the triangle budget). Flat stretches stay whole.
 */
function followGround(pts: Pt[], terrain: Terrain, level = 0): Pt[] {
  if (!terrain.grid || pts.length < 2) return pts;
  const h = (p: Pt) => terrain.heightAt(p[0], p[1], level);
  const out: Pt[] = [pts[0]!];
  const split = (a: Pt, b: Pt, depth: number) => {
    const ha = h(a);
    const hb = h(b);
    let err = 0;
    for (const k of [0.25, 0.5, 0.75]) {
      const p: Pt = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      err = Math.max(err, Math.abs(h(p) - (ha + (hb - ha) * k)));
    }
    if (err > ROAD_FIT && depth < 6 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 2) {
      const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      split(a, m, depth + 1);
      split(m, b, depth + 1);
    } else out.push(b);
  };
  for (let i = 1; i < pts.length; i++) split(pts[i - 1]!, pts[i]!, 0);
  return out;
}

function meshFrom(t: Buffers, material: THREE.Material, upNormals = false): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(t.p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(t.c, 3));
  if (upNormals) {
    const n = new Float32Array(t.p.length);
    for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  } else g.computeVertexNormals();
  g.computeBoundingSphere();
  return new THREE.Mesh(g, material);
}

/**
 * Greens the ground under grass, bush and trees and lightens bare earth (B2c): a small texture of tints over
 * the land-cover grid, sampled at each fragment's world position and multiplied into the ground colour.
 */
function tintByCover(material: THREE.MeshLambertMaterial, grid: ZoneGrid, patch: CoverPatch): void {
  // The patch as a small grid of its own; it reaches past the tile's ground, so the blur at the edge matches.
  const cover: ZoneCover = {
    ...grid,
    x0: grid.x0 + patch.i * grid.step,
    y0: grid.y0 + patch.j * grid.step,
    cols: patch.w,
    rows: patch.c.length / patch.w,
    c: patch.c,
  };
  const tex = new THREE.DataTexture(coverTintBytes(cover), cover.cols, cover.rows);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  material.userData.cover = tex;
  // u, v across the grid: cell centres land on texel centres, first row south at v = 0.
  const box = new THREE.Vector4(
    cover.x0,
    cover.y0,
    1 / (cover.cols * cover.step),
    1 / (cover.rows * cover.step),
  );
  material.onBeforeCompile = (shader) => {
    shader.uniforms.coverMap = { value: tex };
    shader.uniforms.coverBox = { value: box };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 coverBox;\nvarying vec2 vCoverUv;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 coverWorld = modelMatrix * vec4(transformed, 1.0);
        vCoverUv = vec2((coverWorld.x - coverBox.x) * coverBox.z, (-coverWorld.z - coverBox.y) * coverBox.w);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D coverMap;\nvarying vec2 vCoverUv;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        diffuseColor.rgb *= texture(coverMap, vCoverUv).rgb * ${COVER_RANGE.toFixed(1)};`,
      );
  };
}

/** Red laterite earth with dusty grass patches: one repeating canvas texture, shared by every ground tile. */
export function groundTexture(rand: () => number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#B57A51';
  g.fillRect(0, 0, 256, 256);
  const tones = ['#A96B45', '#C48C60', '#9C6440', '#BB8657', '#8C7D47', '#7D8A4C', '#C99A6A'];
  for (let i = 0; i < 1600; i++) {
    g.globalAlpha = 0.18 + rand() * 0.25;
    g.fillStyle = tones[Math.floor(rand() * tones.length)]!;
    g.beginPath();
    g.arc(rand() * 256, rand() * 256, 1 + rand() * 7, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // Shared: a tile's mesh is disposed without it.
  tex.userData.shared = true;
  return tex;
}

/**
 * Map C2a: the ground of tile (col, row): the height-grid cells it owns (those whose south-west corner lies
 * in it), each split along the diagonal Terrain.heightAt uses, tinted by the tile's land cover. Heights and
 * normals come from the tile's own patch, which holds one ring more, so tiles meet without a seam. GERI-1:
 * `holes` are the openings for an underpass's cutting; the triangles they reach into are cut to fit round them.
 */
export function buildGroundTile(
  grid: ZoneGrid | null,
  heights: TerrainPatch | undefined,
  cover: { grid: ZoneGrid; patch: CoverPatch } | null,
  tex: THREE.Texture,
  col: number,
  row: number,
  size: number,
  holes: readonly (readonly Pt[])[] = [],
): THREE.Mesh | null {
  const material = new THREE.MeshLambertMaterial({ map: tex });
  if (!grid || !heights) {
    // A flat zone: one square at height 0.
    const [x0, y0, x1, y1] = [col * size, row * size, (col + 1) * size, (row + 1) * size];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([x0, 0, -y0, x1, 0, -y0, x1, 0, -y1, x0, 0, -y1], 3),
    );
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    geo.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v / 34),
        2,
      ),
    );
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.computeBoundingSphere();
    const plane = new THREE.Mesh(geo, material);
    plane.receiveShadow = true;
    return plane;
  }
  const cells = (lo: number, n: number, c: number) => [
    Math.max(0, Math.ceil((c * size - lo) / grid.step)),
    Math.min(n - 1, Math.ceil(((c + 1) * size - lo) / grid.step)),
  ];
  const [ia, ib] = cells(grid.x0, grid.cols, col) as [number, number];
  const [ja, jb] = cells(grid.y0, grid.rows, row) as [number, number];
  if (ia >= ib || ja >= jb) return null;
  if (cover) tintByCover(material, cover.grid, cover.patch);
  const ph = heights.h.length / heights.w;
  const H = (i: number, j: number) => {
    const pi = Math.min(heights.w - 1, Math.max(0, i - heights.i));
    const pj = Math.min(ph - 1, Math.max(0, j - heights.j));
    return heights.h[pj * heights.w + pi]!;
  };
  const w0 = ib - ia + 1;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = ja; j <= jb; j++) {
    for (let i = ia; i <= ib; i++) {
      const x = grid.x0 + i * grid.step;
      const y = grid.y0 + j * grid.step;
      pos.push(x, H(i, j), -y);
      // Normals across the tile's edge too, so tiles meet without a lighting seam. Three.js z is -y.
      const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * grid.step);
      const dy = (H(i, j + 1) - H(i, j - 1)) / (2 * grid.step);
      const l = Math.hypot(dx, dy, 1);
      nor.push(-dx / l, 1 / l, dy / l);
      uv.push(x / 34, y / 34);
    }
  }
  /** The triangle, or what the holes leave of it: new corners lie on it, so the ground keeps its shape. */
  const cutTriangle = (t: readonly [number, number, number]) => {
    const [p, q, r] = t.map((k): Pt => [pos[3 * k]!, -pos[3 * k + 2]!]) as [Pt, Pt, Pt];
    const whole = [p, q, r];
    const pieces = subtractAll(whole, holes);
    if (pieces.length === 1 && pieces[0] === whole) return void idx.push(...t);
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
    for (const piece of pieces) {
      const first = pos.length / 3;
      for (const [x, y] of piece) {
        const v = ((x - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (y - p[1])) / area;
        const w = ((q[0] - p[0]) * (y - p[1]) - (x - p[0]) * (q[1] - p[1])) / area;
        const mix = (list: number[], k: number) =>
          list[3 * t[0] + k]! * (1 - v - w) + list[3 * t[1] + k]! * v + list[3 * t[2] + k]! * w;
        const n = [mix(nor, 0), mix(nor, 1), mix(nor, 2)] as const;
        pos.push(x, mix(pos, 1), -y);
        nor.push(...n);
        uv.push(x / 34, y / 34);
      }
      for (let k = 2; k < piece.length; k++) idx.push(first, first + k - 1, first + k);
    }
  };
  for (let j = 0; j < jb - ja; j++) {
    for (let i = 0; i < ib - ia; i++) {
      const a = j * w0 + i;
      const b = a + 1;
      const c2 = a + w0;
      const d = c2 + 1;
      // Counter-clockwise seen from above (world y north is Three.js -z).
      for (const t of [
        [a, b, d],
        [a, d, c2],
      ] as const)
        if (holes.length) cutTriangle(t);
        else idx.push(...t);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Road layers, bottom to top, each with its height above the ground (metres). They lie exactly on the ground
 * (see drape), so these heights alone keep them in order: pulling them towards the camera instead would draw
 * them over the kerbs, medians and wheels standing on them, more so the further away.
 */
const ROAD_LAYERS = [
  ['sh', 0.01],
  ['gc', 0.02],
  ['gd', 0.03],
  ['mn', 0.043],
  ['mj', ROAD_SURFACE],
  ['da', 0.065],
] as const;
type RoadLayer = (typeof ROAD_LAYERS)[number][0];

/** Map C2a: the six road layers, each one batch over every tile (so one draw call a layer). */
export interface RoadLayers {
  objects: THREE.Object3D[];
  set(key: string, tile: Record<RoadLayer, Buffers>): void;
  remove(key: string): void;
}

export function createRoadLayers(): RoadLayers {
  const batches = ROAD_LAYERS.map(
    ([k]) =>
      [
        k,
        new TileBatch(
          new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
          1 << 15,
          `roads-${k}`,
        ),
      ] as const,
  );
  return {
    objects: batches.map(([, b]) => b.mesh),
    set(key, tile) {
      for (const [k, b] of batches) b.set(key, geometryFrom(tile[k]));
    },
    remove(key) {
      for (const [, b] of batches) b.remove(key);
    },
  };
}

function geometryFrom(t: Buffers): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(t.p, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(t.c, 3));
  const n = new Float32Array(t.p.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

/** A polyline with a point added wherever it crosses a tile edge, so each piece lies in one tile. */
export function splitAtTiles(pts: readonly Pt[], size: number): Pt[] {
  const out: Pt[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    const ts: number[] = [];
    for (const [a, b] of [
      [ax, bx],
      [ay, by],
    ] as const) {
      if (a === b) continue;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let e = Math.floor(lo / size) + 1; e * size < hi; e++) ts.push((e * size - a) / (b - a));
    }
    ts.sort((p, q) => p - q);
    for (const t of ts) if (t > 1e-9 && t < 1 - 1e-9) out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    out.push([bx, by]);
  }
  return out;
}

/** Which roads have a piece in each tile, and which road nodes lie in it: worked out once, from the graph. */
export function roadsByTile(
  zone: Zone,
  size: number,
): { roads: Map<string, number[]>; nodes: Map<string, number[]> } {
  const roads = new Map<string, number[]>();
  const nodes = new Map<string, number[]>();
  const add = <T>(m: Map<string, T[]>, k: string, v: T) => {
    const list = m.get(k);
    if (!list) m.set(k, [v]);
    else if (list[list.length - 1] !== v) list.push(v);
  };
  zone.roads.forEach((r, ri) => {
    // Most roads lie inside one tile (C3b).
    const [fx, fy] = zone.nodes[r.p[0]!]!;
    const c = Math.floor(fx / size);
    const t = Math.floor(fy / size);
    const whole = r.p.every((i) => {
      const [x, y] = zone.nodes[i]!;
      return x > c * size && x < (c + 1) * size && y > t * size && y < (t + 1) * size;
    });
    if (whole) {
      if (r.p.length > 1) add(roads, `${c},${t}`, ri);
      return;
    }
    const pts = splitAtTiles(
      r.p.map((i) => zone.nodes[i]!),
      size,
    );
    const seen = new Set<string>();
    for (let i = 1; i < pts.length; i++) {
      const k = `${Math.floor((pts[i - 1]![0] + pts[i]![0]) / 2 / size)},${Math.floor((pts[i - 1]![1] + pts[i]![1]) / 2 / size)}`;
      if (!seen.has(k)) {
        seen.add(k);
        add(roads, k, ri);
      }
    }
  });
  zone.nodes.forEach(([x, y], i) => add(nodes, `${Math.floor(x / size)},${Math.floor(y / size)}`, i));
  return { roads, nodes };
}

/** Side roads turn the main roads' darker asphalt colour over this distance (metres) from where they meet. */
const BLEND_FROM = 25;
const BLEND_TO = 55;
/** Roads this wide or wider are main roads: dark asphalt and centre dashes. */
const MAJOR_W = 10;
/** Edges of two roads closer than this (metres) have asphalt between them, not a sliver of earth. */
const SEAM = 2.6;

/** How far each road node is from a main road along the side roads, up to BLEND_TO: worked out once. */
const majorDistances = new WeakMap<RoadNetwork, Float32Array>();
function toMajor(roads: RoadNetwork): Float32Array {
  let dist = majorDistances.get(roads);
  if (dist) return dist;
  dist = new Float32Array(roads.adjacency.length).fill(Infinity);
  let front: number[] = [];
  roads.adjacency.forEach((edges, i) => {
    if (!edges.some((e) => e.w >= MAJOR_W)) return;
    dist![i] = 0;
    front.push(i);
  });
  while (front.length) {
    const next: number[] = [];
    for (const i of front) {
      for (const e of roads.adjacency[i]!) {
        const d = dist[i]! + e.len;
        if (d < dist[e.to]! && d < BLEND_TO) {
          dist[e.to] = d;
          next.push(e.to);
        }
      }
    }
    front = next;
  }
  majorDistances.set(roads, dist);
  return dist;
}

/**
 * Map C2a: the road ribbons of tile (col, row), in layers: dusty shoulders, open concrete gutters along main
 * roads, minor and major asphalt, white centre dashes on major roads. Each road is laid out whole (so the
 * corners and dashes match the tiles next door), cut where it crosses a tile edge, and only the pieces in this
 * tile are kept. Junction discs belong to the tile of their node.
 */
export function buildRoadTile(
  zone: Zone,
  roads: RoadNetwork,
  terrain: Terrain,
  tileCol: number,
  tileRow: number,
  size: number,
  roadIds: readonly number[],
  nodeIds: readonly number[],
): Record<RoadLayer, Buffers> {
  const layers = Object.fromEntries(ROAD_LAYERS.map(([k]) => [k, { p: [], c: [] }])) as unknown as Record<
    RoadLayer,
    Buffers
  >;
  const height = Object.fromEntries(ROAD_LAYERS) as Record<RoadLayer, number>;
  const cMaj = col('#4B4845');
  const cMin = col('#6A625A');
  const cSh = col('#A87D58');
  const cDa = col('#EFE7D3');
  const cGutter = col('#A29D94');
  const cDrain = col('#4A4641');
  type Paint = THREE.Color | ((p: Pt) => THREE.Color);
  // Every shape lies on the ground at its layer's height, so the roads follow the hills (R3b: a flyover's road
  // is on its deck, a level up).
  let level: 0 | 1 = 0;
  // A ground road stays on the ground where a ramp's foot overlaps it: climbing onto the foot at its edge, it
  // would stick out of the road beside it.
  const surface = (p: Pt) => (level ? terrain.heightAt(p[0], p[1], 1) : terrain.underFlyover(p[0], p[1]));
  // GERI-1: a ground road stops at the edge of an underpass's cutting, unless it crosses on a bridge; the earth
  // beside it stops there too.
  const [bx, by] = [tileCol * size, tileRow * size];
  const holes = terrain.underpasses?.holesIn(bx - 30, by - 30, bx + size + 30, by + size + 30) ?? [];
  const bridged = new Set(terrain.underpasses?.crossings.map((c) => c.road));
  let over = false;
  const shape = (k: RoadLayer, c: Paint, outline: readonly Pt[], y = height[k]) => {
    // Counter-clockwise, so it faces up: a face seen from behind is lit from below, and black.
    const poly = turn(outline) < 0 ? [...outline].reverse() : outline;
    if (level || !holes.length || (over && k !== 'sh')) return lay(k, c, poly, y);
    for (const piece of subtractAll(poly, holes)) lay(k, c, piece, y);
  };
  const lay = (k: RoadLayer, c: Paint, poly: readonly Pt[], y: number) => {
    const t = layers[k];
    drape(poly, terrain.grid, (piece) => {
      const top = piece.map((q) => y + surface(q));
      const paint = piece.map((q) => (typeof c === 'function' ? c(q) : c));
      for (let i = 2; i < piece.length; i++) {
        for (const v of [0, i - 1, i]) {
          t.p.push(piece[v]![0], top[v]!, -piece[v]![1]);
          t.c.push(paint[v]!.r, paint[v]!.g, paint[v]!.b);
        }
      }
    });
  };
  const inTile = (a: Pt, b: Pt) =>
    Math.floor((a[0] + b[0]) / 2 / size) === tileCol && Math.floor((a[1] + b[1]) / 2 / size) === tileRow;
  /** The way across the road at each point (left is positive), mitred at the bends. */
  const across = (pts: Pt[], first?: Pt, last?: Pt): Pt[] => {
    const n = pts.length;
    return pts.map((p, i) => {
      const before = i > 0 ? pts[i - 1] : first;
      const after = i < n - 1 ? pts[i + 1] : last;
      let nx = 0;
      let ny = 0;
      let ax = 0;
      let ay = 0;
      for (const [a, b] of [
        [before, p],
        [p, after],
      ]) {
        if (!a || !b) continue;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        ax = -(b[1] - a[1]) / l;
        ay = (b[0] - a[0]) / l;
        nx += ax;
        ny += ay;
      }
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      const m = before && after ? 1 / Math.max(0.55, ax * nx + ay * ny) : 1;
      return [nx * m, ny * m];
    });
  };
  /** A band from offset `lo` to `hi` across the centre line, along the pieces in this tile that `keep` allows. */
  const ribbon = (
    k: RoadLayer,
    pts: Pt[],
    way: Pt[],
    own: boolean[],
    lo: number,
    hi: number,
    c: (i: number) => Paint,
    keep?: boolean[],
  ) => {
    const at = (i: number, o: number): Pt => [pts[i]![0] + way[i]![0] * o, pts[i]![1] + way[i]![1] * o];
    for (let i = 0; i < pts.length - 1; i++) {
      if (!own[i] || (keep && !keep[i])) continue;
      const [a, b, d, e] = [at(i, lo), at(i + 1, lo), at(i + 1, hi), at(i, hi)];
      const turns = [turn([a, b, d]), turn([b, d, e]), turn([d, e, a]), turn([e, a, b])];
      if (turns.every((v) => v >= 0) || turns.every((v) => v <= 0)) shape(k, c(i), [a, b, d, e]);
      else {
        shape(k, c(i), [a, b, d]);
        shape(k, c(i), [a, d, e]);
      }
    }
  };
  const disc = (k: RoadLayer, x: number, y: number, r: number, c: THREE.Color) => {
    const edge = Array.from({ length: 16 }, (_, i): Pt => {
      const a = (i / 16) * Math.PI * 2;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    });
    shape(k, c, edge);
  };
  const dashes = (pts: Pt[], own: boolean[]) => {
    let acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[i + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 0.2) continue;
      if (own[i]) {
        const ux = dx / len;
        const uy = dy / len;
        const nx = -uy * 0.12;
        const ny = ux * 0.12;
        for (let s = (7 - (acc % 7)) % 7; s + 3 <= len; s += 7) {
          shape('da', cDa, [
            [ax + ux * s + nx, ay + uy * s + ny],
            [ax + ux * s - nx, ay + uy * s - ny],
            [ax + ux * (s + 3) - nx, ay + uy * (s + 3) - ny],
            [ax + ux * (s + 3) + nx, ay + uy * (s + 3) + ny],
          ]);
        }
      }
      acc += len;
    }
  };
  const near = toMajor(roads);
  const lifted = (p: Pt) => Math.abs(terrain.heightAt(p[0], p[1], 1) - terrain.underFlyover(p[0], p[1]));
  const asphalt = (d: number): THREE.Color =>
    cMaj.clone().lerp(cMin, Math.min(1, Math.max(0, (d - BLEND_FROM) / (BLEND_TO - BLEND_FROM))));
  /** The next point along, where the road carries straight on as another road, so the two join without a notch. */
  const beyond = (node: number, from: number): Pt | undefined => {
    const edges = roads.adjacency[node]!;
    const on = edges.length === 2 ? edges.find((e) => e.to !== from) : undefined;
    return on && zone.nodes[on.to];
  };
  for (const ri of roadIds) {
    const r = zone.roads[ri]!;
    level = r.rise ? 1 : 0;
    over = bridged.has(ri);
    const major = r.w >= MAJOR_W;
    // Pieces in this tile, with how far each point is from a main road; the rest only shape the corners.
    const pts: Pt[] = [zone.nodes[r.p[0]!]!];
    const own: boolean[] = [];
    const far: number[] = [near[r.p[0]!]!];
    for (let i = 1; i < r.p.length; i++) {
      const a = zone.nodes[r.p[i - 1]!]!;
      const b = zone.nodes[r.p[i]!]!;
      const [da, db] = [near[r.p[i - 1]!]!, near[r.p[i]!]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const cutAt = splitAtTiles([a, b], size);
      for (let j = 1; j < cutAt.length; j++) {
        const mine = inTile(cutAt[j - 1]!, cutAt[j]!);
        let piece: Pt[] = [cutAt[j - 1]!, cutAt[j]!];
        if (mine && !major && Math.min(da, db) < BLEND_TO) piece = steps(piece[0]!, piece[1]!, 12);
        if (mine && (level || onBridge(piece, terrain))) piece = followGround(piece, terrain, level);
        for (const p of piece.slice(1)) {
          const s = Math.hypot(p[0] - a[0], p[1] - a[1]);
          pts.push(p);
          own.push(mine);
          far.push(Math.min(da + s, db + len - s));
        }
      }
    }
    const n = pts.length;
    // R2: a closed road (a roundabout's ring) is mitred where its ends meet too, so the seam leaves no notch.
    const closed = n > 3 && r.p[0] === r.p[r.p.length - 1];
    const first = closed ? pts[n - 2] : beyond(r.p[0]!, r.p[1]!);
    const last = closed ? pts[1] : beyond(r.p[r.p.length - 1]!, r.p[r.p.length - 2]!);
    const way = across(pts, first, last);
    const hw = r.w / 2;
    const paint = (i: number): Paint => {
      if (major) return cMaj;
      if (Math.min(far[i]!, far[i + 1]!) >= BLEND_TO) return cMin;
      const [a, b] = [pts[i]!, pts[i + 1]!];
      const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
      const l2 = ex * ex + ey * ey || 1;
      const [fa, fb] = [Math.min(far[i]!, BLEND_TO), Math.min(far[i + 1]!, BLEND_TO)];
      return (p) => {
        const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2));
        return asphalt(fa + (fb - fa) * t);
      };
    };
    const asphaltLayer = major ? 'mj' : 'mn';
    // No dusty shoulders on a deck or its ramps: they would lie over the road beside the ramp.
    const down = pts.map((p) => !level || lifted(p) < 0.02);
    ribbon(
      'sh',
      pts,
      way,
      own.map((mine, i) => mine && down[i]! && down[i + 1]!),
      -hw - 1.3,
      hw + 1.3,
      () => cSh,
    );
    ribbon(asphaltLayer, pts, way, own, -hw, hw, paint);
    if (major && !r.rb) dashes(pts, own);
    if (r.w < GUTTER_ROAD_W && !(far.some((d) => d < BLEND_TO) && r.w > 7)) continue;
    // The edges, looked at every 2 m: what lies just beyond them?
    const fine: Pt[] = [pts[0]!];
    const fineOwn: boolean[] = [];
    const from: number[] = [];
    for (let i = 1; i < n; i++) {
      const piece = own[i - 1] ? steps(pts[i - 1]!, pts[i]!, 2) : [pts[i - 1]!, pts[i]!];
      for (const p of piece.slice(1)) {
        fine.push(p);
        fineOwn.push(own[i - 1]!);
        from.push(i - 1);
      }
    }
    const fineWay = across(fine, first, last);
    const both = (a: boolean, b: boolean) => a && b;
    /** A band along the stretches of the edge that `keep` allows, in pieces as long as the road's own. */
    const strip = (
      k: RoadLayer,
      lo: number,
      hi: number,
      ok: boolean[],
      keep: (a: boolean, b: boolean) => boolean,
      c: (i: number) => Paint,
    ) => {
      const on = (i: number) => fineOwn[i]! && keep(ok[i]!, ok[i + 1]!);
      for (let i = 0; i < fineOwn.length; i++) {
        if (!on(i)) continue;
        let j = i;
        while (j + 1 < fineOwn.length && from[j + 1] === from[i] && on(j + 1)) j++;
        ribbon(k, [fine[i]!, fine[j + 1]!], [fineWay[i]!, fineWay[j + 1]!], [true], lo, hi, () =>
          c(from[i]!),
        );
        i = j;
      }
    };
    for (const s of [1, -1]) {
      const at = (i: number, off: number) => {
        const [p, q] = [fine[i]!, fineWay[i]!];
        // Low on a ramp, the roads on the ground beside it count too.
        const on = level && lifted(p) < FLY_LOW ? undefined : level;
        return roads.nearest(p[0] + q[0] * off * s, p[1] + q[1] * off * s, on);
      };
      // Another road running just alongside: asphalt up to it, so no sliver of earth is left between them.
      // Not from a road that has sunk (GERI-1): the cutting's edge is between them.
      const sunk = isSunk(r);
      const seam = fine.map((p, i) => {
        if (sunk && lifted(p) >= 0.02) return false;
        const hit = at(i, hw + SEAM / 2);
        if (hit.dist >= SEAM / 2 - 0.05) return false;
        const g = roads.segments[hit.seg]!;
        const [ex, ey] = [g.bx - g.ax, g.by - g.ay];
        const [nx, ny] = fineWay[i]!;
        return Math.abs(ex * nx + ey * ny) < 0.17 * Math.hypot(ex, ey) * Math.hypot(nx, ny);
      });
      strip(asphaltLayer, s * hw, s * (hw + SEAM / 2 + 0.1), seam, both, paint);
      // Open concrete drains line both sides of the main roads, where there is open ground for them: not across
      // or into another road, nor in the narrow end between two, nor up on a deck.
      if (r.w < GUTTER_ROAD_W || r.rb) continue;
      const room = fine.map(
        (p, i) => at(i, hw + 0.5).dist > 0.42 && at(i, hw + 2.5).dist > 2.2 && (!level || lifted(p) < 0.02),
      );
      strip('gc', s * (hw + 0.05), s * (hw + 1.0), room, both, () => cGutter);
      strip('gd', s * (hw + 0.25), s * (hw + 0.8), room, both, () => cDrain);
    }
  }
  level = 0;
  const crossed = new Set([...bridged].flatMap((ri) => zone.roads[ri]!.p));
  for (const i of nodeIds) {
    const [x, y] = zone.nodes[i]!;
    const w = roads.nodeWidth[i]!;
    if (w <= 0 || roads.adjacency[i]!.length === 2) continue;
    const major = w >= MAJOR_W;
    over = crossed.has(i);
    disc('sh', x, y, w / 2 + 1.3, cSh);
    disc(major ? 'mj' : 'mn', x, y, w / 2, major ? cMaj : asphalt(near[i]!));
    over = false;
    for (const outline of junctionCorners(roads, zone.nodes, i)) {
      const contour = outline.map(([u, v]) => new THREE.Vector2(u, v));
      for (const t of THREE.ShapeUtils.triangulateShape(contour, []))
        shape(
          'mn',
          (p) => asphalt(near[i]! + Math.hypot(p[0] - x, p[1] - y)),
          t.map((k) => outline[k]!),
          CORNER_LIFT,
        );
    }
  }
  return layers;
}

/** Twice the signed area of a polygon: positive when it runs counter-clockwise. */
function turn(poly: readonly Pt[]): number {
  let area = 0;
  poly.forEach(([x, y], i) => {
    const [u, v] = poly[(i + 1) % poly.length]!;
    area += (x - poly[0]![0]) * (v - poly[0]![1]) - (u - poly[0]![0]) * (y - poly[0]![1]);
  });
  return area;
}

/**
 * The top of a stretch of deck, just under the road on it. It bends where the ground grid does, as the road
 * does (see drape): laid as flat panels, the concrete would show through the asphalt on a slope.
 */
export function slabTop(
  pos: number[],
  col: number[],
  paint: THREE.Color,
  outline: readonly Pt[],
  terrain: Terrain,
  height: (p: Pt) => number,
): void {
  drape(outline, terrain.grid, (piece) => {
    const top = piece.map((p) => height([p[0], p[1]]) - 0.01);
    for (let i = 2; i < piece.length; i++) {
      for (const v of [0, i - 1, i]) {
        pos.push(piece[v]![0], top[v]!, -piece[v]![1]);
        col.push(paint.r, paint.g, paint.b);
      }
    }
  });
}

/** A straight line as points at most `step` metres apart. */
function steps(a: Pt, b: Pt, step: number): Pt[] {
  return densify(
    [
      [a[0], a[1]],
      [b[0], b[1]],
    ],
    step,
  );
}

/** True when any of a line stands on a bridge's deck rather than the ground. */
function onBridge([a, b]: readonly Pt[], terrain: Terrain): boolean {
  return steps(a!, b!, 4).some(([x, y]) => terrain.heightAt(x, y) - terrain.groundAt(x, y) > 0.005);
}

/** Wall paint seen around Ilorin, with how often each turns up: cream and off-white are the most common. */
const PAINTS: [string, number][] = [
  ['#EADCC0', 4], // cream
  ['#F0EBE0', 3], // off-white
  ['#E9D39B', 2], // pale yellow
  ['#E8B898', 1], // peach
  ['#B9C7A3', 1], // pale green
  ['#A9C6D6', 1], // sky blue
  ['#E3B3A1', 1], // pink
  ['#CF9A5C', 1], // ochre
  ['#B5B0A6', 2], // bare cement block
];
/** Corrugated roof sheets: rusted, weathered zinc, and coloured long-span aluminium. */
const SHEETS: [string, number][] = [
  ['#8A5236', 3], // rust
  ['#74452F', 2], // dark rust
  ['#A0643F', 2], // light rust
  ['#9AA0A4', 2], // zinc
  ['#858B90', 2], // old zinc
  ['#9E3B32', 2], // long-span red
  ['#3E5F8A', 1], // long-span blue
  ['#4F7A4A', 1], // long-span green
  ['#6E2E2E', 1], // long-span maroon
];
/** Flat concrete roofs. */
const CONCRETE: [string, number][] = [
  ['#B7AEA0', 1],
  ['#A9A39A', 1],
  ['#C2BBAE', 1],
];
/** Shop signboards: plain colour bands (no text, no brands). */
const SIGNS: [string, number][] = [
  ['#C8372D', 2],
  ['#2F6DB5', 2],
  ['#E0B12E', 2],
  ['#2E8A57', 2],
  ['#F2EFE6', 1],
  ['#7A3E9D', 1],
  ['#E07A2E', 1],
];
/** Compound walls: plastered and painted, or bare block. */
const COMPOUND: [string, number][] = [
  ['#D9D2C3', 2],
  ['#C9C2B4', 2],
  ['#E6DCC6', 2],
  ['#B8B2A6', 2],
  ['#D8C7A6', 1],
];
/** Metal compound gates: black, blue, green, maroon and grey paint. */
const GATES: [string, number][] = [
  ['#2B2D30', 3],
  ['#2F4F7A', 2],
  ['#3D6B45', 2],
  ['#6B2B2B', 1],
  ['#8A8F94', 1],
];
/** Plastic water tanks on flat roofs. */
const TANKS: [string, number][] = [
  ['#2B2D30', 3],
  ['#2F5D8C', 1],
];
/** Mosques: white walls, green dome and minaret cap, gold finials. */
const MOSQUE_WALL = col('#F2EEE4');
const MOSQUE_GREEN = col('#3E8A5C');
const GOLD = col('#C9A64A');
/** Churches: pale walls and a white cross. */
const CHURCH_WALL = col('#EFE9DA');
const CROSS = col('#F7F4EC');
/** The General Post Office, from the photograph: stained cream concrete, dark letters, louvred glass. */
const POST_OFFICE = {
  frame: col('#DEC69F'),
  wall: col('#CFB58C'),
  glass: col('#50575C'),
  bars: col('#A89C86'),
  dark: col('#2A2724'),
  letters: col('#33291F'),
  roof: col('#8C8A84'),
  eaves: col('#D8D0C0'),
  aircon: col('#D9D6CF'),
  pole: col('#8E8B85'),
  flagGreen: col('#1E7A46'),
  flagWhite: col('#F7F4EC'),
  mast: col('#B9BDC1'),
};
/** The security post at Geri-Alimi (GERI-1): invented colours, no service's. */
const SECURITY_POST = {
  wall: col('#EFE6D2'),
  band: col('#2F6B5E'),
  roof: col('#A29D94'),
  glass: col('#50575C'),
  frame: col('#F7F4EC'),
  door: col('#2F6B5E'),
  board: col('#22344F'),
  letters: col('#F7F4EC'),
  metal: col('#B9BDC1'),
  transformer: col('#7E8A86'),
  generator: col('#E0B92F'),
  dark: col('#2A2724'),
};
/** Filling-station canopy bands: invented colours, no brand's. */
const FASCIAS: [string, number][] = [
  ['#1F8A8A', 1],
  ['#6B4FA0', 1],
  ['#2F6DB5', 1],
];
const CANOPY_POST = col('#D9D6CF');
const CANOPY_SOFFIT = col('#E8E6E0');
const CANOPY_TOP = col('#B9B4AA');
const ISLAND = col('#A9A39A');
/** Market stalls: sheets and tarpaulins over wooden tables piled with goods. */
const STALL_ROOFS: [string, number][] = [
  ['#8A5236', 2],
  ['#9AA0A4', 2],
  ['#2F6DB5', 1],
  ['#3D7A4A', 1],
  ['#B5402F', 1],
];
const STALL_WOOD = col('#7E5F3F');
const STALL_POST = col('#5A4A3A');
const GOODS: [string, number][] = [
  ['#C8372D', 2], // tomatoes and peppers
  ['#E0B12E', 2], // garri and grain
  ['#7A5A3A', 1], // yams
  ['#3D7A4A', 1], // vegetables
  ['#2F6DB5', 1], // cloth
  ['#E07A2E', 1], // oranges
];
/** Red laterite dust splashed up the foot of every wall. */
const DUST = col('#A8714B');

/** Metres between window bays along a wall. */
const BAY = 3.2;
/** A texture spot that is plain wall, for roofs, kiosks and narrow walls. */
const PLAIN_U = 0.05;
const PLAIN_V = 0.95;
/** Low wall standing above a flat roof's edge. */
const PARAPET = 0.5;
/** Compound walls: height and half thickness. */
const COMPOUND_H = 1.8;
const COMPOUND_HALF = 0.1;
/** Gates stand a little taller and proud of the wall they sit in. */
const GATE_H = 2.05;
const GATE_HALF = 0.14;
/** Shop fronts: rolling shutters up to this height, then a signboard. */
const SHUTTER_TOP = 2.45;
const SIGN_TOP = 3.0;
/** On a slope the shutters reach this far below the floor at most; under that the plinth shows. */
const SHOP_DROP = 1.2;
/** The window texture's window, in metres above its floor. */
const WINDOW: [number, number] = [1.0, 2.0];

/** Something's place as a whole number, so its look doesn't depend on which tile or list it came in. */
function spot(x: number, y: number): number {
  return Math.imul(Math.round(x * 4), 73856093) ^ Math.imul(Math.round(y * 4), 19349663);
}

/** A well-mixed hash, so neighbours don't fall into colour stripes. */
function hash(a: number, b = 0): number {
  let h = Math.imul(a + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x27d4eb2f, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

/** Picks from a weighted list with a hash. */
function pick(list: [string, number][], h: number): THREE.Color {
  const total = list.reduce((s, [, w]) => s + w, 0);
  let r = h % total;
  for (const [c, w] of list) {
    if (r < w) return col(c);
    r -= w;
  }
  return col(list[0]![0]);
}

/**
 * One storey of wall, one bay wide: plain wall with a window in the middle band, white so the vertex
 * colour tints it. Painting windows on (instead of building them from strips of wall) keeps each wall to
 * two triangles, which is what lets the real number of buildings fit the triangle budget.
 */
function windowTexture(floorH: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, 64, 64);
  // The canvas runs top down, the storey bottom up.
  g.fillStyle = '#5E636B';
  const [low, high] = WINDOW;
  g.fillRect(14, Math.round((1 - high / floorH) * 64), 36, Math.round(((high - low) / floorH) * 64));
  return repeating(c);
}

/** Boards on banks and eateries: what they are, never whose (0 bank, 1 eatery, as in the zone's `shops`). */
const SHOP_WORDS = [
  { text: 'BANK', board: '#1F3A5F', ink: '#F7F4EC' },
  { text: 'FOOD IS READY', board: '#B5402F', ink: '#FFF6E4' },
];
/** Each word's board in the shop texture, in pixels. */
const WORD_W = 256;
const WORD_H = 64;
/** The board's height on the wall, in metres. */
const WORD_BOARD = 0.7;

/**
 * The bottom half is one shop bay: a rolling shutter between cement pillars, and a white band at the top for
 * signboards (tinted by vertex colour). The top half holds the word boards, side by side.
 */
function shopTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = WORD_W * SHOP_WORDS.length;
  c.height = WORD_H * 2;
  const g = c.getContext('2d')!;
  g.save();
  g.translate(0, WORD_H);
  g.scale(c.width / 64, 1);
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#CFC8BA';
  g.fillRect(0, 8, 64, 56);
  g.fillStyle = '#8E959C';
  g.fillRect(6, 10, 52, 54);
  g.fillStyle = '#737A82';
  for (let y = 12; y < 64; y += 3) g.fillRect(6, y, 52, 1);
  g.restore();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  SHOP_WORDS.forEach((w, i) => {
    g.fillStyle = w.board;
    g.fillRect(i * WORD_W, 0, WORD_W, WORD_H);
    g.fillStyle = w.ink;
    g.font = '800 46px "Baloo 2", sans-serif';
    // Shrink the text to the board, with a margin at each end.
    const fit = Math.min(1, (WORD_W - 24) / g.measureText(w.text).width);
    g.font = `800 ${Math.floor(46 * fit)}px "Baloo 2", sans-serif`;
    g.fillText(w.text, (i + 0.5) * WORD_W, WORD_H / 2 + 3);
  });
  const t = repeating(c);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function repeating(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

type Chunk = Buffers & { uv: number[] };

/**
 * A wall quad from a to b (world x, y) facing to the right of a -> b, which is outward for a
 * counter-clockwise footprint. Bottom corners take `low` colour, top corners `high`.
 */
function quad(
  t: Chunk,
  a: Pt,
  b: Pt,
  ya: [number, number],
  yb: [number, number],
  low: THREE.Color,
  high: THREE.Color,
  uv: [number, number, number, number, number?] | null,
): void {
  t.p.push(a[0], ya[0], -a[1], b[0], yb[0], -b[1], b[0], yb[1], -b[1]);
  t.p.push(a[0], ya[0], -a[1], b[0], yb[1], -b[1], a[0], ya[1], -a[1]);
  for (const c of [low, low, high, low, high, high]) t.c.push(c.r, c.g, c.b);
  if (uv) {
    // The bottom may slope with the ground: `v0b` is its texture height at b.
    const [u0, v0, u1, v1, v0b = v0] = uv;
    t.uv.push(u0, v0, u1, v0b, u1, v1, u0, v0, u1, v1, u0, v1);
  } else for (let k = 0; k < 6; k++) t.uv.push(PLAIN_U, PLAIN_V);
}

/** Horizontal polygon at height y, facing up (or down), in one colour. */
function cap(t: Chunk, p: number[], y: number, c: THREE.Color, down = false): void {
  const contour: THREE.Vector2[] = [];
  for (let i = 0; i < p.length; i += 2) contour.push(new THREE.Vector2(p[i]!, p[i + 1]!));
  let tris: number[][];
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    // A self-intersecting footprint: keep the walls, skip the roof.
    tris = [];
  }
  for (const tr of tris) {
    const A = contour[tr[0]!]!;
    let B = contour[tr[1]!]!;
    let C = contour[tr[2]!]!;
    if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0 !== down) [B, C] = [C, B];
    t.p.push(A.x, y, -A.y, B.x, y, -B.y, C.x, y, -C.y);
    for (let q = 0; q < 3; q++) {
      t.c.push(c.r, c.g, c.b);
      t.uv.push(PLAIN_U, PLAIN_V);
    }
  }
}

/** World triangles [x, y, z] (z up) into a chunk, lifted by `base`. */
function pushTris(t: Chunk, tris: number[], base: number, c: THREE.Color): void {
  for (let i = 0; i < tris.length; i += 3) {
    t.p.push(tris[i]!, tris[i + 2]! + base, -tris[i + 1]!);
    t.c.push(c.r, c.g, c.b);
    t.uv.push(PLAIN_U, PLAIN_V);
  }
}

/**
 * Footprints extruded by storey count with painted walls and windows, pitched sheet roofs on houses and
 * flat concrete roofs (some with a water tank) on the rest, shop fronts facing main roads, compound walls
 * with metal gates along the streets, and kiosks. Mosques get a dome and minaret, churches a tower and
 * cross; filling-station canopies and market stalls stand where the map shows them. Grouped into 170 m
 * chunks (shop fronts into 340 m chunks).
 */
/** The two building materials (painted windows, shop fronts): made once and shared by every tile. */
export interface BuildingMaterials {
  walls: THREE.MeshLambertMaterial;
  shops: THREE.MeshLambertMaterial;
}

export function buildingMaterials(floorH: number): BuildingMaterials {
  return {
    walls: new THREE.MeshLambertMaterial({ vertexColors: true, map: windowTexture(floorH) }),
    shops: new THREE.MeshLambertMaterial({ vertexColors: true, map: shopTexture() }),
  };
}

/**
 * Buildings, walls, gates, canopies, stalls and kiosks of one area (a tile), as meshes in chunks of `CH`
 * metres. Every look is seeded by where the thing stands, so a tile looks the same each time it loads.
 */
export function buildBuildings(
  zone: ZoneArea,
  floorH: number,
  kiosks: Kiosk[],
  terrain: Terrain,
  materials: BuildingMaterials,
  CH = 170,
): THREE.Mesh[] {
  const chunks = new Map<string, Chunk>();
  const shops = new Map<string, Chunk>();
  const chunk = (map: Map<string, Chunk>, size: number, x: number, y: number) => {
    const k = `${Math.floor(x / size)},${Math.floor(y / size)}`;
    let t = map.get(k);
    if (!t) map.set(k, (t = { p: [], c: [], uv: [] }));
    return t;
  };
  const ground = (x: number, y: number) => terrain.heightAt(x, y);
  const dusty = (c: THREE.Color, k: number) => c.clone().lerp(DUST, k);

  /**
   * Where the wall from a to b meets the ground: its bottom at each end, a little into the ground. Lower where
   * the ground dips between the two.
   */
  const footOf = (a: Pt, b: Pt): [number, number] => {
    const ga = ground(a[0], a[1]);
    const gb = ground(b[0], b[1]);
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5);
    let dip = 0;
    for (let k = 1; k < n; k++) {
      const t = k / n;
      dip = Math.max(dip, ga + (gb - ga) * t - ground(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    }
    return [ga - dip - 0.3, gb - dip - 0.3];
  };

  /**
   * Walls of a footprint from the ground up to `top`, windows painted on from the floor (`base`) up. Below the
   * floor, on a slope, is a plain plinth. `topV` pins the window pattern at the top instead, so a parapet stays
   * below the next storey's windows.
   */
  const walls = (
    t: Chunk,
    p: number[],
    base: number,
    top: number,
    wall: THREE.Color,
    windows: boolean,
    topV?: number,
  ) => {
    const n = p.length / 2;
    const low = dusty(wall, 0.3);
    const v1 = topV ?? (top - base) / floorH;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a: Pt = [p[2 * i]!, p[2 * i + 1]!];
      const b: Pt = [p[2 * j]!, p[2 * j + 1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = Math.max(1, Math.round(len / BAY));
      const [fa, fb] = footOf(a, b);
      if (!windows || len <= 2.6) {
        quad(t, a, b, [fa, top], [fb, top], low, wall, null);
        continue;
      }
      const v = (y: number) => v1 - (top - y) / floorH;
      // The pattern is plain for a little way below the floor, so a small drop needs no plinth of its own.
      const deep = v(Math.min(fa, fb) + 0.3) < WINDOW[1] / floorH - 1;
      const la = deep ? base : fa;
      const lb = deep ? base : fb;
      quad(t, a, b, [la, top], [lb, top], deep ? wall : low, wall, [0, v(la), u, v1, v(lb)]);
      if (deep) quad(t, a, b, [Math.min(fa, base), base], [Math.min(fb, base), base], low, low, null);
    }
  };
  /**
   * The ground floor's height: the highest ground round the footprint, so on a slope no side sinks into the
   * hill. The walls carry on down to the ground on the low side.
   */
  const baseOf = (p: number[]) => {
    let base = -Infinity;
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [ax, ay, bx, by] = [p[2 * i]!, p[2 * i + 1]!, p[2 * j]!, p[2 * j + 1]!];
      const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 5));
      for (let k = 0; k < parts; k++)
        base = Math.max(base, ground(ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts));
    }
    return base;
  };

  const worship = new Map(zone.worship);
  const models = new Map(zone.models);
  const words = new Map(zone.shops);
  zone.buildings.forEach((b, bi) => {
    const levels = b[0]!;
    const p = b.slice(1);
    const id = spot(p[0]!, p[1]!);
    const h = levels * floorH + 0.45 + ((id >>> 3) % 5) * 0.1;
    const seed = hash(id);
    const faith = worship.get(bi);
    const wall = faith === 0 ? MOSQUE_WALL : faith === 1 ? CHURCH_WALL : pick(PAINTS, seed);
    const base = baseOf(p);
    const t = chunk(chunks, CH, p[0]!, p[1]!);
    const plan = roofKind(p, levels, seed >>> 7);
    const model = models.get(bi);
    if (model?.[0] === 1) {
      const m = securityPostParts(p, model[1]);
      for (const k of Object.keys(SECURITY_POST) as (keyof typeof SECURITY_POST)[])
        pushTris(t, m[k], base, SECURITY_POST[k]);
    } else if (model) {
      // The General Post Office (REAL-1): its hand-made front, on a plain building set back behind it.
      const n = p.length / 2;
      const [i, j] = [model[1], (model[1] + 1) % n];
      const [ax, ay, bx, by] = [p[2 * i]!, p[2 * i + 1]!, p[2 * j]!, p[2 * j + 1]!];
      const m = postOfficeParts(ax, ay, bx, by, depthBehind(fitRect(p), ax, ay, bx, by));
      const body = p.slice();
      const len = Math.hypot(bx - ax, by - ay);
      for (const k of [i, j]) {
        body[2 * k]! -= ((by - ay) / len) * PO_RECESS;
        body[2 * k + 1]! += ((bx - ax) / len) * PO_RECESS;
      }
      walls(t, body, base, base + m.back, POST_OFFICE.frame, true, 3);
      pushTris(t, m.gables, base, POST_OFFICE.frame);
      for (const k of Object.keys(POST_OFFICE) as (keyof typeof POST_OFFICE)[])
        pushTris(t, m[k], base, POST_OFFICE[k]);
    } else if (faith === 0) {
      // A mosque: flat roof behind a parapet, a dome on it and a minaret at a corner.
      walls(t, p, base, base + h + PARAPET, wall, true, levels + 0.3);
      cap(t, p, base + h, wall);
      const m = mosqueParts(fitRect(p), h);
      pushTris(t, m.white, base, wall);
      pushTris(t, m.green, base, MOSQUE_GREEN);
      pushTris(t, m.gold, base, GOLD);
    } else if (faith === 1) {
      // A church: a gable roof where the hall is near-rectangular, and a square tower with a cross.
      const rect = fitRect(p);
      if (plan.kind === 'flat') {
        walls(t, p, base, base + h + PARAPET, wall, true, levels + 0.3);
        cap(t, p, base + h, pick(CONCRETE, seed >>> 11));
      } else {
        walls(t, p, base, base + h, wall, true);
        const roof = pitchedRoof(plan.rect, 'gable', h);
        pushTris(t, roof.roof, base, pick(SHEETS, seed >>> 11));
        pushTris(t, roof.gables, base, wall);
      }
      const tower = churchTower(plan.kind === 'flat' ? rect : plan.rect, h);
      pushTris(t, tower.wall, base, wall);
      pushTris(t, tower.cap, base, pick(SHEETS, seed >>> 11));
      pushTris(t, tower.cross, base, CROSS);
    } else if (plan.kind === 'flat') {
      walls(t, p, base, base + h + PARAPET, wall, true, levels + 0.3);
      cap(t, p, base + h, pick(CONCRETE, seed >>> 11));
      if ((seed >>> 13) % 3 === 0) waterTank(t, p, base + h, pick(TANKS, seed >>> 17));
    } else {
      walls(t, p, base, base + h, wall, true);
      const roof = pitchedRoof(plan.rect, plan.kind, h);
      pushTris(t, roof.roof, base, pick(SHEETS, seed >>> 11));
      pushTris(t, roof.gables, base, wall);
    }
    const mask = zone.fronts[bi] ?? 0;
    if (mask) {
      const n = p.length / 2;
      const word = words.get(bi);
      const wallLen = (i: number) =>
        Math.hypot(p[2 * ((i + 1) % n)]! - p[2 * i]!, p[2 * ((i + 1) % n) + 1]! - p[2 * i + 1]!);
      let widest = -1;
      if (word !== undefined)
        for (let i = 0; i < n && i < 31; i++)
          if (mask & (1 << i) && (widest < 0 || wallLen(i) > wallLen(widest))) widest = i;
      for (let i = 0; i < n && i < 31; i++) {
        if (!(mask & (1 << i))) continue;
        const j = (i + 1) % n;
        const a: Pt = [p[2 * i]!, p[2 * i + 1]!];
        const b: Pt = [p[2 * j]!, p[2 * j + 1]!];
        const [fa, fb] = footOf(a, b);
        shopFront(
          chunk(shops, CH * 2, p[0]!, p[1]!),
          a,
          b,
          base,
          [Math.max(fa, base - SHOP_DROP), Math.max(fb, base - SHOP_DROP)],
          hash(id, i),
          i === widest ? word : undefined,
        );
      }
    }
  });

  zone.canopies.forEach((c) => {
    const t = chunk(chunks, CH, c[0], c[1]);
    const corners = boxCorners(c);
    let high = -Infinity;
    for (let i = 0; i < corners.length; i += 2) high = Math.max(high, ground(corners[i]!, corners[i + 1]!));
    const fascia = pick(FASCIAS, hash(spot(c[0], c[1]), 53));
    const slab = prismParts(corners, CANOPY_H, CANOPY_H + CANOPY_FASCIA);
    pushTris(t, slab.sides, high, fascia);
    pushTris(t, slab.top, high, CANOPY_TOP);
    pushTris(t, slab.bottom, high, CANOPY_SOFFIT);
    const parts = canopyParts(c);
    // Posts from their own foot up to the canopy, which sits level at the highest corner.
    for (const q of parts.posts) {
      const g = ground(q[0]!, q[1]!);
      pushTris(t, prism(q, -0.3, high - g + CANOPY_H), g, CANOPY_POST);
    }
    for (const q of parts.islands) pushTris(t, prism(q, -0.3, 0.22), ground(q[0]!, q[1]!), ISLAND);
    for (const q of parts.pumps) pushTris(t, prism(q, 0, 1.75), ground(q[0]!, q[1]!), fascia);
  });

  zone.stalls.forEach((st) => {
    const t = chunk(chunks, CH, st[0], st[1]);
    const g = ground(st[0], st[1]);
    const m = stallParts(st);
    const h = hash(spot(st[0], st[1]), 61);
    const roof = pick(STALL_ROOFS, h);
    pushTris(t, m.posts, g, STALL_POST);
    pushTris(t, m.roofTop, g, roof);
    pushTris(t, m.roofUnder, g, roof.clone().multiplyScalar(0.7));
    pushTris(t, m.table, g, STALL_WOOD);
    pushTris(t, m.goods, g, pick(GOODS, h >>> 9));
  });

  const roofGrey = col('#7D8288');
  for (const k of kiosks) {
    const t = chunk(chunks, CH, k.poly[0]!, k.poly[1]!);
    const base = baseOf(k.poly);
    walls(t, k.poly, base, base + 2.3, col(KIOSK_COLOURS[k.colour]!), false);
    cap(t, k.poly, base + 2.3, roofGrey);
  }

  zone.walls.forEach((w) => {
    compoundWall(
      chunk(chunks, CH, w[0], w[1]),
      w,
      pick(COMPOUND, hash(spot(w[0], w[1]), 77)),
      ground,
      COMPOUND_H,
      COMPOUND_HALF,
      0.4,
    );
  });
  zone.gates.forEach((g) => {
    compoundWall(
      chunk(chunks, CH, g[0], g[1]),
      g,
      pick(GATES, hash(spot(g[0], g[1]), 91)),
      ground,
      GATE_H,
      GATE_HALF,
      0.15,
    );
  });

  const toMesh = (t: Chunk, m: THREE.Material) => {
    const mesh = meshFrom(t, m);
    mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(t.uv, 2));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  return [
    ...[...chunks.values()].map((t) => toMesh(t, materials.walls)),
    ...[...shops.values()].map((t) => toMesh(t, materials.shops)),
  ];
}

/**
 * Rolling shutters (some open, dark inside) and a signboard across a wall that faces a main road. The shutters
 * reach down to `foot`, the ground at each end, or the top of a high plinth.
 */
function shopFront(
  t: Chunk,
  a: Pt,
  b: Pt,
  base: number,
  foot: [number, number],
  seed: number,
  word?: number,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Outward is to the right of a -> b on a counter-clockwise footprint.
  const ox = (b[1] - a[1]) / len;
  const oy = -(b[0] - a[0]) / len;
  const out = (p: Pt, d: number): Pt => [p[0] + ox * d, p[1] + oy * d];
  const bays = Math.max(1, Math.round(len / BAY));
  const open = seed % 3 === 0;
  const shutter = open ? col('#7A6E62') : col('#FFFFFF');
  quad(
    t,
    out(a, 0.05),
    out(b, 0.05),
    [foot[0], base + SHUTTER_TOP],
    [foot[1], base + SHUTTER_TOP],
    shutter,
    shutter,
    [0, 0, bays, 0.43],
  );
  const sign = pick(SIGNS, seed >>> 5);
  const inset = Math.min(0.25, len * 0.1);
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const sa: Pt = [a[0] + ux * inset, a[1] + uy * inset];
  const sb: Pt = [b[0] - ux * inset, b[1] - uy * inset];
  quad(
    t,
    out(sa, 0.12),
    out(sb, 0.12),
    [base + SHUTTER_TOP, base + SIGN_TOP],
    [base + SHUTTER_TOP, base + SIGN_TOP],
    sign,
    sign,
    [0.5, 0.47, 0.5, 0.47],
  );
  if (word === undefined) return;
  // A bank's or eatery's word board, in the middle of the signboard and proud of it.
  const w = Math.min((WORD_BOARD * WORD_W) / WORD_H, len - 2 * inset);
  const h = (w * WORD_H) / WORD_W;
  const at = (d: number): Pt => out([a[0] + ux * (len / 2 + d), a[1] + uy * (len / 2 + d)], 0.2);
  const white = col('#FFFFFF');
  const u = word / SHOP_WORDS.length;
  const y: [number, number] = [base + SHUTTER_TOP - 0.05, base + SHUTTER_TOP - 0.05 + h];
  quad(t, at(-w / 2), at(w / 2), y, y, white, white, [u, 0.505, u + 1 / SHOP_WORDS.length, 1]);
}

/** A round plastic water tank standing on a flat roof, if the footprint's middle is on the roof. */
function waterTank(t: Chunk, p: number[], y: number, c: THREE.Color): void {
  let cx = 0;
  let cy = 0;
  const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) {
    cx += p[i]! / n;
    cy += p[i + 1]! / n;
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[2 * i]!;
    const yi = p[2 * i + 1]!;
    const xj = p[2 * j]!;
    const yj = p[2 * j + 1]!;
    if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside;
  }
  if (!inside) return;
  const r = 0.75;
  const ring: number[] = [];
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    ring.push(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
  }
  const top = col('#3A3D42');
  for (let k = 0; k < 8; k++) {
    const m = (k + 1) % 8;
    quad(
      t,
      [ring[2 * k]!, ring[2 * k + 1]!],
      [ring[2 * m]!, ring[2 * m + 1]!],
      [y, y + 1.5],
      [y, y + 1.5],
      c,
      c,
      null,
    );
  }
  cap(t, ring, y + 1.5, c.r + c.g + c.b < 0.3 ? top : c);
}

/**
 * A compound wall piece or gate: two faces, a top and its ends, cut into short lengths that follow the
 * ground. `dust` is how much red earth colours its foot.
 */
function compoundWall(
  t: Chunk,
  [x0, y0, x1, y1]: [number, number, number, number],
  c: THREE.Color,
  ground: (x: number, y: number) => number,
  height: number,
  half: number,
  dust: number,
): void {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const nx = (-(y1 - y0) / len) * half;
  const ny = ((x1 - x0) / len) * half;
  const low = c.clone().lerp(DUST, dust);
  const parts = Math.max(1, Math.ceil(len / 6));
  for (let k = 0; k < parts; k++) {
    const a: Pt = [x0 + ((x1 - x0) * k) / parts, y0 + ((y1 - y0) * k) / parts];
    const b: Pt = [x0 + ((x1 - x0) * (k + 1)) / parts, y0 + ((y1 - y0) * (k + 1)) / parts];
    const ha = ground(a[0], a[1]);
    const hb = ground(b[0], b[1]);
    const ya: [number, number] = [ha - 0.3, ha + height];
    const yb: [number, number] = [hb - 0.3, hb + height];
    const aL: Pt = [a[0] + nx, a[1] + ny];
    const aR: Pt = [a[0] - nx, a[1] - ny];
    const bL: Pt = [b[0] + nx, b[1] + ny];
    const bR: Pt = [b[0] - nx, b[1] - ny];
    quad(t, aR, bR, ya, yb, low, c, null);
    quad(t, bL, aL, yb, ya, low, c, null);
    // Top, counter-clockwise seen from above.
    t.p.push(aR[0], ya[1], -aR[1], bR[0], yb[1], -bR[1], bL[0], yb[1], -bL[1]);
    t.p.push(aR[0], ya[1], -aR[1], bL[0], yb[1], -bL[1], aL[0], ya[1], -aL[1]);
    for (let q = 0; q < 6; q++) {
      t.c.push(c.r, c.g, c.b);
      t.uv.push(PLAIN_U, PLAIN_V);
    }
    if (k === 0) quad(t, aL, aR, ya, ya, low, c, null);
    if (k === parts - 1) quad(t, bR, bL, yb, yb, low, c, null);
  }
}

/** Trees further than this from the keke aren't drawn: they are in the haze. */
const TREE_RANGE = 280;
/** The nearest trees are chosen again when the keke has moved this far. */
const TREE_RESORT = 25;

export interface TreeView {
  readonly objects: THREE.Object3D[];
  /** Draws the nearest trees (at most the quality setting's number). Cheap: re-sorts only now and then. */
  update(player: { x: number; y: number }): void;
  /** Map C1: the trees of the tiles loaded now; they are drawn from the next update. */
  setTrees(trees: Tree[]): void;
}

/**
 * Neem and mango shapes: two instanced meshes (trunks, crowns). A zone can hold thousands of real trees, so
 * only the nearest `max`, within TREE_RANGE, are drawn.
 */
export function buildTrees(trees: Tree[], terrain: Terrain, max: number): TreeView {
  const trunkG = new THREE.CylinderGeometry(0.18, 0.26, 2.4, 6);
  trunkG.translate(0, 1.2, 0);
  const crownG = new THREE.IcosahedronGeometry(2.1, 0);
  crownG.translate(0, 3.4, 0);
  const slots = Math.max(1, max);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: '#6B4A33' }), slots);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: '#FFFFFF' }), slots);
  // The drawn set moves with the keke, so the meshes' own bounds would go stale.
  trunks.frustumCulled = crowns.frustumCulled = false;
  trunks.count = crowns.count = 0;
  trunks.castShadow = crowns.castShadow = true;
  const greens = TREE_GREENS.map(col);
  const matrixOf = (t: Tree) => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rotation);
    const s = new THREE.Vector3(t.scale, t.scale * t.stretch, t.scale);
    const p = new THREE.Vector3(t.x, terrain.heightAt(t.x, t.y) - 0.1, -t.y);
    return new THREE.Matrix4().compose(p, q, s);
  };
  /** Worked out when a tree is first drawn (C3b): a dense tile holds many more than are ever near enough. */
  let matrices: (THREE.Matrix4 | undefined)[] = [];
  let lastX = Infinity;
  let lastY = Infinity;
  const view: TreeView = {
    objects: [trunks, crowns],
    update(player) {
      if (Math.hypot(player.x - lastX, player.y - lastY) < TREE_RESORT) return;
      lastX = player.x;
      lastY = player.y;
      const near: [number, number][] = [];
      trees.forEach((t, i) => {
        const d = Math.hypot(t.x - player.x, t.y - player.y);
        if (d <= TREE_RANGE) near.push([d, i]);
      });
      near.sort((a, b) => a[0] - b[0]);
      const n = Math.min(slots, near.length);
      for (let k = 0; k < n; k++) {
        const i = near[k]![1];
        const m = (matrices[i] ??= matrixOf(trees[i]!));
        trunks.setMatrixAt(k, m);
        crowns.setMatrixAt(k, m);
        crowns.setColorAt(k, greens[trees[i]!.green]!);
      }
      trunks.count = crowns.count = n;
      trunks.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    },
    setTrees(list) {
      trees = list;
      matrices = [];
      lastX = lastY = Infinity;
    },
  };
  return view;
}

let riverMat: THREE.MeshLambertMaterial | null = null;

/**
 * Rivers and streams (OpenStreetMap waterways) as ribbons lying on the ground, under the roads: Map C2a, the
 * pieces in tile (col, row). Each river is cut into short pieces (and at tile edges) the same way in every tile.
 */
export function buildRiverTile(
  rivers: Zone['rivers'],
  terrain: Terrain,
  tileCol: number,
  tileRow: number,
  size: number,
): THREE.Mesh | null {
  const pos: number[] = [];
  const [x0, y0, x1, y1] = [tileCol * size, tileRow * size, (tileCol + 1) * size, (tileRow + 1) * size];
  for (const river of rivers) {
    if (!river.p.some(([x, y]) => x > x0 - size && x < x1 + size && y > y0 - size && y < y1 + size)) continue;
    const hw = river.w / 2;
    // Cut into short pieces so the ribbon follows the ground.
    const pts: Pt[] = [];
    splitAtTiles(river.p, size).forEach(([x, y], i, all) => {
      if (i === 0) return void pts.push([x, y]);
      const [px, py] = all[i - 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 5));
      for (let k = 1; k <= n; k++) pts.push([px + ((x - px) * k) / n, py + ((y - py) * k) / n]);
    });
    // On the ground cut for the river, under any bridge (R3a).
    const v = (x: number, y: number) => [x, terrain.groundAt(x, y) + 0.015, -y];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!;
      const [bx, by] = pts[i]!;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      if (mx < x0 || mx >= x1 || my < y0 || my >= y1) continue;
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const ox = (-(by - ay) / l) * hw;
      const oy = ((bx - ax) / l) * hw;
      pos.push(...v(ax + ox, ay + oy), ...v(ax - ox, ay - oy), ...v(bx - ox, by - oy));
      pos.push(...v(ax + ox, ay + oy), ...v(bx - ox, by - oy), ...v(bx + ox, by + oy));
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  riverMat ??= sharedMaterial(
    new THREE.MeshLambertMaterial({
      color: '#4A7C8C',
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    }),
  );
  const mesh = new THREE.Mesh(geo, riverMat);
  mesh.name = 'rivers';
  mesh.receiveShadow = true;
  return mesh;
}

let bridgeMat: THREE.MeshLambertMaterial | null = null;
const BRIDGE_DECK = 1.0;

/**
 * R3a: the bridges whose crossing lies in tile (col, row): the deck's concrete edges and underside, parapets
 * along its outer edges and piers on the river banks. The road itself is drawn on the deck by the road layers
 * (Terrain.heightAt is the deck's height there).
 */
export function buildBridgeTile(
  bridges: readonly Bridge[],
  terrain: Terrain,
  tileCol: number,
  tileRow: number,
  size: number,
): THREE.Mesh | null {
  const pos: number[] = [];
  const col: number[] = [];
  const concrete = new THREE.Color('#A29D94');
  const paint = new THREE.Color('#DCD6C8');
  /** A four-sided face from world points (x, y, height). */
  const quad = (c: THREE.Color, ...q: [number, number, number][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [x, y, h] = q[k]!;
      pos.push(x, h, -y);
      col.push(c.r, c.g, c.b);
    }
  };
  const deck = (p: Pt) => terrain.deckAt(p[0], p[1]);
  for (const b of bridges) {
    if (Math.floor(b.at[0] / size) !== tileCol || Math.floor(b.at[1] / size) !== tileRow) continue;
    const mid = densify(b.pts, 2);
    const left = offsetLine(mid, b.hw);
    const right = offsetLine(mid, -b.hw);
    for (let k = 1; k < mid.length; k++) {
      const [l0, l1, r0, r1] = [left[k - 1]!, left[k]!, right[k - 1]!, right[k]!];
      const [hl0, hl1, hr0, hr1] = [deck(l0), deck(l1), deck(r0), deck(r1)];
      // The slab: its top beside the road, its sides and its underside.
      slabTop(pos, col, concrete, [l0, r0, r1, l1], terrain, deck);
      for (const [a, c, ha, hc] of [
        [l0, l1, hl0, hl1],
        [r0, r1, hr0, hr1],
      ] as const) {
        const fa = Math.max(terrain.groundAt(a[0], a[1]), ha - BRIDGE_DECK);
        const fc = Math.max(terrain.groundAt(c[0], c[1]), hc - BRIDGE_DECK);
        quad(concrete, [...a, ha], [...c, hc], [...c, fc], [...a, fa]);
      }
      quad(
        concrete,
        [...l0, hl0 - BRIDGE_DECK],
        [...l1, hl1 - BRIDGE_DECK],
        [...r1, hr1 - BRIDGE_DECK],
        [...r0, hr0 - BRIDGE_DECK],
      );
    }
    for (const run of b.parapets) {
      const t = BRIDGE_PARAPET.thick / 2;
      const a = offsetLine(run, t);
      const c = offsetLine(run, -t);
      const base = run.map((p) => deck(p) - 0.05);
      const top = run.map((p) => deck(p) + BRIDGE_PARAPET.height);
      for (let k = 1; k < run.length; k++) {
        quad(
          paint,
          [...a[k - 1]!, base[k - 1]!],
          [...a[k]!, base[k]!],
          [...a[k]!, top[k]!],
          [...a[k - 1]!, top[k - 1]!],
        );
        quad(
          paint,
          [...c[k - 1]!, base[k - 1]!],
          [...c[k]!, base[k]!],
          [...c[k]!, top[k]!],
          [...c[k - 1]!, top[k - 1]!],
        );
        quad(
          paint,
          [...a[k - 1]!, top[k - 1]!],
          [...a[k]!, top[k]!],
          [...c[k]!, top[k]!],
          [...c[k - 1]!, top[k - 1]!],
        );
      }
      for (const k of [0, run.length - 1])
        quad(paint, [...a[k]!, base[k]!], [...c[k]!, base[k]!], [...c[k]!, top[k]!], [...a[k]!, top[k]!]);
    }
    for (const { p, h } of b.piers) {
      const top = deck(p) - BRIDGE_DECK;
      const bottom = terrain.groundAt(p[0], p[1]) - 0.4;
      if (top - bottom < 0.8) continue;
      // A wall across the deck, under it: as wide as the deck, a metre thick.
      const [ux, uy] = [Math.cos(h) * 0.5, Math.sin(h) * 0.5];
      const [sx, sy] = [-Math.sin(h) * (b.hw - 0.4), Math.cos(h) * (b.hw - 0.4)];
      const c = (i: number, j: number): Pt => [p[0] + ux * i + sx * j, p[1] + uy * i + sy * j];
      const corners = [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)];
      for (let k = 0; k < 4; k++) {
        const e = corners[k]!;
        const f = corners[(k + 1) % 4]!;
        quad(concrete, [...e, bottom], [...f, bottom], [...f, top], [...e, top]);
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  bridgeMat ??= sharedMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, bridgeMat);
  mesh.name = 'bridges';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * R3b: the flyovers' pieces in tile (col, row): the deck's concrete edges and underside where it stands off the
 * ground, the ramps' sides down to the ground, parapets along its outer edges and pillars with a cap across
 * under it. The road itself is drawn on the deck by the road layers (Terrain.heightAt on level 1).
 */
export function buildFlyoverTile(
  fly: Flyovers,
  zone: Pick<Zone, 'roads'>,
  terrain: Terrain,
  tileCol: number,
  tileRow: number,
  size: number,
): THREE.Mesh | null {
  const pos: number[] = [];
  const col: number[] = [];
  const concrete = new THREE.Color('#A29D94');
  const paint = new THREE.Color('#DCD6C8');
  const quad = (c: THREE.Color, ...q: [number, number, number][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [x, y, h] = q[k]!;
      pos.push(x, h, -y);
      col.push(c.r, c.g, c.b);
    }
  };
  const mine = (a: Pt, b: Pt) =>
    Math.floor((a[0] + b[0]) / 2 / size) === tileCol && Math.floor((a[1] + b[1]) / 2 / size) === tileRow;
  const top = (p: Pt) => terrain.heightAt(p[0], p[1], 1);
  const ground = (p: Pt) => terrain.groundAt(p[0], p[1]);
  /** A box from `lo` to `hi`: a, b along, c, d across, all world points. */
  const box = (c: THREE.Color, corners: Pt[], lo: number, hi: number) => {
    for (let k = 0; k < 4; k++) {
      const e = corners[k]!;
      const f = corners[(k + 1) % 4]!;
      quad(c, [...e, lo], [...f, lo], [...f, hi], [...e, hi]);
    }
    quad(c, [...corners[0]!, hi], [...corners[1]!, hi], [...corners[2]!, hi], [...corners[3]!, hi]);
  };
  // C3b: only the flyovers whose box reaches this tile; most tiles have none.
  const [tx, ty] = [tileCol * size, tileRow * size];
  const here = fly.list.filter(
    ({ box: b }) => b[0] <= tx + size && b[2] >= tx && b[1] <= ty + size && b[3] >= ty,
  );
  if (!here.length) return null;
  for (const f of here) {
    const others = fly.list.filter((o) => o !== f);
    const inOther = (p: Pt) =>
      others.some(
        ({ box: b, pts, hw }) =>
          p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3] && lineDist(p[0], p[1], pts) < hw - 0.3,
      );
    const left = offsetLine(f.pts, f.hw);
    const right = offsetLine(f.pts, -f.hw);
    for (let k = 1; k < f.pts.length; k++) {
      if (Math.max(f.rise[k - 1]!, f.rise[k]!) <= 0.02 || !mine(f.pts[k - 1]!, f.pts[k]!)) continue;
      const [l0, l1, r0, r1] = [left[k - 1]!, left[k]!, right[k - 1]!, right[k]!];
      const [hl0, hl1, hr0, hr1] = [top(l0), top(l1), top(r0), top(r1)];
      // The slab: its top beside the road, its sides (down to the ground on the ramps) and its underside.
      slabTop(pos, col, concrete, [l0, r0, r1, l1], terrain, top);
      for (const [a, c, ha, hc] of [
        [l0, l1, hl0, hl1],
        [r0, r1, hr0, hr1],
      ] as const) {
        if (inOther(a) && inOther(c)) continue;
        quad(
          concrete,
          [...a, ha],
          [...c, hc],
          [...c, Math.max(ground(c), hc - FLY_DECK)],
          [...a, Math.max(ground(a), ha - FLY_DECK)],
        );
      }
      if (Math.min(f.rise[k - 1]!, f.rise[k]!) > FLY_DECK)
        quad(
          concrete,
          [...l0, hl0 - FLY_DECK],
          [...l1, hl1 - FLY_DECK],
          [...r1, hr1 - FLY_DECK],
          [...r0, hr0 - FLY_DECK],
        );
    }
    // Pillars with a cap across under the deck.
    const w = zone.roads[f.road]!.w;
    for (const { p, h } of fly.pillars) {
      if (lineDist(p[0], p[1], f.pts) > 0.01 || !mine(p, p)) continue;
      const deck = top(p) - FLY_DECK;
      const [ux, uy] = [Math.cos(h), Math.sin(h)];
      const at = (i: number, j: number): Pt => [p[0] + ux * i - uy * j, p[1] + uy * i + ux * j];
      const a = PILLAR_HALF;
      box(concrete, [at(-a, -a), at(a, -a), at(a, a), at(-a, a)], ground(p) - 0.4, deck - 0.6);
      const cap = w / 2 + 0.6;
      box(
        concrete,
        [at(-a - 0.1, -cap), at(a + 0.1, -cap), at(a + 0.1, cap), at(-a - 0.1, cap)],
        deck - 0.6,
        deck,
      );
    }
  }
  for (const run of fly.parapets) {
    if (!run.some((p, k) => k > 0 && mine(run[k - 1]!, p))) continue;
    const t = BRIDGE_PARAPET.thick / 2;
    const a = offsetLine(run, t);
    const c = offsetLine(run, -t);
    const base = run.map((p) => top(p) - 0.05);
    const up = run.map((p) => top(p) + BRIDGE_PARAPET.height);
    for (let k = 1; k < run.length; k++) {
      if (!mine(run[k - 1]!, run[k]!)) continue;
      quad(
        paint,
        [...a[k - 1]!, base[k - 1]!],
        [...a[k]!, base[k]!],
        [...a[k]!, up[k]!],
        [...a[k - 1]!, up[k - 1]!],
      );
      quad(
        paint,
        [...c[k - 1]!, base[k - 1]!],
        [...c[k]!, base[k]!],
        [...c[k]!, up[k]!],
        [...c[k - 1]!, up[k - 1]!],
      );
      quad(
        paint,
        [...a[k - 1]!, up[k - 1]!],
        [...a[k]!, up[k]!],
        [...c[k]!, up[k]!],
        [...c[k - 1]!, up[k - 1]!],
      );
    }
    for (const k of [0, run.length - 1]) {
      const n = k === 0 ? 1 : k;
      if (!mine(run[n - 1]!, run[n]!)) continue;
      quad(paint, [...a[k]!, base[k]!], [...c[k]!, base[k]!], [...c[k]!, up[k]!], [...a[k]!, up[k]!]);
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  bridgeMat ??= sharedMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, bridgeMat);
  mesh.name = 'flyovers';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * R4: the kerbs and medians of one area (a tile): pale painted kerbs standing on the road's edge, and medians
 * with a grass top like the roundabout islands. Each follows the ground, or a flyover's deck where it is up.
 */
export function buildKerbTile(
  area: Pick<ZoneArea, 'kerbs' | 'medians'>,
  fly: Flyovers,
  terrain: Terrain,
): THREE.Mesh | null {
  const pos: number[] = [];
  const col: number[] = [];
  const paint = new THREE.Color('#DCD6C8');
  const grass = new THREE.Color('#6F8F3A');
  const quad = (c: THREE.Color, ...q: [number, number, number][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [x, y, h] = q[k]!;
      pos.push(x, h, -y);
      col.push(c.r, c.g, c.b);
    }
  };
  for (const [list, half, height, top] of [
    [area.kerbs, KERB_W / 2, KERB_H, paint],
    [area.medians, MEDIAN_W / 2, MEDIAN_H, grass],
  ] as const) {
    // Where one piece carries on from another, both take the same slanted end, so they join without a notch.
    const ends = new Map<string, KerbPiece[]>();
    const spotOf = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
    for (const k of list)
      for (const e of [spotOf(k[0], k[1]), spotOf(k[2], k[3])]) ends.set(e, [...(ends.get(e) ?? []), k]);
    for (const k of list) {
      // On a ramp's shared foot too, so the end of a piece that reaches past FLY_LOW follows the ramp.
      const level = fly.offGround((k[0] + k[2]) / 2, (k[1] + k[3]) / 2) > 0 ? 1 : 0;
      const pts = followGround(
        [
          [k[0], k[1]],
          [k[2], k[3]],
        ],
        terrain,
        level,
      );
      const len = Math.hypot(k[2] - k[0], k[3] - k[1]) || 1;
      const nx = (-(k[3] - k[1]) / len) * half;
      const ny = ((k[2] - k[0]) / len) * half;
      const h = pts.map((p) => terrain.heightAt(p[0], p[1], level));
      const joined = [spotOf(k[0], k[1]), spotOf(k[2], k[3])].map((e) => {
        const next = ends.get(e)!.find((o) => o !== k);
        if (!next) return null;
        const nl = Math.hypot(next[2] - next[0], next[3] - next[1]) || 1;
        // The other piece's way across, turned to face the same side as this one's.
        let [ox, oy] = [-(next[3] - next[1]) / nl, (next[2] - next[0]) / nl];
        const dot = (ox * nx + oy * ny) / half;
        if (Math.abs(dot) < 0.5) return null;
        if (dot < 0) [ox, oy] = [-ox, -oy];
        const m = half / (1 + Math.abs(dot));
        return [(nx / half + ox) * m, (ny / half + oy) * m] as const;
      });
      const side = pts.map(
        (_, i) => (i === 0 ? joined[0] : i === pts.length - 1 ? joined[1] : null) ?? [nx, ny],
      );
      const l = pts.map((p, i): Pt => [p[0] + side[i]![0]!, p[1] + side[i]![1]!]);
      const r = pts.map((p, i): Pt => [p[0] - side[i]![0]!, p[1] - side[i]![1]!]);
      const lo = (i: number) => h[i]! - 0.05;
      const hi = (i: number) => h[i]! + ROAD_SURFACE + height;
      for (let i = 1; i < pts.length; i++) {
        // Each face looks outwards: one that looks inwards is shaded by the deck under it.
        quad(
          paint,
          [...l[i]!, lo(i)],
          [...l[i - 1]!, lo(i - 1)],
          [...l[i - 1]!, hi(i - 1)],
          [...l[i]!, hi(i)],
        );
        quad(
          paint,
          [...r[i - 1]!, lo(i - 1)],
          [...r[i]!, lo(i)],
          [...r[i]!, hi(i)],
          [...r[i - 1]!, hi(i - 1)],
        );
        quad(top, [...l[i - 1]!, hi(i - 1)], [...r[i - 1]!, hi(i - 1)], [...r[i]!, hi(i)], [...l[i]!, hi(i)]);
      }
      // The ends, where a median stops at an opening.
      if (half > KERB_W) {
        const n = pts.length - 1;
        if (!joined[0])
          quad(paint, [...l[0]!, lo(0)], [...r[0]!, lo(0)], [...r[0]!, hi(0)], [...l[0]!, hi(0)]);
        if (joined[1]) continue;
        quad(paint, [...r[n]!, lo(n)], [...l[n]!, lo(n)], [...l[n]!, hi(n)], [...r[n]!, hi(n)]);
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  bridgeMat ??= sharedMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, bridgeMat);
  mesh.name = 'kerbs';
  mesh.receiveShadow = true;
  return mesh;
}

/** A material every tile uses: a tile's meshes are disposed without it. */
export function sharedMaterial<M extends THREE.Material>(m: M): M {
  m.userData.shared = true;
  return m;
}

let islandMats: { kerb: THREE.MeshLambertMaterial; grass: THREE.MeshLambertMaterial } | null = null;

/** Grass islands with a pale kerb in the middle of each roundabout. */
export function buildIslands(islands: Island[], terrain: Terrain): THREE.Object3D[] {
  islandMats ??= {
    kerb: sharedMaterial(new THREE.MeshLambertMaterial({ color: '#DCD6C8' })),
    grass: sharedMaterial(new THREE.MeshLambertMaterial({ color: '#6F8F3A' })),
  };
  const kerbMat = islandMats.kerb;
  const grassMat = islandMats.grass;
  /** The outlines as prisms from `base` up `height`, around the island's centre (R2: real shapes, ovals too). */
  const prism = (polys: number[][], cx: number, cy: number, base: number, height: number) => {
    const shapes = polys.map((poly) => {
      const shape = new THREE.Shape();
      for (let k = 0; k < poly.length; k += 2) {
        const x = poly[k]! - cx;
        const y = poly[k + 1]! - cy;
        if (k === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      }
      return shape;
    });
    // Shape (x, y) to the world's (x, up, -y); the depth goes up.
    return new THREE.ExtrudeGeometry(shapes, { depth: height, bevelEnabled: false })
      .rotateX(-Math.PI / 2)
      .translate(0, base, 0);
  };
  return islands.flatMap((r) => {
    // Tilted to the ground's slope, and reaching down into it so no edge floats.
    const kerbG = prism(
      r.parts.map((p) => offsetPolygon(p, 0.35)),
      r.x,
      r.y,
      -1.5,
      1.8,
    );
    const grassG = prism(r.parts, r.x, r.y, -1.5, 1.92);
    const kerb = new THREE.Mesh(kerbG, kerbMat);
    const grass = new THREE.Mesh(grassG, grassMat);
    const [nx, ny, nz] = terrain.normal(r.x, r.y);
    const tilt = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(nx, nz, -ny));
    const y = terrain.heightAt(r.x, r.y);
    for (const m of [kerb, grass]) {
      m.position.set(r.x, y, -r.y);
      m.quaternion.copy(tilt);
    }
    grass.receiveShadow = true;
    return [kerb, grass];
  });
}
