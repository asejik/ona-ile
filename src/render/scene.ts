import * as THREE from 'three';
import type { Npc } from '../sim/traffic';
import type { VehicleState } from '../sim/vehicle';
import type { Person } from '../sim/people';
import type { SpeedBump } from '../sim/bumps';
import type { Pole } from '../world/poles';
import type { Stall } from '../world/roadside';
import type { Warden } from '../sim/wardens';
import type { Frame } from '../story/opening';
import type { Tree } from '../world/props';
import type { Pose } from '../world/start';
import type { Terrain } from '../world/terrain';
import { UNDER_DECK } from '../world/underpass';
import type { Zone, ZonePothole } from '../world/zone';
import {
  VERTEX_COLOURS,
  kekeGeometry,
  personGeometry,
  signalTexture,
  wardenModel,
  type WardenModel,
} from './models';
import { createPotholeView } from './potholes';
import { buildPeople } from './people';
import { Sight } from './sight';
import { buildStalls } from './stalls';
import { buildStreet } from './street';
import { buildTraffic } from './traffic';
import {
  buildTrees,
  buildingMaterials,
  createRoadLayers,
  groundTexture,
  type BuildingMaterials,
  type RoadLayers,
} from './world';

const HAZE = '#E6CFA8';
/** Half the width of the ground the sun casts shadows on, and how far shadows are kept off the walls that cast them. */
const SHADOWS = { reach: 46, bias: 0.5 };
/** A close-up's own: a small, sharp patch around the person, so a cap shades a face. */
const CLOSE_SHADOWS = { reach: 13, bias: 0.02 };
/** A close-up's angle of view (narrow, so a face keeps its shape), and where the camera looks: at his chin. */
const CLOSE_FOV = 30;
const CLOSE_LOOK = 1.27;
const CLOSE_EYE = 1.42;
/** It starts this much further away and moves in over these seconds. */
const PUSH_IN = { from: 1.3, seconds: 3 };

/** ... and goes from one person to another most of the way in about this long, in seconds. */
const PAN_S = 0.35;

/** A scene with people in it (M5): the keke is drawn at `keke`, and the camera looks at somebody's face. */
export interface CloseUp {
  keke: Pose;
  /** Where the camera looks, and where on the screen that goes. Read each frame. */
  view: () => { at: Pose; frame: Frame };
}

export interface SceneWorld {
  wardens: Warden[];
  /** People on foot (REAL-2). */
  people: Person[];
  /** Sellers, people waiting and hawkers near enough to be seen now (REAL-2). */
  standing: () => Person[];
  /** How far a speed bump lifts whatever is at (x, y). */
  bumpAt: (x: number, y: number) => number;
  npcs: Npc[];
  /** The ground's height (M4c). */
  terrain: Terrain;
}

export interface SceneOptions {
  /** From the graphics quality setting (SYS-1): shadow map size, pixel density, view distance. */
  detail: { shadowMap: number; maxPixelRatio: number; fogFar: number; antialias: boolean };
  /** Most trees drawn at once, nearest first (SYS-1 graphics quality). */
  trees: number;
  /** Read each time: the setting can change while driving. */
  reducedMotion: () => boolean;
}

