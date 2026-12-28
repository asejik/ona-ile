/** Traders' tables under umbrellas and zinc sheds (REAL-2, M5c): three groups of instances, each in its own colours. */
import * as THREE from 'three';
import type { Stall } from '../world/roadside';
import type { Terrain } from '../world/terrain';
import { foodStallParts, shedStallParts, umbrellaStallParts } from './models';
import type { Sight } from './sight';
import { TintedGroup } from './tinted';

const CLOTHS = ['#C0392B', '#2F7FC1', '#E0B92F', '#3A9A5B', '#E67E22', '#F2EDE0'];
const GOODS = ['#D9822B', '#C0392B', '#6B8E3A', '#E8C547', '#7A4B2A'];
const AKARA = '#A8652A';
/** Room for the stalls of each kind in sight (see roadside.test.ts for how many there are). */
export const STALLS_MAX = 140;

export interface StallsView {
  readonly objects: THREE.Object3D[];
  /** The stalls there are now: those of the furnished tiles. */
  set(stalls: readonly Stall[]): void;
  /** Draws those in sight. Call once a frame. */
  update(): void;
}

export function buildStalls(terrain: Terrain, sight: Sight): StallsView {
  const umbrellas = new TintedGroup(umbrellaStallParts(), STALLS_MAX);
  const sheds = new TintedGroup(shedStallParts(), STALLS_MAX);
  const food = new TintedGroup(foodStallParts(), STALLS_MAX);
  let placed: {
    x: number;
    y: number;
    group: TintedGroup;
    at: THREE.Matrix4;
    cloth: string;
    goods: string;
  }[] = [];
  return {
    objects: [umbrellas.mesh, sheds.mesh, food.mesh],
    set(stalls) {
      placed = stalls.map((s) => ({
        x: s.x,
        y: s.y,
        group: s.food ? food : s.shed ? sheds : umbrellas,
        at: new THREE.Matrix4().makeRotationY(s.h).setPosition(s.x, terrain.heightAt(s.x, s.y), -s.y),
        cloth: CLOTHS[Math.floor(s.look * CLOTHS.length)]!,
        goods: s.food ? AKARA : GOODS[Math.floor(((s.look * 131) % 1) * GOODS.length)]!,
      }));
    },
    update() {
      for (const p of placed) if (sight.sees(p.x, p.y)) p.group.add(p.at, p.cloth, p.goods);
      umbrellas.flush();
      sheds.flush();
      food.flush();
    },
  };
}
