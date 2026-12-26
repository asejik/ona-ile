/**
 * Traffic in 3D (REAL-2): each kind is drawn as one group of instances in their own colours, and the
 * riders are one more group. However much traffic there is, it is five draw calls (and five for the shadows), so
 * the graphics setting can add vehicles within the budget.
 */
import * as THREE from 'three';
import type { Npc, NpcKind } from '../sim/traffic';
import type { Terrain } from '../world/terrain';
import { TINT, busParts, carParts, kekeParts, okadaParts, personParts, type Part } from './models';
import { TintedGroup } from './tinted';

/** Each kind's own colours: a keke's roof, the others' bodywork. */
const COLOURS: Record<NpcKind, string[]> = {
  keke: ['#1D3B2C', '#2C2C2C', '#5B2B1F'],
  car: ['#F1F1EE', '#B9BCC0', '#6D1F2B', '#24477A', '#1B1B1B', '#B08A3E', '#E3E1DA'],
  okada: ['#B3261E', '#1F3F7A', '#1B1B1B', '#2E7D4F', '#C9971A'],
  bus: ['#F1F1EE', '#2F5D8A', '#D9C27A', '#6D1F2B'],
};
const PARTS: Record<NpcKind, Part[]> = {
  keke: kekeParts(TINT),
  car: carParts(TINT),
  okada: okadaParts(TINT),
  bus: busParts(TINT),
};
const SHIRTS = ['#3D6FB6', '#E2E2DC', '#7B3F2B', '#2E7D4F'];
/** Where the driver sits, ahead of the middle and up; those inside a car or bus aren't drawn. */
const SEAT: Partial<Record<NpcKind, [ahead: number, up: number]>> = { keke: [0.42, 0], okada: [-0.22, 0.2] };

export interface TrafficView {
  readonly objects: THREE.Object3D[];
  /** Moves the models to their vehicles. Call once a frame. */
  update(player: { x: number; y: number }): void;
}

/** `within`: vehicles further than this from the player are lost in the haze, so they aren't drawn. */
export function buildTraffic(npcs: Npc[], terrain: Terrain, within: number): TrafficView {
  const kinds = new Map<NpcKind, TintedGroup>();
  for (const { kind } of npcs)
    if (!kinds.has(kind))
      kinds.set(kind, new TintedGroup(PARTS[kind], npcs.filter((n) => n.kind === kind).length));
  const seated = npcs.filter((n) => SEAT[n.kind]).length;
  const riders = new TintedGroup(personParts(TINT, { seated: true }), Math.max(1, seated));
  const groups = [...kinds.values(), riders];

  const at = new THREE.Matrix4();
  const seat = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const angles = new THREE.Euler();
  const place = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const pick = (list: string[], n: Npc) => list[n.colour % list.length]!;

  return {
    objects: groups.map((g) => g.mesh),
    update(player) {
      for (const n of npcs) {
        if (Math.hypot(n.x - player.x, n.y - player.y) > within) continue;
        // Facing its heading, nose up going uphill (world y north is Three.js -z).
        turn.setFromEuler(angles.set(0, n.h, Math.atan(terrain.grade(n.x, n.y, n.h, n.level))));
        at.compose(place.set(n.x, terrain.heightAt(n.x, n.y, n.level), -n.y), turn, one);
        kinds.get(n.kind)!.add(at, pick(COLOURS[n.kind], n));
        const s = SEAT[n.kind];
        if (s) riders.add(at.multiply(seat.makeTranslation(s[0], s[1], 0)), pick(SHIRTS, n));
      }
      for (const g of groups) g.flush();
    },
  };
}
