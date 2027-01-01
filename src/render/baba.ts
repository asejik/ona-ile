/**
 * Baba in 3D (M5): loads the figure `npm run baba` sculpts (tools/sculpt/baba.ts) and moves it: he waves, breathes
 * and blinks. In its own script file with the loader, fetched only for a scene he is in.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Mood } from '../story/looks';
import babaUrl from './baba.bin?url';
import { VERTEX_COLOURS } from './models';

export interface BabaView {
  readonly object: THREE.Object3D;
  /** The face he makes from now on. */
  feel(mood: Mood): void;
  /** A small nod, as he starts to speak. */
  nod(): void;
  /** Call once a frame. `still`: with reduced motion he stands without moving. */
  update(dt: number, still: boolean): void;
  dispose(): void;
}

/** How his right arm turns, in radians: hanging, and raised to wave. He is sculpted half way between the two. */
const REST = { arm: 0.55, forearm: 0.62, twist: 0.5 };
const RAISED = { arm: -0.45, forearm: -1.05, twist: 0 };
/** He waves from and until these many seconds into the scene, this fast and this far. */
const WAVE = { from: 0.5, until: 3.6, speed: 9, reach: 0.26 };
/** Seconds between blinks, over and over, how long one takes, and how far his lids turn. */
const BLINKS = [2.1, 3.7, 0.4, 4.6, 3.1];
const BLINK_S = 0.17;
const LIDS_SHUT = 1.25;
/** How far his lids hang when he is sad. */
const LIDS_SAD = 0.16;
const NOD_S = 0.7;
/** How fast his face changes: most of the way in about a third of a second. */
const FACE_RATE = 7;

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** How shut his eyes are at `time`, 0 to 1. */
export function blinkAt(time: number): number {
  let t = time % BLINKS.reduce((sum, gap) => sum + gap + BLINK_S, 0);
  for (const gap of BLINKS) {
    t -= gap;
    if (t < 0) return 0;
    if (t < BLINK_S) return Math.sin((t / BLINK_S) * Math.PI);
    t -= BLINK_S;
  }
  return 0;
}

export async function loadBaba(): Promise<BabaView> {
  const answer = await fetch(babaUrl);
  if (!answer.ok || !answer.body) throw new Error(`Baba did not load: ${answer.status}`);
  // Packed by the tool, because the host sends such files as they are.
  const file = await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { scene: object } = await new GLTFLoader().parseAsync(file, '');
  const mesh = object.getObjectByName('baba') as THREE.SkinnedMesh;
  (mesh.material as THREE.Material).dispose();
  mesh.material = VERTEX_COLOURS;
  mesh.castShadow = mesh.receiveShadow = true;
  // He moves by his bones, which the box three.js would check him by does not follow.
  mesh.frustumCulled = false;
  const bone = (name: string) => object.getObjectByName(name)!;
  const [chest, head, lids, arm, forearm] = ['chest', 'head', 'lids', 'arm', 'forearm'].map(bone) as [
    THREE.Object3D,
    THREE.Object3D,
    THREE.Object3D,
    THREE.Object3D,
    THREE.Object3D,
  ];
  const faces = mesh.morphTargetInfluences!;
  const at = mesh.morphTargetDictionary!;
  let mood: Mood = 'happy';
  let nodded = Infinity;
  let time = 0;
  return {
    object,
    feel(next) {
      mood = next;
    },
    nod() {
      nodded = 0;
    },
    update(dt, still) {
      time = still ? 0 : time + dt;
      nodded = still ? Infinity : nodded + dt;
      const ease = still ? 1 : 1 - Math.exp(-FACE_RATE * dt);
      // He has no annoyed face yet: he is calm instead.
      const sad = at.sad!;
      const calm = at.calm!;
      faces[sad]! += ((mood === 'sad' ? 1 : 0) - faces[sad]!) * ease;
      faces[calm]! += ((mood === 'calm' || mood === 'annoyed' ? 1 : 0) - faces[calm]!) * ease;
      const up = smooth((time - WAVE.from) / 0.6) * smooth((WAVE.until - time) / 0.8);
      const between = (key: keyof typeof REST) => REST[key] + (RAISED[key] - REST[key]) * up;
      arm.rotation.z = between('arm') + Math.sin(time * 1.6 - 0.4) * 0.012;
      forearm.rotation.z = between('forearm') + Math.sin(time * WAVE.speed) * WAVE.reach * up;
      forearm.rotation.y = between('twist');
      chest.rotation.x = Math.sin(time * 1.6) * 0.012;
      const nod = nodded < NOD_S ? Math.sin((nodded / NOD_S) * Math.PI) * 0.13 : 0;
      head.rotation.set(
        Math.sin(time * 1.6 - 0.6) * 0.014 + nod,
        Math.sin(time * 0.45) * 0.06,
        Math.sin(time * 0.8) * 0.025,
      );
      lids.rotation.x = Math.max(blinkAt(time) * LIDS_SHUT, faces[sad]! * LIDS_SAD);
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.skeleton.dispose();
    },
  };
}
