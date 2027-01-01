/**
 * The people in 3D (M5): loads a figure sculpted by tools/sculpt and gives it what everybody does: breathing,
 * blinking, changing face, nodding or shaking the head, and turning to somebody. With the loader it is in its own
 * script file, fetched only for a scene they are in.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Mood } from '../story/looks';
import { VERTEX_COLOURS } from './models';

export interface PersonView {
  readonly object: THREE.Object3D;
  /** The face they make from now on. */
  feel(mood: Mood): void;
  /** They start to speak: the face for it, and a small nod, or a slow shake of the head when annoyed. */
  speak(mood: Mood): void;
  /** Turns the head this far to their left, in radians. 0 looks at Ayo. */
  look(turn: number): void;
  /** Call once a frame. `still`: with reduced motion they stand without moving. */
  update(dt: number, still: boolean): void;
  dispose(): void;
}

export interface Manner {
  /** The name of the mesh in the file. */
  name: string;
  /** Which of the file's faces shows each mood; a mood left out is the face they were sculpted with. */
  faces: Partial<Record<Mood, string>>;
  /** How far the lids hang with a face, in radians. */
  lids?: Record<string, number>;
  /** Seconds ahead of the others, so that two people don't breathe and blink together. */
  ahead?: number;
  /** What only this person does. `time` is how long the scene has played. */
  own?: (bone: (name: string) => THREE.Object3D) => (time: number) => void;
}

/** Seconds between blinks, over and over, how long one takes, and how far the lids turn. */
const BLINKS = [2.1, 3.7, 0.4, 4.6, 3.1];
const BLINK_S = 0.17;
const LIDS_SHUT = 1.25;
const NOD_S = 0.7;
/** A shake of the head: how long, how far and how many times to and fro. */
const SHAKE = { seconds: 1.7, reach: 0.2, times: 2 };
/** How fast a face changes and a head turns: most of the way in about a third of a second. */
const FACE_RATE = 7;
const TURN_RATE = 5;

/** How shut the eyes are at `time`, 0 to 1. */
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

export async function loadPerson(url: string, manner: Manner): Promise<PersonView> {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`${manner.name} did not load: ${answer.status}`);
  // Packed by the tool, because the host sends such files as they are.
  const file = await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const { scene: object } = await new GLTFLoader().parseAsync(file, '');
  const mesh = object.getObjectByName(manner.name) as THREE.SkinnedMesh;
  (mesh.material as THREE.Material).dispose();
  mesh.material = VERTEX_COLOURS;
  mesh.castShadow = mesh.receiveShadow = true;
  // They move by their bones, which the box three.js would check them by does not follow.
  mesh.frustumCulled = false;
  const bone = (name: string) => object.getObjectByName(name)!;
  const [chest, head, lids] = [bone('chest'), bone('head'), bone('lids')];
  const own = manner.own?.(bone);
  const shown = mesh.morphTargetInfluences!;
  const faces = Object.entries(mesh.morphTargetDictionary!);
  let mood: Mood = 'happy';
  let turn = 0;
  let turned = 0;
  let nodded = Infinity;
  let shook = Infinity;
  let played = 0;
  return {
    object,
    feel(next) {
      mood = next;
    },
    speak(next) {
      mood = next;
      if (next === 'annoyed') shook = 0;
      else nodded = 0;
    },
    look(next) {
      turn = next;
    },
    update(dt, still) {
      played = still ? 0 : played + dt;
      nodded = still ? Infinity : nodded + dt;
      shook = still ? Infinity : shook + dt;
      const ease = (rate: number) => (still ? 1 : 1 - Math.exp(-rate * dt));
      let hang = 0;
      for (const [name, i] of faces) {
        shown[i]! += ((manner.faces[mood] === name ? 1 : 0) - shown[i]!) * ease(FACE_RATE);
        hang += shown[i]! * (manner.lids?.[name] ?? 0);
      }
      turned += (turn - turned) * ease(TURN_RATE);
      const time = still ? 0 : played + (manner.ahead ?? 0);
      chest.rotation.x = Math.sin(time * 1.6) * 0.012;
      const nod = nodded < NOD_S ? Math.sin((nodded / NOD_S) * Math.PI) * 0.13 : 0;
      const part = shook / SHAKE.seconds;
      const shake =
        part < 1 ? Math.sin(part * SHAKE.times * 2 * Math.PI) * Math.sin(part * Math.PI) * SHAKE.reach : 0;
      head.rotation.set(
        Math.sin(time * 1.6 - 0.6) * 0.014 + nod,
        Math.sin(time * 0.45) * 0.06 + turned + shake,
        Math.sin(time * 0.8) * 0.025,
      );
      lids.rotation.x = Math.max(blinkAt(time) * LIDS_SHUT, hang);
      own?.(played);
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.skeleton.dispose();
    },
  };
}
