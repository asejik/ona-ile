/**
 * People on foot in 3D (REAL-2, M5c): two figures, one in trousers and one in a wrapper, each drawn as one group
 * of instances in its own colours. Their legs and arms swing with the metres they have walked.
 */
import * as THREE from 'three';
import type { Person } from '../sim/people';
import type { Terrain } from '../world/terrain';
import { headTrayParts, walkerParts } from './models';
import type { Sight } from './sight';
import { TintedGroup } from './tinted';

/** Everyday Ilorin clothes: plain and ankara colours, with a cap or head tie to match. */
const TOPS = ['#F4F1E6', '#3D6FB6', '#B5402F', '#2E7D4F', '#C9971A', '#6B4FA0', '#7FB3C8', '#8A5236'];
const TROUSERS = ['#2B2B33', '#4A3B2E', '#F4F1E6', '#34507A'];
const WRAPPERS = ['#8E2F4B', '#1F5F5B', '#C46A1E', '#3B3F8C', '#6E7F2A', '#B5402F'];
/** Metres walked in one full stride (left and right), and how far the legs swing. */
const STRIDE = 1.4;
const SWING = 0.55;
/** Seconds over which someone who comes in (far off, in the haze) grows to full size. */
const GROW = 1.2;
/** What they carry on their heads. */
const GOODS = ['#D9822B', '#C0392B', '#E8C547', '#6B8E3A', '#EFE6D2'];
/** The part of those in wrappers who carry a load. */
const LOADS = 0.2;

export interface PeopleView {
  readonly objects: THREE.Object3D[];
  /** Moves the figures to their people. Call once a frame. */
  update(): void;
}

/** Room for the people who stand by one place, on top of those who walk (see roadside.test.ts for how many do). */
export const STANDING_MAX = 240;

/** `walking` are always near the keke; `standing()` gives those near enough to be seen now. */
export function buildPeople(
  walking: Person[],
  standing: () => Person[],
  terrain: Terrain,
  sight: Sight,
): PeopleView {
  const size = walking.length + STANDING_MAX;
  const [trousers, wrapper] = [walkerParts(false), walkerParts(true)];
  const men = new TintedGroup(trousers.parts, size, trousers.swings);
  const women = new TintedGroup(wrapper.parts, size, wrapper.swings);
  const loads = new TintedGroup(headTrayParts(), size);
  const at = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = new THREE.Vector3();
  const scale = new THREE.Vector3();
  /** One of `list`, by a different part of the person's look for each piece of clothing. */
  const pick = (list: string[], look: number, part: number) =>
    list[Math.floor(((look * part) % 1) * list.length)]!;

  const draw = (p: Person) => {
    if (!sight.sees(p.x, p.y)) return;
    // Heights differ a little, and the figure stands at its full height once it has grown in.
    const s = (0.92 + ((p.look * 37) % 1) * 0.14) * Math.min(1, p.age / GROW);
    if (s <= 0) return;
    turn.setFromAxisAngle(up, p.h);
    at.compose(place.set(p.x, terrain.heightAt(p.x, p.y), -p.y), turn, scale.setScalar(s));
    const walk = Math.min(1, p.v / 0.8) * SWING * Math.sin((p.walked / STRIDE) * Math.PI * 2);
    const lady = p.look >= 0.5;
    if (p.load || (lady && (p.look * 53) % 1 < LOADS)) loads.add(at, GOODS[0]!, pick(GOODS, p.look, 307));
    (lady ? women : men).add(
      at,
      pick(TOPS, p.look, 101),
      pick(lady ? WRAPPERS : TROUSERS, p.look, 211),
      walk,
    );
  };
  return {
    objects: [men.mesh, women.mesh, loads.mesh],
    update() {
      for (const p of walking) draw(p);
      for (const p of standing()) draw(p);
      men.flush();
      women.flush();
      loads.flush();
    },
  };
}