export interface GameScene {
  /** `level`: 1 when the keke is up on a flyover's deck (R3b). */
  render(player: VehicleState, dt: number, level?: number): void;
  resize(): void;
  /** Moves the camera to a scene with a person in it, or back behind the keke with null. Both are cuts. */
  closeUp(scene: CloseUp | null): void;
  /** Shakes the camera after a collision (skipped when reduced motion is on). */
  bump(impact: number): void;
  /** Draw calls and triangles in the last frame (for the performance budget). */
  readonly stats: { calls: number; triangles: number };
  /** For adding ride and notebook markers. */
  readonly three: THREE.Scene;
  readonly keke: THREE.Group;
  /**
   * Map C1: the meshes of one tile come in when it is furnished and go when it is dropped. Map C2a: its road
   * layers go into the shared road batches.
   */
  addTile(key: string, objects: THREE.Object3D[], roads?: Parameters<RoadLayers['set']>[1]): void;
  removeTile(key: string): void;
  /** The trees of the tiles loaded now. */
  setTrees(trees: Tree[]): void;
  /** The traders' stalls of the furnished tiles (REAL-2). */
  setStalls(stalls: readonly Stall[]): void;
  /** ... and their electricity poles and speed bumps. */
  setStreet(poles: readonly Pole[], bumps: readonly SpeedBump[]): void;
  /** The potholes of the tiles loaded now (REAL-5), already kept clear of the stops. */
  setPotholes(list: ZonePothole[]): void;
  /** The building materials every tile shares. */
  readonly materials: BuildingMaterials;
  /** The laterite texture every ground tile shares. */
  readonly groundTexture: THREE.Texture;
}

/** Frees a tile's GPU buffers and its own textures; the shared building materials stay. */
function dispose(objects: THREE.Object3D[], keep: Set<THREE.Material>): void {
  for (const root of objects) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (keep.has(m) || m.userData.shared) continue;
        const map = (m as THREE.MeshLambertMaterial).map;
        if (map && !map.userData.shared) map.dispose();
        (m.userData.cover as THREE.Texture | undefined)?.dispose();
        m.dispose();
      }
    });
  }
}

