/** Street furniture that comes with the tiles (REAL-2, M5d): electricity poles, their wires, and speed bumps. */
import * as THREE from 'three';
import { BUMP_H, BUMP_HALF, type SpeedBump } from '../sim/bumps';
import type { Pole } from '../world/poles';
import type { Terrain } from '../world/terrain';
import { WIRE_H, WIRE_SPREAD, powerPoleParts } from './models';
import type { Sight } from './sight';
import { TintedGroup } from './tinted';

/** Room for the poles and bumps in sight (see street.test.ts for how many there are). */
export const POLES_MAX = 260;
export const BUMPS_MAX = 120;
/** How far a wire hangs at its middle, and the straight pieces it is drawn in. */
const SAG = 0.55;
const PIECES = 4;
const WIRE = '#3A342D';

/** One bump across a road 1 m wide: a low arch, painted in bands so it reads from a keke. */
function bumpGeometry(): THREE.BufferGeometry {
  const BANDS = 8;
  const ARC = [-1, -0.6, 0, 0.6, 1];
  const pos: number[] = [];
  const colour: number[] = [];
  const [pale, dark] = [new THREE.Color('#E3C65A'), new THREE.Color('#3B342D')];
  const point = (a: number, z: number) => [a * BUMP_HALF, BUMP_H * (1 - a * a) + 0.015, z];
  for (let b = 0; b < BANDS; b++) {
    const [z0, z1] = [b / BANDS - 0.5, (b + 1) / BANDS - 0.5];
    const c = b % 2 ? dark : pale;
    for (let i = 0; i < ARC.length - 1; i++) {
      const [p, q] = [ARC[i]!, ARC[i + 1]!];
      for (const v of [point(p, z0), point(p, z1), point(q, z1), point(p, z0), point(q, z1), point(q, z0)]) {
        pos.push(...v);
        colour.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  g.computeVertexNormals();
  return g;
}

export interface StreetView {
  readonly objects: THREE.Object3D[];
  /** The poles and bumps there are now: those of the furnished tiles. */
  set(poles: readonly Pole[], bumps: readonly SpeedBump[]): void;
  /** Draws those in sight. Call once a frame. */
  update(): void;
}

export function buildStreet(terrain: Terrain, sight: Sight): StreetView {
  const posts = new TintedGroup(powerPoleParts(), POLES_MAX);
  // Thin poles: their shadows cost a draw call and hardly show.
  posts.mesh.castShadow = false;
  let placed: { x: number; y: number; at: THREE.Matrix4 }[] = [];
  const wires = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: WIRE }),
  );
  wires.frustumCulled = false;
  const bumps = new THREE.InstancedMesh(
    bumpGeometry(),
    new THREE.MeshLambertMaterial({ vertexColors: true }),
    BUMPS_MAX,
  );
  bumps.receiveShadow = true;
  bumps.frustumCulled = false;
  bumps.count = 0;
  bumps.visible = false;

  const setWires = (poles: readonly Pole[]) => {
    const standing = new Set(poles);
    const pos: number[] = [];
    for (const p of poles) {
      if (!p.next || !standing.has(p.next)) continue;
      const q = p.next;
      const [ga, gb] = [terrain.heightAt(p.x, p.y), terrain.heightAt(q.x, q.y)];
      for (const side of [-WIRE_SPREAD, 0, WIRE_SPREAD]) {
        const up = side ? WIRE_H : 8.1;
        const at = (t: number) => {
          // Off each pole's own arm (its +z is to the right of the road).
          const x =
            p.x + Math.sin(p.h) * side + (q.x + Math.sin(q.h) * side - p.x - Math.sin(p.h) * side) * t;
          const y =
            p.y - Math.cos(p.h) * side + (q.y - Math.cos(q.h) * side - p.y + Math.cos(p.h) * side) * t;
          return [x, ga + (gb - ga) * t + up - SAG * 4 * t * (1 - t), -y];
        };
        for (let i = 0; i < PIECES; i++) pos.push(...at(i / PIECES), ...at((i + 1) / PIECES));
      }
    }
    wires.geometry.dispose();
    wires.geometry = new THREE.BufferGeometry();
    wires.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wires.visible = pos.length > 0;
  };

  const [along, up, across, place] = [0, 1, 2, 3].map(() => new THREE.Vector3()) as [
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
  ];
  const m = new THREE.Matrix4();

  return {
    objects: [posts.mesh, wires, bumps],
    set(poles, list) {
      placed = poles.map((p) => ({
        x: p.x,
        y: p.y,
        at: new THREE.Matrix4().makeRotationY(p.h).setPosition(p.x, terrain.heightAt(p.x, p.y), -p.y),
      }));
      setWires(poles);
      bumps.count = Math.min(BUMPS_MAX, list.length);
      bumps.visible = bumps.count > 0;
      for (let i = 0; i < bumps.count; i++) {
        const b = list[i]!;
        // Lying on the road, whichever way it slopes.
        const right = b.h - Math.PI / 2;
        along.set(Math.cos(b.h), terrain.grade(b.x, b.y, b.h), -Math.sin(b.h));
        across.set(Math.cos(right), terrain.grade(b.x, b.y, right), -Math.sin(right));
        up.crossVectors(across, along).normalize();
        m.makeBasis(along, up, across.multiplyScalar(b.hw * 2));
        m.setPosition(place.set(b.x, terrain.heightAt(b.x, b.y), -b.y));
        bumps.setMatrixAt(i, m);
      }
      bumps.instanceMatrix.needsUpdate = true;
    },
    update() {
      for (const p of placed) if (sight.sees(p.x, p.y)) posts.add(p.at, '#FFFFFF');
      posts.flush();
    },
  };
}
