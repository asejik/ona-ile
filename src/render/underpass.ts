/**
 * GERI-1: the underpasses' pieces in tile (col, row): the cutting's concrete floor beside the road, its retaining
 * walls with a rail along the top, and the bridges over it; and round it the solar street lights and the lawn's iron
 * rails (dressing.ts), all in one mesh. The roads themselves, down there and on the bridges,
 * are drawn by the road layers, and the ground's mesh has an opening for the cutting (see world.ts).
 */
import * as THREE from 'three';
import { LAWN_TOP, lawnRails, lawns, underpassLamps } from '../world/dressing';
import { boxCorners, prism } from '../world/landmarks';
import type { Island } from '../world/props';
import { lineDist, offsetLine, PARAPET } from '../world/rivers';
import type { Terrain } from '../world/terrain';
import { UNDER_DECK, type Underpasses } from '../world/underpass';
import { sharedMaterial, slabTop } from './world';

type Pt = readonly [number, number];

/** A street light's height. */
const LAMP_H = 5.6;

let material: THREE.MeshLambertMaterial | null = null;

export function buildUnderpassTile(
  under: Underpasses,
  terrain: Terrain,
  tileCol: number,
  tileRow: number,
  size: number,
  islands: readonly Island[],
): THREE.Mesh | null {
  if (!under.list.length) return null;
  const pos: number[] = [];
  const col: number[] = [];
  const concrete = new THREE.Color('#A29D94');
  const paint = new THREE.Color('#DCD6C8');
  // Every face looks outwards, away from the concrete: shadows are worked out a little in front of a face, so one
  // that looked inwards would be in its own shade.
  const quad = (c: THREE.Color, ...q: [number, number, number][]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [x, y, h] = q[k]!;
      pos.push(x, h, -y);
      col.push(c.r, c.g, c.b);
    }
  };
  const mine = (a: Pt, b: Pt) =>
    Math.floor((a[0] + b[0]) / 2 / size) === tileCol && Math.floor((a[1] + b[1]) / 2 / size) === tileRow;
  const road = (p: Pt) => terrain.heightAt(p[0], p[1], 1);
  const ground = (p: Pt) => terrain.underFlyover(p[0], p[1]);

  for (const c of under.list) {
    const left = offsetLine(c.pts, c.hw);
    const right = offsetLine(c.pts, -c.hw);
    const inOther = (p: Pt) => under.list.some((o) => o !== c && lineDist(p[0], p[1], o.pts) < o.hw - 0.05);
    for (let k = 1; k < c.pts.length; k++) {
      if (Math.max(c.depth[k - 1]!, c.depth[k]!) <= 0 || !mine(c.pts[k - 1]!, c.pts[k]!)) continue;
      const [l0, l1, r0, r1] = [left[k - 1]!, left[k]!, right[k - 1]!, right[k]!];
      slabTop(pos, col, concrete, [l0, r0, r1, l1], terrain, road);
      for (const [a, b] of [
        [l0, l1],
        [r1, r0],
      ] as const) {
        if (inOther(a) && inOther(b)) continue;
        quad(concrete, [...a, road(a) - 0.05], [...b, road(b) - 0.05], [...b, ground(b)], [...a, ground(a)]);
      }
    }
  }

  for (const b of under.crossings) {
    const left = offsetLine(b.pts, b.hw);
    const right = offsetLine(b.pts, -b.hw);
    for (let k = 1; k < b.pts.length; k++) {
      const [l0, l1, r0, r1] = [left[k - 1]!, left[k]!, right[k - 1]!, right[k]!];
      if (!mine(b.pts[k - 1]!, b.pts[k]!)) continue;
      // Only over the cutting: beyond it the road is on the ground.
      if (![l0, l1, r0, r1, b.pts[k]!].some((p) => under.near(p[0], p[1], 0.5))) continue;
      slabTop(pos, col, concrete, [l0, r0, r1, l1], terrain, (p) => ground(p) - 0.01);
      for (const [a, c] of [
        [l0, l1],
        [r1, r0],
      ] as const)
        quad(
          concrete,
          [...a, ground(a)],
          [...c, ground(c)],
          [...c, ground(c) - UNDER_DECK],
          [...a, ground(a) - UNDER_DECK],
        );
      const low = ([l0, l1, r1, r0] as const).map((p): [number, number, number] => [
        ...p,
        ground(p) - UNDER_DECK,
      ]);
      quad(concrete, ...low);
    }
  }

  const t = PARAPET.thick / 2;
  for (const run of [...under.rails, ...under.bridgeRails]) {
    const a = offsetLine(run, t);
    const c = offsetLine(run, -t);
    const lo = run.map((p) => ground(p) - 0.05);
    const hi = run.map((p) => ground(p) + PARAPET.height);
    for (let k = 1; k < run.length; k++) {
      if (!mine(run[k - 1]!, run[k]!)) continue;
      const [i, j] = [k - 1, k];
      quad(paint, [...a[j]!, lo[j]!], [...a[i]!, lo[i]!], [...a[i]!, hi[i]!], [...a[j]!, hi[j]!]);
      quad(paint, [...c[i]!, lo[i]!], [...c[j]!, lo[j]!], [...c[j]!, hi[j]!], [...c[i]!, hi[i]!]);
      quad(paint, [...c[i]!, hi[i]!], [...c[j]!, hi[j]!], [...a[j]!, hi[j]!], [...a[i]!, hi[i]!]);
    }
    for (const k of [0, run.length - 1]) {
      if (!mine(run[k]!, run[k]!)) continue;
      const [e, f] = k ? [c, a] : [a, c];
      quad(paint, [...e[k]!, lo[k]!], [...f[k]!, lo[k]!], [...f[k]!, hi[k]!], [...e[k]!, hi[k]!]);
    }
  }

  /** Triangles of [x, y, height] above `base`, as landmarks.ts makes them. */
  const solid = (c: THREE.Color, tris: number[], base: number) => {
    for (let k = 0; k < tris.length; k += 3) {
      pos.push(tris[k]!, base + tris[k + 2]!, -tris[k + 1]!);
      col.push(c.r, c.g, c.b);
    }
  };
  /** The lawn's top, which is tilted with the ground (buildIslands). */
  const lawn = (i: Island, x: number, y: number) => {
    const [nx, ny, nz] = terrain.normal(i.x, i.y);
    return terrain.heightAt(i.x, i.y) + (LAWN_TOP - nx * (x - i.x) - ny * (y - i.y)) / nz;
  };
  const iron = new THREE.Color('#3F4A45');
  for (const i of lawns(islands))
    for (const run of lawnRails(under, i))
      for (let k = 1; k < run.length; k++) {
        const [a, b] = [run[k - 1]!, run[k]!];
        if (!mine(a, b)) continue;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        const h = (p: Pt, z: number): [number, number, number] => [...p, lawn(i, p[0], p[1]) + z];
        if (k % 2 || k === run.length - 1) {
          const p = k % 2 ? a : b;
          solid(iron, prism(boxCorners([...p, ux, uy, 0.04, 0.04]), -0.3, 1), lawn(i, p[0], p[1]));
        }
        // Two flat bars: the material shows both sides.
        for (const z of [0.42, 0.88]) quad(iron, h(a, z), h(b, z), h(b, z + 0.08), h(a, z + 0.08));
      }

  const [pole, panel, head] = ['#B9BDC1', '#22344F', '#F2EDE0'].map((c) => new THREE.Color(c)) as [
    THREE.Color,
    THREE.Color,
    THREE.Color,
  ];
  for (const s of underpassLamps(under, islands)) {
    if (!mine([s.x, s.y], [s.x, s.y])) continue;
    const base = s.island ? lawn(s.island, s.x, s.y) : ground([s.x, s.y]) + PARAPET.height;
    const [ux, uy] = [Math.cos(s.h), Math.sin(s.h)];
    /** A box `out` metres along the arm. */
    const box = (out: number, a: number, b: number, z0: number, z1: number) =>
      prism(boxCorners([s.x + ux * out, s.y + uy * out, ux, uy, a, b]), z0, z1, true);
    solid(pole, box(0, 0.07, 0.07, -0.3, LAMP_H), base);
    solid(pole, box(0.75, 0.75, 0.04, LAMP_H - 0.5, LAMP_H - 0.42), base);
    solid(head, box(1.5, 0.32, 0.13, LAMP_H - 0.55, LAMP_H - 0.45), base);
    // The panel on top, tilted towards the south (the sun).
    const corner = (x: number, y: number, z: number): [number, number, number] => [
      s.x + x,
      s.y + y,
      base + LAMP_H + z,
    ];
    const [e, n] = [0.55, 0.36];
    const [lo, hi] = [0.02, 0.24];
    quad(panel, corner(-e, -n, lo), corner(e, -n, lo), corner(e, n, hi), corner(-e, n, hi));
    quad(
      pole,
      corner(-e, n, hi - 0.03),
      corner(e, n, hi - 0.03),
      corner(e, -n, lo - 0.03),
      corner(-e, -n, lo - 0.03),
    );
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  material ??= sharedMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'underpasses';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
