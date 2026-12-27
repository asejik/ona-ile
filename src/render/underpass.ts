/**
 * GERI-1: the underpasses' pieces in tile (col, row): the cutting's concrete floor beside the road, its retaining
 * walls with a rail along the top, and the bridges over it. The roads themselves, down there and on the bridges,
 * are drawn by the road layers, and the ground's mesh has an opening for the cutting (see world.ts).
 */
import * as THREE from 'three';
import { lineDist, offsetLine, PARAPET } from '../world/rivers';
import type { Terrain } from '../world/terrain';
import { UNDER_DECK, type Underpasses } from '../world/underpass';
import { sharedMaterial, slabTop } from './world';

type Pt = readonly [number, number];

let material: THREE.MeshLambertMaterial | null = null;

export function buildUnderpassTile(
  under: Underpasses,
  terrain: Terrain,
  tileCol: number,
  tileRow: number,
  size: number,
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
