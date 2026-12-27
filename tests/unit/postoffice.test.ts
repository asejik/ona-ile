import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBuildings } from '../../src/render/world';
import { Obstacles } from '../../src/world/collision';
import {
  PO_BAYS,
  PO_FASCIA,
  PO_NAME,
  depthBehind,
  postOfficeParts,
  yardTraders,
} from '../../src/world/postoffice';
import { fitRect } from '../../src/world/roofs';
import { RoadNetwork } from '../../src/world/roads';
import { Terrain } from '../../src/world/terrain';
import { realZone } from './fixtures';

/** A 28 m by 10 m building whose front faces south (towards -y). */
const m = postOfficeParts(0, 0, 28, 0, 10);
const PARTS = Object.entries(m).filter((e): e is [string, number[]] => Array.isArray(e[1]));

describe('the General Post Office (REAL-1)', () => {
  it('is a light model: no broken corners, no flat triangles, a few thousand triangles at most', () => {
    let count = 0;
    for (const [name, t] of PARTS) {
      expect(t.length % 9, name).toBe(0);
      expect(t.length, name).toBeGreaterThan(0);
      expect(t.every(Number.isFinite), name).toBe(true);
      count += t.length / 9;
      let least = Infinity;
      for (let i = 0; i < t.length; i += 9) {
        const [a, b, c] = [0, 3, 6].map((k) => new THREE.Vector3(...t.slice(i + k, i + k + 3)));
        least = Math.min(least, b!.sub(a!).cross(c!.sub(a!)).length() / 2);
      }
      expect(least, name).toBeGreaterThan(1e-4);
    }
    expect(count).toBeLessThan(3000);
  });

  it('shows its windows, bars and name to the street', () => {
    for (const [name, t] of [
      ['glass', m.glass],
      ['letters', m.letters],
      ['wall', m.wall],
    ] as const)
      for (let i = 0; i < t.length; i += 9) {
        // The y part of the normal: negative is out of the front.
        const [ux, uz] = [t[i + 3]! - t[i]!, t[i + 5]! - t[i + 2]!];
        const [vx, vz] = [t[i + 6]! - t[i]!, t[i + 8]! - t[i + 2]!];
        expect(uz * vx - ux * vz, `${name} ${i / 9}`).toBeLessThan(0);
      }
  });

  it('writes GENERAL POST OFFICE ILORIN on the band under the roof, inside its ends', () => {
    expect(PO_NAME.join(' ')).toBe('GENERAL POST OFFICE ILORIN');
    const xs = m.letters.filter((_, i) => i % 3 === 0);
    const zs = m.letters.filter((_, i) => i % 3 === 2);
    expect(Math.min(...xs)).toBeGreaterThan(1);
    expect(Math.max(...xs)).toBeLessThan(27);
    expect(Math.max(...zs)).toBeLessThan(PO_FASCIA);
    expect(Math.min(...zs)).toBeGreaterThan(7.9);
  });

  it('keeps to its own ground, but for the roof, the flag and the air conditioners', () => {
    expect(PO_BAYS).toBe(7);
    for (const part of [m.frame, m.glass, m.bars, m.wall])
      for (let i = 0; i < part.length; i += 3) {
        expect(part[i]!).toBeGreaterThan(-0.01);
        expect(part[i]!).toBeLessThan(28.01);
        expect(part[i + 1]!).toBeGreaterThan(-0.03);
      }
  });

  it('knows how deep the building is behind either kind of wall', () => {
    const rect = fitRect([0, 0, 28, 0, 28, 10, 0, 10]);
    expect(depthBehind(rect, 0, 0, 28, 0)).toBeCloseTo(10);
    expect(depthBehind(rect, 28, 0, 28, 10)).toBeCloseTo(28);
  });

  it('stands by the Post Office Roundabout, its front to Sulu Gambari Road', () => {
    const zone = realZone();
    expect(zone.models).toHaveLength(1);
    const [bi, [kind, front]] = zone.models[0]!;
    expect(kind).toBe(0);
    const p = zone.buildings[bi]!.slice(1);
    const j = (front + 1) % (p.length / 2);
    const [ax, ay, bx, by] = [p[2 * front]!, p[2 * front + 1]!, p[2 * j]!, p[2 * j + 1]!];
    expect(Math.hypot(bx - ax, by - ay)).toBeGreaterThan(25);
    // No shutters across the front, and the road it faces is Sulu Gambari Road.
    expect(zone.fronts[bi]! & (1 << front)).toBe(0);
    const roads = new RoadNetwork(zone);
    const len = Math.hypot(bx - ax, by - ay);
    const out = [(ax + bx) / 2 + ((by - ay) / len) * 20, (ay + by) / 2 - ((bx - ax) / len) * 20] as const;
    const hit = roads.nearest(...out);
    expect(zone.roads[roads.segments[hit.seg]!.road]!.n).toBe('Sulu Gambari Road');
  });

  it('has open ground before it, with umbrella traders who face the road and leave the way in clear', () => {
    const zone = realZone();
    const [bi, [, i]] = zone.models[0]!;
    const p = zone.buildings[bi]!.slice(1);
    const j = (i + 1) % (p.length / 2);
    const [ax, ay, bx, by] = [p[2 * i]!, p[2 * i + 1]!, p[2 * j]!, p[2 * j + 1]!];
    const solid = new Obstacles(zone);
    const roads = new RoadNetwork(zone);
    const traders = yardTraders(ax, ay, bx, by);
    expect(traders).toHaveLength(5);
    for (const [x, y, h] of traders) {
      expect(solid.collide(x, y, 1.2).hit).toBe(false);
      expect(roads.nearest(x, y).dist).toBeGreaterThan(2);
      // Ahead of them is the road, within 15 m; behind them is the building.
      const ahead = Array.from({ length: 15 }, (_, d) =>
        roads.nearest(x + Math.cos(h) * d, y + Math.sin(h) * d),
      );
      expect(Math.min(...ahead.map((r) => r.dist))).toBeLessThan(0);
      expect(solid.collide(x - Math.cos(h) * 7, y - Math.sin(h) * 7, 0.5).hit).toBe(true);
    }
    // From the road to the doors in the middle: nothing solid, and the traders' tables keep aside.
    const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
    const len = Math.hypot(bx - ax, by - ay);
    for (let t = 2; t < 12; t++) {
      const [x, y] = [mx + ((by - ay) / len) * t, my - ((bx - ax) / len) * t];
      expect(solid.collide(x, y, 1).hit, `${t} m out`).toBe(false);
      for (const [u, v] of traders) expect(Math.hypot(u - x, v - y)).toBeGreaterThan(2);
    }
  });

  it('is drawn in the same two materials as every other building, so it adds no draw calls', () => {
    const zone = realZone();
    const [bi, model] = zone.models[0]!;
    const area = {
      ...zone,
      buildings: [zone.buildings[bi]!],
      fronts: [zone.fronts[bi]!],
      worship: [],
      shops: [],
      models: [[0, model]] as typeof zone.models,
      canopies: [],
      stalls: [],
      walls: [],
      gates: [],
    };
    const mats = { walls: new THREE.MeshLambertMaterial(), shops: new THREE.MeshLambertMaterial() };
    const meshes = buildBuildings(area, 2.9, [], new Terrain(zone.terrain, 250), mats, Infinity);
    expect(meshes.length).toBeLessThanOrEqual(2);
    const tall = new THREE.Box3().setFromObject(meshes[0]!);
    expect(tall.max.y - tall.min.y).toBeGreaterThan(PO_FASCIA);
  });
});
