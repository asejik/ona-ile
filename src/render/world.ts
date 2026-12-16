/**
 * Static world meshes: ground, roads, buildings, kiosks, trees and roundabout islands.
 * Ported from prototype v0.1. Everything is merged into a few large meshes to keep draw calls low.
 */
import * as THREE from 'three';
import type { Island, Kiosk, Tree } from '../world/props';
import { KIOSK_COLOURS, TREE_GREENS } from '../world/props';
import type { RoadNetwork } from '../world/roads';
import type { Terrain } from '../world/terrain';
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
import { fitRect, pitchedRoof, roofKind } from '../world/roofs';
import type { Zone, ZoneArea, ZoneCover } from '../world/zone';

type Pt = readonly [number, number];
interface Buffers {
  p: number[];
  c: number[];
}

const col = (hex: string) => new THREE.Color(hex);
const UP = new THREE.Vector3(0, 1, 0);
/** A straight road piece may stray this far (metres) from the ground under it before it is split. */
const ROAD_FIT = 0.01;
/** Roads this wide or wider (tertiary and up) have open concrete drains along both sides. */
const GUTTER_ROAD_W = 8;
/** The ground is cut into square tiles of this many grid cells, so tiles off screen aren't drawn. */
const GROUND_TILE = 16;

/**
 * Splits road segments where the ground bends under them, so the road follows the hills without cutting
 * every segment into small pieces (which would blow the triangle budget). Flat stretches stay whole.
 */