const angDiff = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export function createScene(
  canvas: HTMLCanvasElement,
  zone: Zone,
  world: SceneWorld,
  opts: SceneOptions,
  rand: () => number,
): GameScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: opts.detail.antialias,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, opts.detail.maxPixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HAZE);
  scene.fog = new THREE.Fog(HAZE, 55, opts.detail.fogFar);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.4, 700);

  scene.add(new THREE.HemisphereLight('#FFF1D8', '#8D5A3B', 1.4));
  const sun = new THREE.DirectionalLight('#FFE0AD', 2.3);
  sun.castShadow = true;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  const shadowSize = opts.detail.shadowMap;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -0.0004;
  const castShadows = ({ reach, bias }: typeof SHADOWS) => {
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = bias;
  };
  castShadows(SHADOWS);
  scene.add(sun, sun.target);

  const terrain = world.terrain;
  const ground = (x: number, y: number) => terrain.heightAt(x, y);
  /** Pitch for a vehicle at (x, y) facing `h`: nose up going uphill. */
  const pitch = (x: number, y: number, h: number, level = 0) => Math.atan(terrain.grade(x, y, h, level));
  const groundTex = groundTexture(rand);
  const roadLayers = createRoadLayers();
  scene.add(...roadLayers.objects);
  const materials = buildingMaterials(zone.floorH);
  const shared = new Set<THREE.Material>([materials.walls, materials.shops]);
  const tiles = new Map<string, THREE.Object3D[]>();
  const trees = buildTrees([], terrain, opts.trees);
  scene.add(...trees.objects);
  const potholes = createPotholeView();
  scene.add(potholes.object);

  // The player's keke, with Ayo at the handlebar.
  const keke = new THREE.Group();
  const kekeBody = new THREE.Mesh(kekeGeometry(), VERTEX_COLOURS);
  kekeBody.castShadow = true;
  const ayo = new THREE.Mesh(personGeometry('#E05A2B', { seated: true, skin: '#5A3622' }), VERTEX_COLOURS);
  ayo.position.set(0.42, 0, 0);
  keke.add(kekeBody, ayo);
  scene.add(keke);

  const sight = new Sight(opts.detail.fogFar + 10);
  const traffic = buildTraffic(world.npcs, terrain, sight);
  scene.add(...traffic.objects);
  const people = buildPeople(world.people, world.standing, terrain, sight);
  scene.add(...people.objects);
  const stalls = buildStalls(terrain, sight);
  scene.add(...stalls.objects);
  const street = buildStreet(terrain, sight);
  scene.add(...street.objects);

  const stopTex = signalTexture('stop');
  const goTex = signalTexture('go');
  const wardenModels: WardenModel[] = world.wardens.map((w, i) => {
    const m = wardenModel(i, stopTex, goTex, terrain.heightAt(w.x, w.y, 1) > terrain.heightAt(w.x, w.y));
    scene.add(m.group);
    return m;
  });

  /** How high the camera may be, for a keke down in an underpass: below any bridge from just ahead of it back. */
  const ceiling = (x: number, y: number, ex: number, ey: number): number => {
    const under = terrain.underpasses;
    let top = Infinity;
    if (!under?.list.length) return top;
    for (let t = -0.4; t <= 1.21; t += 0.1) {
      const [u, v] = [x + (ex - x) * t, y + (ey - y) * t];
      if (under.bridged(u, v)) top = Math.min(top, terrain.heightAt(u, v) - UNDER_DECK - 0.6);
    }
    return top;
  };

  let close: CloseUp | null = null;
  let closeFor = 0;
  /** What the close-up shows now, on its way to what it should show: a place, and a size in pixels to a metre. */
  let aim: { x: number; y: number; scale: number } | null = null;
  /** The close-up's camera: level with the person's face, as far off as makes them fit their part of the screen. */
  const placeClose = ({ view }: CloseUp, dt: number) => {
    const [w, h] = [canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight];
    const { at: to, frame: f } = view();
    const ease = aim && !opts.reducedMotion() ? 1 - Math.exp(-dt / PAN_S) : 1;
    aim ??= { x: to.x, y: to.y, scale: f.scale };
    aim.x += (to.x - aim.x) * ease;
    aim.y += (to.y - aim.y) * ease;
    aim.scale += (f.scale - aim.scale) * ease;
    const at = { ...aim, h: to.h };
    const left = opts.reducedMotion() ? 0 : Math.max(0, 1 - closeFor / PUSH_IN.seconds) ** 3;
    const far = h / (2 * Math.tan((CLOSE_FOV * Math.PI) / 360) * at.scale);
    const dist = far * (1 + (PUSH_IN.from - 1) * left);
    const foot = ground(at.x, at.y);
    const [x, y] = [at.x + Math.cos(at.h) * dist, at.y + Math.sin(at.h) * dist];
    camera.position.set(x, Math.max(foot + CLOSE_EYE, ground(x, y) + 0.6), -y);
    camera.lookAt(at.x, foot + CLOSE_LOOK, -at.y);
    camera.setViewOffset(w, h, w / 2 - f.x, h / 2 - f.y, w, h);
  };

  let camYaw: number | null = null;
  let shake = 0;
  let time = 0;

  const api: GameScene = {
    stats: { calls: 0, triangles: 0 },
    three: scene,
    keke,
    materials,
    groundTexture: groundTex,
    addTile(key, objects, roadTile) {
      api.removeTile(key);
      tiles.set(key, objects);
      if (objects.length) scene.add(...objects);
      if (roadTile) roadLayers.set(key, roadTile);
    },
    removeTile(key) {
      roadLayers.remove(key);
      const objects = tiles.get(key);
      if (!objects) return;
      tiles.delete(key);
      if (objects.length) scene.remove(...objects);
      dispose(objects, shared);
    },
    setStalls: stalls.set,
    setStreet: street.set,
    setTrees(list) {
      trees.setTrees(list);
    },
    setPotholes(list) {
      potholes.set(list, terrain);
    },
    resize() {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = close ? CLOSE_FOV : w < h ? 70 : 60;
      camera.updateProjectionMatrix();
    },
    closeUp(next) {
      close = next;
      closeFor = 0;
      aim = null;
      // Whoever the scene is with looks at Ayo, who sees it through the camera.
      ayo.visible = !next;
      castShadows(next ? CLOSE_SHADOWS : SHADOWS);
      if (!next) {
        // Back behind the keke at once: `render` starts afresh from an unset camera.
        camera.clearViewOffset();
        camera.position.set(0, 0, 0);
        camYaw = null;
      }
      api.resize();
    },
    bump(impact) {
      if (!opts.reducedMotion()) shake = Math.min(0.5, impact * 0.07);
    },
    render(player, dt, level = 0) {
      time += dt;
      closeFor += dt;
      const p = close ? { ...player, ...close.keke } : player;
      const gy = terrain.heightAt(p.x, p.y, level) + (level ? 0 : world.bumpAt(p.x, p.y));
      keke.position.set(p.x, gy, -p.y);
      keke.rotation.y = p.h;
      keke.rotation.z = pitch(p.x, p.y, p.h, level);
      const speed = Math.abs(p.v);
      kekeBody.rotation.x = -p.steer * Math.min(1, speed / 15) * 0.13;

      sun.position.set(p.x + 40, gy + 85, -p.y + 28);
      sun.target.position.set(p.x, gy, -p.y);
      trees.update(p);

      world.wardens.forEach((w, i) => {
        const m = wardenModels[i]!;
        // Map C2a: the ground under a warden may arrive after the scene is made.
        m.group.position.set(w.x, ground(w.x, w.y), -w.y);
        m.group.rotation.y = Math.atan2(p.y - w.y, p.x - w.x);
        const target = w.phase === 'stop' ? Math.PI * 0.97 : -1.55 + Math.sin(time * 7) * 0.45;
        m.arm.rotation.x += (target - m.arm.rotation.x) * (w.phase === 'stop' ? 0.2 : 1);
        const tex = w.phase === 'stop' ? stopTex : goTex;
        if (m.sign.material.map !== tex) {
          m.sign.material.map = tex;
          m.sign.material.needsUpdate = true;
        }
      });

      // Camera: behind the keke, turning with it; higher and further back in portrait.
      const portrait = canvas.clientHeight > canvas.clientWidth;
      if (camYaw === null) camYaw = p.h;
      camYaw += angDiff(camYaw, p.h) * (1 - Math.exp(-(p.v < -0.5 ? 1.5 : 3.2) * dt));
      const dist = portrait ? 10.5 : 8;
      const height = portrait ? 5.6 : 4.1;
      const cx = p.x - Math.cos(camYaw) * dist;
      const cy = p.y - Math.sin(camYaw) * dist;
      const k = camera.position.lengthSq() === 0 ? 1 : 1 - Math.exp(-10 * dt);
      camera.position.x += (cx - camera.position.x) * k;
      camera.position.z += (-cy - camera.position.z) * k;
      // Above the keke, and never inside a hill behind it; GERI-1: nor in a bridge over an underpass, which it
      // passes under with the keke.
      const [ex, ey] = [camera.position.x, -camera.position.z];
      const roof = level ? ceiling(p.x, p.y, ex, ey) : Infinity;
      const camY = Math.min(roof, Math.max(gy + height, terrain.heightAt(ex, ey, level) + 1.6));
      camera.position.y += (camY - camera.position.y) * k;
      if (shake > 0) {
        camera.position.x += (Math.random() - 0.5) * shake;
        camera.position.y += (Math.random() - 0.5) * shake;
        shake = Math.max(0, shake - dt * 1.6);
      }
      const lx = p.x + Math.cos(p.h) * 4;
      const ly = p.y + Math.sin(p.h) * 4;
      camera.lookAt(lx, terrain.heightAt(lx, ly, level) + 1.3, -ly);
      if (close) placeClose(close, dt);

      sight.from(camera);
      traffic.update();
      people.update();
      stalls.update();
      street.update();
      renderer.render(scene, camera);
      api.stats.calls = renderer.info.render.calls;
      api.stats.triangles = renderer.info.render.triangles;
    },
  };
  api.resize();
  return api;
}
