/**
 * Static world meshes: ground, roads, buildings, kiosks, trees and roundabout islands.
 * Ported from prototype v0.1. Everything is merged into a few large meshes to keep draw calls low.
 */
import * as THREE from 'three';
import type { Island, Kiosk, Tree } from '../world/props';
import { KIOSK_COLOURS, TREE_GREENS } from '../world/props';
import type { RoadNetwork } from '../world/roads';
import type { Terrain } from '../world/terrain';
import type { Zone } from '../world/zone';

type Pt = readonly [number, number];
interface Buffers {
  p: number[];
  c: number[];
}

const col = (hex: string) => new THREE.Color(hex);
const UP = new THREE.Vector3(0, 1, 0);
/** A straight road piece may stray this far (metres) from the ground under it before it is split. */
const ROAD_FIT = 0.01;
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

/** Road ribbons in layers: dusty shoulders, minor and major asphalt, white centre dashes on major roads. */
export function buildRoads(zone: Zone, roads: RoadNetwork, terrain: Terrain): THREE.Mesh[] {
  const layers = {
    sh: { p: [], c: [] },
    mn: { p: [], c: [] },
    mj: { p: [], c: [] },
    da: { p: [], c: [] },
  } as Record<'sh' | 'mn' | 'mj' | 'da', Buffers>;
  const cMaj = col('#4B4845');
  const cMin = col('#6A625A');
  const cSh = col('#A87D58');
  const cDa = col('#EFE7D3');
  // Every vertex sits `y` above the ground at its own spot, so the roads follow the hills.
  const g = (p: Pt) => terrain.heightAt(p[0], p[1]);
  const tri = (t: Buffers, c: THREE.Color, a: Pt, b: Pt, d: Pt, y: number) => {
    t.p.push(a[0], y + g(a), -a[1], b[0], y + g(b), -b[1], d[0], y + g(d), -d[1]);
    for (let k = 0; k < 3; k++) t.c.push(c.r, c.g, c.b);
  };
  const ribbon = (t: Buffers, pts: Pt[], hw: number, y: number, c: THREE.Color) => {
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
      R.push([p[0] - nx * hw * m, p[1] - ny * hw * m]);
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

const WALLS = [
  '#EADCC0',
  '#DCBF92',
  '#CF9A5C',
  '#B9C7A3',
  '#A9C6D6',
  '#F0EBE0',
  '#E3B3A1',
  '#C7835C',
  '#D8D0B0',
  '#BFA98A',
  '#E9D39B',
];
const ROOFS = ['#9AA0A4', '#8A5236', '#6E7A82', '#B7AEA0', '#7F8B8F', '#A0643F'];

/** OSM footprints extruded by storey count, with window bands, plus kiosks; grouped into 170 m chunks. */
/** Metres between window bays along a wall. */
const BAY = 3.2;
/** A texture spot that is plain wall, for roofs, kiosks and narrow walls. */
const PLAIN_U = 0.05;
const PLAIN_V = 0.95;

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
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** OSM and open-data footprints extruded by storey count, with painted windows, plus kiosks; 170 m chunks. */
export function buildBuildings(zone: Zone, kiosks: Kiosk[], terrain: Terrain): THREE.Mesh[] {
  const walls = WALLS.map(col);
  const roofs = ROOFS.map(col);
  const CH = 170;
  const chunks = new Map<string, Buffers & { uv: number[] }>();
  const chunk = (x: number, y: number) => {
    const k = `${Math.floor(x / CH)},${Math.floor(y / CH)}`;
    let t = chunks.get(k);
    if (!t) chunks.set(k, (t = { p: [], c: [], uv: [] }));
    return t;
  };
  const extrude = (
    t: Buffers & { uv: number[] },
    p: number[],
    h: number,
    wall: THREE.Color,
    roof: THREE.Color,
    windows: boolean,
  ) => {
    const n = p.length / 2;
    // On a slope the building stands on its lowest corner; the uphill side goes into the ground.
    let base = Infinity;
    for (let i = 0; i < n; i++) base = Math.min(base, terrain.heightAt(p[2 * i]!, p[2 * i + 1]!));
    const y0 = base - 0.3;
    const y1 = base + h;
    const v0 = -0.3 / zone.floorH;
    const v1 = h / zone.floorH;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[2 * i]!;
      const ay = p[2 * i + 1]!;
      const bx = p[2 * j]!;
      const by = p[2 * j + 1]!;
      const len = Math.hypot(bx - ax, by - ay);
      t.p.push(ax, y0, -ay, bx, y0, -by, bx, y1, -by, ax, y0, -ay, bx, y1, -by, ax, y1, -ay);
      for (let k = 0; k < 6; k++) t.c.push(wall.r, wall.g, wall.b);
      if (windows && len > 2.6) {
        const u = Math.max(1, Math.round(len / BAY));
        t.uv.push(0, v0, u, v0, u, v1, 0, v0, u, v1, 0, v1);
      } else for (let k = 0; k < 6; k++) t.uv.push(PLAIN_U, PLAIN_V);
    }
    const contour: THREE.Vector2[] = [];
    for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(p[2 * i]!, p[2 * i + 1]!));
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
      if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0) [B, C] = [C, B];
      t.p.push(A.x, y1, -A.y, B.x, y1, -B.y, C.x, y1, -C.y);
      for (let q = 0; q < 3; q++) {
        t.c.push(roof.r, roof.g, roof.b);
        t.uv.push(PLAIN_U, PLAIN_V);
      }
    }
  };

  zone.buildings.forEach((b, bi) => {
    const levels = b[0]!;
    const p = b.slice(1);
    const h = levels * zone.floorH + 0.45 + (bi % 5) * 0.1;
    const wall = walls[(bi * 7 + 3) % walls.length]!;
    const roof = levels >= 3 ? roofs[3]! : roofs[(bi * 3) % roofs.length]!;
    extrude(chunk(p[0]!, p[1]!), p, h, wall, roof, true);
  });
  const roofGrey = col('#7D8288');
  for (const k of kiosks) {
    extrude(chunk(k.poly[0]!, k.poly[1]!), k.poly, 2.3, col(KIOSK_COLOURS[k.colour]!), roofGrey, false);
  }

  const material = new THREE.MeshLambertMaterial({ vertexColors: true, map: windowTexture(zone.floorH) });
  return [...chunks.values()].map((t) => {
    const m = meshFrom(t, material);
    m.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(t.uv, 2));
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  });
}

/** Trees further than this from the keke aren't drawn: they are in the haze. */
const TREE_RANGE = 280;
/** The nearest trees are chosen again when the keke has moved this far. */
const TREE_RESORT = 25;

export interface TreeView {
  readonly objects: THREE.Object3D[];
  /** Draws the nearest trees (at most the quality setting's number). Cheap: re-sorts only now and then. */
  update(player: { x: number; y: number }): void;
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
  const slots = Math.max(1, Math.min(max, trees.length));
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: '#6B4A33' }), slots);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: '#FFFFFF' }), slots);
  // The drawn set moves with the keke, so the meshes' own bounds would go stale.
  trunks.frustumCulled = crowns.frustumCulled = false;
  trunks.castShadow = crowns.castShadow = true;
  const greens = TREE_GREENS.map(col);
  const matrices = trees.map((t) => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rotation);
    const s = new THREE.Vector3(t.scale, t.scale * t.stretch, t.scale);
    const p = new THREE.Vector3(t.x, terrain.heightAt(t.x, t.y) - 0.1, -t.y);
    return new THREE.Matrix4().compose(p, q, s);
  });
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