function followGround(pts: Pt[], terrain: Terrain): Pt[] {
  if (!terrain.grid || pts.length < 2) return pts;
  const h = (p: Pt) => terrain.heightAt(p[0], p[1]);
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
function tintByCover(material: THREE.MeshLambertMaterial, cover: ZoneCover): void {
  const tex = new THREE.DataTexture(coverTintBytes(cover), cover.cols, cover.rows);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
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

/** Red laterite earth with dusty grass patches, as a repeating canvas texture, over the zone's hills. */
export function buildGround(zone: Zone, rand: () => number, terrain: Terrain): THREE.Object3D[] {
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
  const [x0, y0, x1, y1] = zone.bounds;
  const w = x1 - x0 + 500;
  const h = y1 - y0 + 500;
  tex.anisotropy = 4;
  const grid = terrain.grid;
  if (grid) {
    // The height grid as tiles of GROUND_TILE cells, each cell split along the same diagonal
    // Terrain.heightAt uses. Tiles off screen are skipped by the renderer.
    const material = new THREE.MeshLambertMaterial({ map: tex });
    if (zone.cover) tintByCover(material, zone.cover);
    const H = (i: number, j: number) =>
      grid.h[Math.min(grid.rows - 1, Math.max(0, j)) * grid.cols + Math.min(grid.cols - 1, Math.max(0, i))]!;
    const tiles: THREE.Object3D[] = [];
    for (let tj = 0; tj < grid.rows - 1; tj += GROUND_TILE) {
      for (let ti = 0; ti < grid.cols - 1; ti += GROUND_TILE) {
        const i1 = Math.min(grid.cols - 1, ti + GROUND_TILE);
        const j1 = Math.min(grid.rows - 1, tj + GROUND_TILE);
        const w0 = i1 - ti + 1;
        const pos: number[] = [];
        const nor: number[] = [];
        const uv: number[] = [];
        const idx: number[] = [];
        for (let j = tj; j <= j1; j++) {
          for (let i = ti; i <= i1; i++) {
            const x = grid.x0 + i * grid.step;
            const y = grid.y0 + j * grid.step;
            pos.push(x, H(i, j), -y);
            // Normals from the whole grid, so tiles meet without a lighting seam. Three.js z is -y.
            const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * grid.step);
            const dy = (H(i, j + 1) - H(i, j - 1)) / (2 * grid.step);
            const l = Math.hypot(dx, dy, 1);
            nor.push(-dx / l, 1 / l, dy / l);
            uv.push(x / 34, y / 34);
          }
        }
        for (let j = 0; j < j1 - tj; j++) {
          for (let i = 0; i < i1 - ti; i++) {
            const a = j * w0 + i;
            const b = a + 1;
            const c2 = a + w0;
            const d = c2 + 1;
            // Counter-clockwise seen from above (world y north is Three.js -z).
            idx.push(a, b, d, a, d, c2);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        geo.computeBoundingSphere();
        const tile = new THREE.Mesh(geo, material);
        tile.receiveShadow = true;
        tiles.push(tile);
      }
    }
    return tiles;
  }
  tex.repeat.set(w / 34, h / 34);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
  ground.receiveShadow = true;
  return [ground];
}

/**
 * Road ribbons in layers: dusty shoulders, open concrete gutters along main roads, minor and major asphalt,
 * white centre dashes on major roads.
 */
export function buildRoads(zone: Zone, roads: RoadNetwork, terrain: Terrain): THREE.Mesh[] {
  const layers = {
    sh: { p: [], c: [] },
    mn: { p: [], c: [] },
    mj: { p: [], c: [] },
    da: { p: [], c: [] },
    gc: { p: [], c: [] },
    gd: { p: [], c: [] },
  } as Record<'sh' | 'mn' | 'mj' | 'da' | 'gc' | 'gd', Buffers>;
  const cMaj = col('#4B4845');
  const cMin = col('#6A625A');
  const cSh = col('#A87D58');
  const cDa = col('#EFE7D3');
  const cGutter = col('#A29D94');
  const cDrain = col('#4A4641');
  // Every vertex sits `y` above the ground at its own spot, so the roads follow the hills.
  const g = (p: Pt) => terrain.heightAt(p[0], p[1]);
  const tri = (t: Buffers, c: THREE.Color, a: Pt, b: Pt, d: Pt, y: number) => {
    t.p.push(a[0], y + g(a), -a[1], b[0], y + g(b), -b[1], d[0], y + g(d), -d[1]);
    for (let k = 0; k < 3; k++) t.c.push(c.r, c.g, c.b);
  };
  /** A band from offset `lo` to `hw` across the centre line (left is positive); centred by default. */
  const ribbon = (t: Buffers, pts: Pt[], hw: number, y: number, c: THREE.Color, lo = -hw) => {
    const n = pts.length;
    const L: Pt[] = [];
    const R: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      let nx = 0;
      let ny = 0;
      if (i > 0) {
        const q = pts[i - 1]!;
        const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
        nx += -(p[1] - q[1]) / l;
        ny += (p[0] - q[0]) / l;
      }
      if (i < n - 1) {
        const q = pts[i + 1]!;
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        nx += -(q[1] - p[1]) / l;
        ny += (q[0] - p[0]) / l;
      }
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      let m = 1;
      if (i > 0 && i < n - 1) {
        const q = pts[i + 1]!;
        const ll = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        m = 1 / Math.max(0.55, (-(q[1] - p[1]) / ll) * nx + ((q[0] - p[0]) / ll) * ny);
      }
      L.push([p[0] + nx * hw * m, p[1] + ny * hw * m]);
      R.push([p[0] + nx * lo * m, p[1] + ny * lo * m]);
    }
    for (let i = 0; i < n - 1; i++) {
      tri(t, c, L[i]!, R[i]!, R[i + 1]!, y);
      tri(t, c, L[i]!, R[i + 1]!, L[i + 1]!, y);
    }
  };
  const disc = (t: Buffers, x: number, y: number, r: number, h: number, c: THREE.Color) => {
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = ((i + 1) / 16) * Math.PI * 2;
      tri(
        t,
        c,
        [x, y],
        [x + Math.cos(a0) * r, y + Math.sin(a0) * r],
        [x + Math.cos(a1) * r, y + Math.sin(a1) * r],
        h,
      );
    }
  };
  const dashes = (t: Buffers, pts: Pt[], y: number) => {
    let acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[i + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 0.2) continue;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy * 0.12;
      const ny = ux * 0.12;
      for (let s = (7 - (acc % 7)) % 7; s + 3 <= len; s += 7) {
        const a: Pt = [ax + ux * s + nx, ay + uy * s + ny];
        const b: Pt = [ax + ux * s - nx, ay + uy * s - ny];
        const c2: Pt = [ax + ux * (s + 3) - nx, ay + uy * (s + 3) - ny];
        const d: Pt = [ax + ux * (s + 3) + nx, ay + uy * (s + 3) + ny];
        tri(t, cDa, a, b, c2, y);
        tri(t, cDa, a, c2, d, y);
      }
      acc += len;
    }
  };
  for (const r of zone.roads) {
    const pts = followGround(
      r.p.map((i) => zone.nodes[i]!),
      terrain,
    );
    const hw = r.w / 2;
    const major = r.w >= 10;
    ribbon(layers.sh, pts, hw + 1.3, 0.012, cSh);
    ribbon(major ? layers.mj : layers.mn, pts, hw, major ? 0.036 : 0.03, major ? cMaj : cMin);
    if (major && !r.rb) dashes(layers.da, pts, 0.05);
    // Open concrete drains line both sides of the main roads; side roads' asphalt covers them at junctions.
    if (r.w >= GUTTER_ROAD_W && !r.rb) {
      for (const s of [1, -1]) {
        ribbon(layers.gc, pts, s * (hw + 1.0), 0.02, cGutter, s * (hw + 0.05));
        ribbon(layers.gd, pts, s * (hw + 0.8), 0.024, cDrain, s * (hw + 0.25));
      }
    }
  }
  zone.nodes.forEach(([x, y], i) => {
    const w = roads.nodeWidth[i]!;
    if (w <= 0 || roads.adjacency[i]!.length === 2) return;
    const major = w >= 10;
    disc(layers.sh, x, y, w / 2 + 1.3, 0.012, cSh);
    disc(major ? layers.mj : layers.mn, x, y, w / 2, major ? 0.036 : 0.03, major ? cMaj : cMin);
  });
  return (
    [
      ['sh', -1],
      ['gc', -1.33],
      ['gd', -1.66],
      ['mn', -2],
      ['mj', -3],
      ['da', -4],
    ] as const
  ).map(([k, off]) => {
    const m = meshFrom(
      layers[k],
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: off,
        polygonOffsetUnits: off,
      }),
      true,
    );
    m.receiveShadow = true;
    return m;
  });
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
  // Window from 1.0 m to 2.0 m above the floor; the canvas runs top down, the storey bottom up.
  g.fillStyle = '#5E636B';
  g.fillRect(14, Math.round((1 - 2.0 / floorH) * 64), 36, Math.round((1.0 / floorH) * 64));
  return repeating(c);
}

