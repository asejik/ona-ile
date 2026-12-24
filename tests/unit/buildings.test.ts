import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBuildings } from '../../src/render/world';
import { RoadNetwork } from '../../src/world/roads';
import { Terrain } from '../../src/world/terrain';
import type { ZoneArea } from '../../src/world/zone';
import { realZone } from './fixtures';

const FLOOR_H = 2.9;
const materials = { walls: new THREE.MeshLambertMaterial(), shops: new THREE.MeshLambertMaterial() };

/** A 40 m long, one-storey building along x on ground that climbs `rise` metres over it. */
function onSlope(rise: number, fronts = 0) {
  const step = 40;
  const h: number[] = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) h.push((i - 1) * rise);
  const terrain = new Terrain({ x0: -40, y0: -40, step, cols: 4, rows: 4, attribution: '', h }, 250);
  const area = {
    buildings: [[1, 0, 0, 40, 0, 40, 12, 0, 12]],
    fronts: [fronts],
    worship: [],
    canopies: [],
    stalls: [],
    walls: [],
    gates: [],
  } as unknown as ZoneArea;
  const meshes = buildBuildings(area, FLOOR_H, [], terrain, materials, Infinity);
  const points = meshes.map((m) => {
    const p = m.geometry.getAttribute('position');
    const uv = m.geometry.getAttribute('uv');
    return Array.from({ length: p.count }, (_, i) => ({
      x: p.getX(i),
      y: p.getY(i),
      z: p.getZ(i),
      v: uv.getY(i),
    }));
  });
  return { terrain, walls: points[0]!, shops: points[1] };
}

describe('buildings on a slope', () => {
  for (const rise of [0, 0.8, 3]) {
    it(`stand clear of the hill and reach the ground (${rise} m over 40 m)`, () => {
      const { terrain, walls } = onSlope(rise);
      expect(terrain.heightAt(40, 6) - terrain.heightAt(0, 6)).toBeCloseTo(rise, 5);
      for (const x of [0, 40]) {
        const ys = walls.filter((p) => Math.abs(p.x - x) < 0.01).map((p) => p.y);
        const ground = terrain.heightAt(x, 6);
        // A full storey shows above the ground at both ends, and no end floats.
        expect(Math.max(...ys)).toBeGreaterThan(ground + FLOOR_H);
        expect(Math.min(...ys)).toBeLessThan(ground);
        expect(Math.min(...ys)).toBeGreaterThan(ground - 0.5);
      }
    });
  }

  it('shop fronts come down to the ground on a gentle slope', () => {
    const { terrain, shops } = onSlope(0.8, 1);
    const low = shops!.filter((p) => p.x < 0.01).map((p) => p.y);
    expect(Math.min(...low)).toBeLessThan(terrain.heightAt(0, 0));
  });
});

describe('zone 1', () => {
  it('has no building across a road, whatever its corners do', () => {
    const zone = realZone();
    const roads = new RoadNetwork(zone);
    const on: string[] = [];
    for (const b of zone.buildings) {
      const n = (b.length - 1) / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [ax, ay, bx, by] = [b[1 + 2 * i]!, b[2 + 2 * i]!, b[1 + 2 * j]!, b[2 + 2 * j]!];
        const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
        for (let k = 0; k < parts; k++) {
          const [x, y] = [ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts];
          if (roads.nearest(x, y).dist < -0.3) on.push(`${b[1]},${b[2]}`);
        }
      }
    }
    expect(on).toEqual([]);
  });
});
