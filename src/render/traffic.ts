/**
 * Traffic in 3D (REAL-2): each kind is drawn as one group of instances, a mesh in the vehicle's own colour and a
 * mesh for the rest, and the riders are one more group. However much traffic there is, it is ten draw calls (and
 * ten for the shadows), so the graphics setting can add vehicles within the budget.
 */
import * as THREE from 'three';
import type { Npc, NpcKind } from '../sim/traffic';
import type { Terrain } from '../world/terrain';
import {
  TINT,
  busParts,
  carParts,
  kekeParts,
  mergeParts,
  okadaParts,
  personParts,
  type Part,
} from './models';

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

/** Instances of a model: the parts marked TINT in each one's own colour, the rest as they are. */
class Group {
  readonly meshes: THREE.InstancedMesh[];
  private readonly colour = new THREE.Color();
  private count = 0;

  constructor(parts: Part[], size: number, material: THREE.Material) {
    this.meshes = [true, false].map((own) => {
      const mesh = new THREE.InstancedMesh(
        mergeParts(parts.filter((p) => (p[1] === TINT) === own)),
        material,
        size,
      );
      mesh.castShadow = true;
      // The instances move every frame, so the group has no bounds to cull it by.
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      return mesh;
    });
    for (let i = 0; i < size; i++) this.meshes[0]!.setColorAt(i, this.colour);
  }

  add(matrix: THREE.Matrix4, colour: string): void {
    for (const mesh of this.meshes) mesh.setMatrixAt(this.count, matrix);
    this.meshes[0]!.setColorAt(this.count++, this.colour.set(colour));
  }

  /** Sends what was added since the last call to be drawn. */
  flush(): void {
    for (const mesh of this.meshes) {
      mesh.count = this.count;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.meshes[0]!.instanceColor!.needsUpdate = true;
    this.count = 0;
  }
}

export interface TrafficView {
  readonly objects: THREE.Object3D[];
  /** Moves the models to their vehicles. Call once a frame. */
  update(player: { x: number; y: number }): void;
}

/** `within`: vehicles further than this from the player are lost in the haze, so they aren't drawn. */
export function buildTraffic(npcs: Npc[], terrain: Terrain, within: number): TrafficView {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const kinds = new Map<NpcKind, Group>();
  for (const { kind } of npcs)
    if (!kinds.has(kind))
      kinds.set(kind, new Group(PARTS[kind], npcs.filter((n) => n.kind === kind).length, material));
  const seated = npcs.filter((n) => SEAT[n.kind]).length;
  const riders = new Group(personParts(TINT, { seated: true }), Math.max(1, seated), material);
  const groups = [...kinds.values(), riders];

  const at = new THREE.Matrix4();
  const seat = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const angles = new THREE.Euler();
  const place = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const pick = (list: string[], n: Npc) => list[n.colour % list.length]!;

  return {
    objects: groups.flatMap((g) => g.meshes),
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