/**
 * One shop bay: a rolling shutter between cement pillars, and a white band at the top for signboards
 * (tinted by vertex colour).
 */
function shopTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#CFC8BA';
  g.fillRect(0, 8, 64, 56);
  g.fillStyle = '#8E959C';
  g.fillRect(6, 10, 52, 54);
  g.fillStyle = '#737A82';
  for (let y = 12; y < 64; y += 3) g.fillRect(6, y, 52, 1);
  return repeating(c);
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
  uv: [number, number, number, number] | null,
): void {
  t.p.push(a[0], ya[0], -a[1], b[0], yb[0], -b[1], b[0], yb[1], -b[1]);
  t.p.push(a[0], ya[0], -a[1], b[0], yb[1], -b[1], a[0], ya[1], -a[1]);
  for (const c of [low, low, high, low, high, high]) t.c.push(c.r, c.g, c.b);
  if (uv) {
    const [u0, v0, u1, v1] = uv;
    t.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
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
   * Walls of a footprint from `base` - 0.3 (into the ground) up to `top`, windows painted on. `topV` pins
   * the window pattern at the top instead, so a parapet stays below the next storey's windows.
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
    const v0 = v1 - (top - base + 0.3) / floorH;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a: Pt = [p[2 * i]!, p[2 * i + 1]!];
      const b: Pt = [p[2 * j]!, p[2 * j + 1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = Math.max(1, Math.round(len / BAY));
      const uv: [number, number, number, number] | null = windows && len > 2.6 ? [0, v0, u, v1] : null;
      quad(t, a, b, [base - 0.3, top], [base - 0.3, top], low, wall, uv);
    }
  };
  /** On a slope a building stands on its lowest corner; the uphill side goes into the ground. */
  const baseOf = (p: number[]) => {
    let base = Infinity;
    for (let i = 0; i < p.length; i += 2) base = Math.min(base, ground(p[i]!, p[i + 1]!));
    return base;
  };

  const worship = new Map(zone.worship);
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
    if (faith === 0) {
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
      for (let i = 0; i < n && i < 31; i++) {
        if (!(mask & (1 << i))) continue;
        const j = (i + 1) % n;
        shopFront(
          chunk(shops, CH * 2, p[0]!, p[1]!),
          [p[2 * i]!, p[2 * i + 1]!],
          [p[2 * j]!, p[2 * j + 1]!],
          base,
          hash(id, i),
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

/** Rolling shutters (some open, dark inside) and a signboard across a wall that faces a main road. */
function shopFront(t: Chunk, a: Pt, b: Pt, base: number, seed: number): void {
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
    [base - 0.3, base + SHUTTER_TOP],
    [base - 0.3, base + SHUTTER_TOP],
    shutter,
    shutter,
    [0, 0, bays, 0.86],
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
    [0.5, 0.94, 0.5, 0.94],
  );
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
  let matrices = trees.map(matrixOf);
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
        trunks.setMatrixAt(k, matrices[i]!);
        crowns.setMatrixAt(k, matrices[i]!);
        crowns.setColorAt(k, greens[trees[i]!.green]!);
      }
      trunks.count = crowns.count = n;
      trunks.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    },
    setTrees(list) {
      trees = list;
      matrices = list.map(matrixOf);
      lastX = lastY = Infinity;
    },
  };
  return view;
}

/** Rivers and streams (OpenStreetMap waterways) as ribbons lying on the ground, under the roads. */
export function buildRivers(zone: Zone, terrain: Terrain): THREE.Object3D[] {
  const pos: number[] = [];
  for (const river of zone.rivers) {
    const hw = river.w / 2;
    // Cut into short pieces so the ribbon follows the ground.
    const pts: Pt[] = [];
    river.p.forEach(([x, y], i) => {
      if (i === 0) return void pts.push([x, y]);
      const [px, py] = river.p[i - 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 5));
      for (let k = 1; k <= n; k++) pts.push([px + ((x - px) * k) / n, py + ((y - py) * k) / n]);
    });
    const v = (x: number, y: number) => [x, terrain.heightAt(x, y) + 0.015, -y];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!;
      const [bx, by] = pts[i]!;
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const ox = (-(by - ay) / l) * hw;
      const oy = ((bx - ax) / l) * hw;
      pos.push(...v(ax + ox, ay + oy), ...v(ax - ox, ay - oy), ...v(bx - ox, by - oy));
      pos.push(...v(ax + ox, ay + oy), ...v(bx - ox, by - oy), ...v(bx + ox, by + oy));
    }
  }
  if (!pos.length) return [];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({
      color: '#4A7C8C',
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -0.5,
      polygonOffsetUnits: -0.5,
    }),
  );
  mesh.name = 'rivers';
  mesh.receiveShadow = true;
  return [mesh];
}

/** Grass islands with a pale kerb in the middle of each roundabout. */
export function buildIslands(islands: Island[], terrain: Terrain): THREE.Object3D[] {
  const kerbMat = new THREE.MeshLambertMaterial({ color: '#DCD6C8' });
  const grassMat = new THREE.MeshLambertMaterial({ color: '#6F8F3A' });
  return islands.flatMap((r) => {
    // Tilted to the ground's slope, and reaching down into it so no edge floats.
    const kerbG = new THREE.CylinderGeometry(r.island + 0.35, r.island + 0.35, 1.8, 28).translate(0, -0.6, 0);
    const grassG = new THREE.CylinderGeometry(r.island, r.island, 1.92, 28).translate(0, -0.54, 0);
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
