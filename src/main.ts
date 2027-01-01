import './fonts.css';
import './style.css';
import type { Object3D } from 'three';
import { createRideLoop, type RideDeps } from './play';
import { loadConfig } from './platform/config';
import { crashReportsAllowed, loadConsent } from './platform/consent';
import { reportError, startCrashReporting } from './platform/crash';
import { configUrl, PLATFORM } from './platform/native';
import { createSaveStore } from './platform/save';
import {
  createPeople,
  isCrossing,
  keepPeopleNear,
  stepPeople,
  type PeopleWorld,
  type Person,
} from './sim/people';
import { createHawkers, createWaiting, standAt, stepHawkers } from './sim/standing';
import { QUALITY, effectiveQuality, loadSettings, saveSettings } from './platform/settings';
import { browserStore } from './platform/storage';
import type { PersonView } from './render/person';
import { createMarkers } from './render/markers';
import { createScene, type GameScene } from './render/scene';
import { bumpHit, placeBumps, SpeedBumps } from './sim/bumps';
import { Potholes } from './sim/potholes';
import { createTraffic, keepTrafficNear, pushOutOfTraffic, stepTraffic, TrafficRing } from './sim/traffic';
import { createVehicle, KEKE, stepVehicle, type VehicleState } from './sim/vehicle';
import { CAST, CHALLENGES, type Line } from './story/content';
import {
  LISTENER_TURN,
  VIEW_M,
  aimAt,
  frameBeside,
  listening,
  openingPlace,
  type Shot,
} from './story/opening';
import { STAGES, notebookPlaces, pagesSoFar } from './story/stages';
import { createWardens, nearestWarden, secondsLeft, stepWardens, wardenRules } from './sim/wardens';
import { createSound } from './ui/audio';
import { createCredits } from './ui/credits';
import { createDialogs } from './ui/dialog';
import { createInput } from './ui/input';
import { createFullMap, type FullMap } from './ui/fullmap';
import type { MapMark } from './ui/mapdraw';
import { createMinimap, type Minimap } from './ui/minimap';
import { createSettingsPanel } from './ui/settings';
import { createSwipe, STEER_GAIN } from './ui/swipe';
import { foldPage, giveWay, stackHud } from './ui/hudlayout';
import { createRoadBoard } from './ui/roadboard';
import { createTracker } from './ui/tracker';
import { Obstacles, areaPolygons, type CollisionResult } from './world/collision';
import { Flyovers, LevelTracker } from './world/flyovers';
import { kerbPolygons } from './world/kerbs';
import { planPoles } from './world/poles';
import { furnishTile, type Furnished } from './world/furnish';
import { roundaboutIslands, seededRandom, type Tree } from './world/props';
import { Channels, findBridges, riverObstacles } from './world/rivers';
import { RoadNetwork } from './world/roads';
import { TileStreamer, tileKey, tilesNear } from './world/tiles';
import { Terrain } from './world/terrain';
import { WORKSHOP_NAME, nearestWorkshop } from './world/workshop';
import { findPlaces, readPlaces, STORY_REACH } from './world/places';
import { boardAhead } from './world/approach';
import { hubStart, startPose } from './world/start';
import { loadZone, parseArea, tileUrl } from './world/zone';
import {
  buildBuildings,
  buildGroundTile,
  buildIslands,
  buildRiverTile,
  buildBridgeTile,
  buildFlyoverTile,
  buildKerbTile,
  buildRoadTile,
  roadsByTile,
} from './render/world';
import { buildApproachBoards } from './render/approach';
import { buildSignPosts } from './render/signs';
import { buildUnderpassTile } from './render/underpass';

/** Map C3c: the whole city. (It used to need `?city` in the address; old links still open the same game.) */
const ZONE_URL = `${import.meta.env.BASE_URL}zones/ilorin.json`;
const CONFIG_URL = configUrl(import.meta.env.BASE_URL);

/** Read-only handle for tests and debugging. Holds no personal data. */
interface DebugHandle {
  ready: boolean;
  player?: VehicleState;
  road?: string;
  stats?: { calls: number; triangles: number };
  /** Traffic and warden state, for tests. */
  traffic?: number;
  /** Map C2b: where the other vehicles are, for tests. */
  /** Speed bumps (REAL-2): where, which way the road runs, and half its width, for tests. */
  bumps?: readonly { x: number; y: number; h: number; hw: number }[];
  /** Sellers, people waiting and hawkers in sight (REAL-2), for tests. */
  standing?: { x: number; y: number; load: boolean }[];
  /** Where Baba and Mama stand while the opening plays (M5), or null, for tests. */
  baba?: { x: number; y: number } | null;
  mama?: { x: number; y: number } | null;
  /** People on foot (REAL-2), for tests. */
  people?: { x: number; y: number; crossing: boolean }[];
  cars?: [number, number][];
  /** Street name plates and signposts of the tiles furnished now (NAV-2, NAV-3), for tests. */
  signs?: { x: number; y: number; plates: string[]; blades: string[] }[];
  /** How far above the ground each ring, board and beam is drawn. */
  marks?: { x: number; y: number; up: number }[];
  /** Map C2a: junctions of the furnished tiles (plates and signpost data), for tests. */
  junctions?: { x: number; y: number; rb?: number; plates: string[]; exits: { h: number; to?: string }[] }[];
  /** Map C1: tiles with data, furnished, and waiting for their meshes. */
  tiles?: { loaded: number; furnished: number; queued: number };
  wardens?: { name: string; phase: 'go' | 'stop' }[];
  /** Ground height at a point (M4c), for tests. */
  groundAt?: (x: number, y: number) => number;
  /** R3b: 1 while the keke is up on a flyover's deck. */
  level?: number;
  /** Potholes in the world (REAL-5): [x, y, radius, deep], for tests. */
  potholes?: [number, number, number, 0 | 1][];
  /** 'pending' until the remote switch and the player's choice have been checked. */
  crashReporting: 'pending' | 'on' | 'off';
  /** Ride loop state and a teleport helper, for tests and debugging. */
  game?: {
    readonly money: number;
    readonly respect: number;
    readonly pages: boolean[];
    /** The stage being played, its sign rides and stars, and whether the way is shown (Stage 1). */
    readonly story: { stage: number; signRides: number; stars: number; guided: boolean };
    /** Keke damage, 0–100 (DMG-1). */
    readonly damage: number;
    /** Oga Lati's workshop stops, for tests. */
    readonly workshops: { stopX: number; stopY: number }[];
    /** Timed challenges (TIME-1): where each starts and finishes, for tests. */
    readonly challenges: { id: string; startX: number; startY: number; finishX: number; finishY: number }[];
    /** The challenge being driven, or null. */
    readonly run: { id: string; t: number; countdown: number } | null;
    /** Best challenge times by id. */
    readonly best: Record<string, number>;
    /** Sets the damage, for tests and debugging. */
    setDamage(n: number): void;
    readonly trip: { pax: string; to: string; toX: number; toY: number } | null;
    readonly offers: { pax: string; stopX: number; stopY: number; kerbX: number; kerbY: number }[];
    /** R5: the route the maps draw, or null. */
    readonly route: { len: number; pts: [number, number][] } | null;
    readonly started: boolean;
    readonly paused: boolean;
    teleport(x: number, y: number, h?: number): void;
  };
}
declare global {
  interface Window {
    __ona: DebugHandle;
  }
}
window.__ona = { ready: false, crashReporting: 'pending' };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Phones and low-memory devices: graphics quality 'auto' means low there (SYS-1). */
const SLOW_DEVICE =
  window.matchMedia('(pointer: coarse)').matches ||
  ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
const SYSTEM_REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** C3b: a tile's meshes are built in steps; a frame starts no new step after this many milliseconds on them. */
const BUILD_MS = 5;

/** Which tiles to keep around the keke, from the view distance (fog) of the graphics setting. */
function streamRadii(fogFar: number) {
  const furnish = fogFar + 80;
  return { furnish, drop: furnish + 150, data: furnish + 360, keep: furnish + 700 };
}

/** Metres from the keke at which people on foot come in (a few pixels tall, in the haze), and are let go. */
const PEOPLE_NEAR = 170;
const PEOPLE_FAR = 290;

/** The longest the opening waits for Baba and Mama to load. */
const PEOPLE_WAIT_MS = 1500;

/** Fixed seed: kiosks, trees and traffic are the same on every device and every visit. */
const WORLD_SEED = 20261113;

async function boot(): Promise<void> {
  const zone = await loadZone(ZONE_URL);
  const store = browserStore();
  const settings = loadSettings(store);
  // Graphics quality is read once: the world is built for it. A change applies on the next start.
  const quality = QUALITY[effectiveQuality(settings, SLOW_DEVICE)];
  const reducedMotion = () => settings.reduceMotion ?? SYSTEM_REDUCED_MOTION;
  // The warden signs and the ₦ coin are drawn with the display font, so make sure it has loaded.
  await document.fonts.load('800 34px "Baloo 2"').catch(() => undefined);
  const roads = new RoadNetwork(zone);
  const rand = seededRandom(WORLD_SEED);
  const islands = roundaboutIslands(zone);
  if (!zone.tiles) throw new Error('Zone file has no tiles');
  const tiles = zone.tiles;
  // Map C2a: the ground's heights, land cover, junctions and potholes come with the tiles too.
  // R3a: the rivers are cut into the ground, and the roads cross them on bridges.
  const terrain = new Terrain(zone.terrain ?? zone.terrainGrid, tiles.size, new Channels(zone.rivers));
  terrain.setBridges(findBridges(zone, (x, y) => terrain.cutAt(x, y)));
  // R3b: the flyovers' decks stand on ramps and pillars, a level above the ground; the keke knows its level.
  const flyovers = new Flyovers(zone);
  terrain.setFlyovers(flyovers);
  const level = new LevelTracker(flyovers);
  const roadTiles = roadsByTile(zone, tiles.size);
  // REAL-2 (M5d): the places for electricity poles, from the roads alone.
  const polePlan = planPoles(zone, roads, tiles.size);
  let potholesRef: Potholes | null = null;
  let potholesChanged = false;
  // Map C1: footprints, walls and landmarks of the tiles with data (and the roundabout islands) ...
  const solid = new Obstacles(zone, [
    ...riverObstacles(zone, terrain.bridges, KEKE.radius),
    ...flyovers.ground,
  ]);
  // On a flyover's deck only its parapets are in the way.
  const deckSolid = new Obstacles({ roundabouts: [] }, flyovers.deck);
  // ... and the kiosks and sign poles of the furnished tiles, kept apart so props never depend on each other.
  const props = new Obstacles({ roundabouts: [] });
  const collide = (x: number, y: number, r: number): CollisionResult => {
    if (level.level === 1) return deckSolid.collide(x, y, r);
    const a = solid.collide(x, y, r);
    const b = props.collide(a.x, a.y, r);
    return b.hit ? b : { ...a, x: b.x, y: b.y };
  };
  // R4: the kerbs and medians on the ground stop the keke, but story places are found without them (a board
  // stands on the pavement behind a kerb).
  const kerbSolid = new Obstacles({ roundabouts: [] });
  const drive = (x: number, y: number, r: number): CollisionResult => {
    const a = collide(x, y, r);
    if (level.level === 1) return a;
    const b = kerbSolid.collide(a.x, a.y, r);
    return b.hit ? b : a;
  };
  const furnished = new Map<string, Furnished>();
  // Made further down (they need the story places, which need these tiles); tiles that load before are caught up.
  let sceneRef: GameScene | null = null;
  let minimapRef: Minimap | null = null;
  let fullMapRef: FullMap | null = null;
  /** Tiles furnished but not yet built, nearest first when built (a step or more a frame). */
  const meshQueue = new Set<string>();
  let treesChanged = false;
  /** The sellers of each furnished tile (REAL-2). */
  const sellers = new Map<string, Person[]>();
  const streamer: TileStreamer<Furnished> = new TileStreamer(tiles, streamRadii(quality.fogFar), {
    fetch: async (c, r) => {
      const res = await fetch(tileUrl(ZONE_URL, c, r, tiles.v));
      if (!res.ok) throw new Error(`Couldn't load map tile ${c},${r} (HTTP ${res.status})`);
      return parseArea(await res.json());
    },
    loaded: (k, area, c, r) => {
      solid.addGroup(k, areaPolygons(area));
      const kp = kerbPolygons(area, flyovers);
      kerbSolid.addGroup(k, kp.ground);
      deckSolid.addGroup(k, kp.deck);
      if (area.heights) terrain.addPatch(c, r, area.heights);
      potholesRef?.add(k, area.potholes);
      potholesChanged = true;
      minimapRef?.tileLoaded(c, r);
      fullMapRef?.changed();
    },
    unloaded: (k) => {
      solid.removeGroup(k);
      kerbSolid.removeGroup(k);
      deckSolid.removeGroup(k);
      const [c, r] = k.split(',').map(Number) as [number, number];
      terrain.removePatch(c, r);
      potholesRef?.remove(k);
      potholesChanged = true;
    },
    furnish: (k, area, c, r) => {
      const f = furnishTile(
        {
          zone,
          roads,
          islands,
          fly: flyovers,
          solid,
          size: tiles.size,
          poles: (cc, rr) => polePlan.get(tileKey(cc, rr)) ?? [],
          area: (cc, rr) => streamer.area(cc, rr),
        },
        area,
        c,
        r,
      );
      props.addGroup(k, f.solid);
      furnished.set(k, f);
      sellers.set(
        k,
        f.sellers.map((s) => standAt(s)),
      );
      meshQueue.add(k);
      treesChanged = true;
      return f;
    },
    unfurnish: (k) => {
      props.removeGroup(k);
      furnished.delete(k);
      sellers.delete(k);
      meshQueue.delete(k);
      if (building?.k === k) building = null;
      sceneRef?.removeTile(k);
      treesChanged = true;
    },
    failed: (_k, e) => reportError(e),
    // C3b: one tile's props a frame, so several arriving together don't add up to a hitch.
    furnishPerUpdate: 1,
  });
  const nearestQueued = (): string | undefined => {
    let best: string | undefined;
    let bestD = Infinity;
    for (const k of meshQueue) {
      const [c, r] = k.split(',').map(Number) as [number, number];
      const d = Math.hypot((c + 0.5) * tiles.size - player.x, (r + 0.5) * tiles.size - player.y);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  };
  /** The tile being built, a step at a time (C3b). */
  let building: { k: string; steps: Generator<undefined, void> } | null = null;
  /** Builds a tile's meshes, pausing between its parts; they all appear together at the end. */
  function* tileSteps(k: string, scene: GameScene): Generator<undefined, void> {
    const f = furnished.get(k);
    if (!f) return;
    const [c, r] = k.split(',').map(Number) as [number, number];
    const s = tiles.size;
    const objects: Object3D[] = [];
    const add = (o: Object3D | null) => {
      if (o) objects.push(o);
    };
    const inTile = (x: number, y: number) => Math.floor(x / s) === c && Math.floor(y / s) === r;
    const cover =
      zone.coverGrid && f.area.landCover ? { grid: zone.coverGrid, patch: f.area.landCover } : null;
    const heights = f.area.heights && terrain.carve(f.area.heights);
    const holes = flyovers.under.holesIn(c * s - 20, r * s - 20, (c + 1) * s + 20, (r + 1) * s + 20);
    add(buildGroundTile(zone.terrainGrid, heights, cover, scene.groundTexture, c, r, s, holes));
    yield;
    add(buildRiverTile(zone.rivers, terrain, c, r, s));
    add(buildBridgeTile(terrain.bridges, terrain, c, r, s));
    yield;
    add(buildFlyoverTile(flyovers, zone, terrain, c, r, s));
    add(buildUnderpassTile(flyovers.under, terrain, c, r, s, islands));
    yield;
    add(buildKerbTile(f.area, flyovers, terrain));
    yield;
    const roadLayers = buildRoadTile(
      zone,
      roads,
      terrain,
      c,
      r,
      s,
      roadTiles.roads.get(k) ?? [],
      roadTiles.nodes.get(k) ?? [],
    );
    yield;
    objects.push(
      ...buildIslands(
        islands.filter((i) => inTile(i.x, i.y)),
        terrain,
      ),
      ...buildBuildings(f.area, zone.floorH, f.kiosks, terrain, scene.materials, Infinity),
    );
    yield;
    objects.push(...buildSignPosts(f.posts, terrain), ...buildApproachBoards(f.boards, terrain));
    yield;
    scene.addTile(k, objects, roadLayers);
  }
  /** Takes the tile being built (or tile `k`) one step on. */
  const buildStep = (k: string): void => {
    if (!sceneRef) return;
    if (building?.k !== k) building = { k, steps: tileSteps(k, sceneRef) };
    if (!building.steps.next().done) return;
    building = null;
    meshQueue.delete(k);
  };
  const buildTile = (k: string) => {
    while (sceneRef && meshQueue.has(k)) buildStep(k);
  };
  /** A frame's share of building: the tile already begun, else the nearest one waiting. */
  const buildSome = () => {
    const until = performance.now() + BUILD_MS;
    do {
      const k = building?.k ?? nearestQueued();
      if (!k) return;
      buildStep(k);
    } while (performance.now() < until);
  };
  /**
   * Map C2a: the ground is in tiles too, so the world waits until the keke's tile and the 8 around it are
   * furnished, and builds any of them still waiting right away (after a teleport or the tow, say).
   */
  const groundReady = (): boolean => {
    const s = tiles.size;
    const c = Math.floor(player.x / s);
    const r = Math.floor(player.y / s);
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (!streamer.ready((c + dc + 0.5) * s, (r + dr + 0.5) * s)) return false;
        const k = tileKey(c + dc, r + dr);
        if (meshQueue.has(k)) buildTile(k);
      }
    }
    return true;
  };
  const furnishedTrees = (): Tree[] => [...furnished.values()].flatMap((f) => f.trees);
  const stalls = () => [...furnished.values()].flatMap((f) => [...f.stalls, ...f.yard]);
  const poles = () => [...furnished.values()].flatMap((f) => f.poles);
  const signPosts = () => [...furnished.values()].flatMap((f) => f.posts);
  const start = startPose(zone, roads);
  // C3b: the tiles around the start; the rest load behind the title screen. Without the story's places in the
  // zone file, finding them needs the tiles around each one too.
  await streamer.ensure([start], tiles.size);
  if (!zone.places) await streamer.ensure(zone.spots, STORY_REACH);
  const wardens = createWardens(islands);
  // Map C2b: traffic stays around the keke; what falls behind comes back just beyond the fog.
  const ring = new TrafficRing(zone.nodes, roads, quality.fogFar + 20, quality.fogFar + 120);
  const npcs = createTraffic(roads, zone.nodes, rand, quality.traffic, { ring, x: start.x, y: start.y });
  // REAL-2: people on foot, near enough to be seen; they come in small and far off.
  const pavement: PeopleWorld = {
    roads,
    nodes: zone.nodes,
    blocked: (x, y) => solid.collide(x, y, 0.3).hit || props.collide(x, y, 0.3).hit,
  };
  const peopleRand = seededRandom(WORLD_SEED + 1);
  const peopleRing = new TrafficRing(zone.nodes, roads, PEOPLE_NEAR, PEOPLE_FAR);
  const people = createPeople(pavement, peopleRing, start, quality.people, peopleRand);
  const { spots, workshops, challenges, boards } = zone.places
    ? readPlaces(zone.places, roads)
    : findPlaces(zone, roads, CHALLENGES, (x, y, r) => collide(x, y, r).hit);
  // REAL-2: those who stay by one place: the tiles' sellers, people waiting at the stops, and hawkers at the wardens.
  const waiting = createWaiting(spots, pavement, peopleRand);
  const hawkers = createHawkers(wardens, pavement, quality.hawkers, peopleRand);
  const standingAround = (x: number, y: number): Person[] =>
    [...sellers.values(), waiting, hawkers.map((h) => h.person)].flatMap((list) =>
      list.filter((p) => Math.hypot(p.x - x, p.y - y) < quality.fogFar),
    );
  let standingNear: Person[] = [];
  // REAL-5: kept clear of every stop, so nobody waits (or finishes a challenge) beside a hole.
  const stops = [
    ...spots.map((s) => ({ x: s.stopX, y: s.stopY })),
    ...workshops.map((w) => ({ x: w.stopX, y: w.stopY })),
    ...challenges.flatMap((c) => [
      { x: c.start.stopX, y: c.start.stopY },
      { x: c.finish.stopX, y: c.finish.stopY },
    ]),
  ];
  const potholes = new Potholes([], stops);
  for (const [k, area] of streamer.loadedAreas()) potholes.add(k, area.potholes);
  // REAL-2 (M5d): speed bumps, clear of the same stops.
  const bumps = new SpeedBumps(placeBumps(zone, roads, stops));
  potholesRef = potholes;

  const player = createVehicle(start.x, start.y, start.h);
  const sound = createSound();
  sound.muted = !settings.sound;
  const dialogs = createDialogs($('dialog'), $('toasts'));
  const tracker = createTracker($('tracker'));
  const pauseEl = $('pause');
  const titleEl = $('title');
  const settingsEl = $('settings');
  const fullMapEl = $('fullmap');
  let started = false;
  /** Set while the ground at a place the keke was moved to is still loading: what to do once it is there. */
  let arriving: (() => void) | null = null;
  /** The world stands still on the title screen, while a card is open, and while paused. */
  const paused = () =>
    !started ||
    arriving !== null ||
    dialogs.open ||
    !pauseEl.hidden ||
    !settingsEl.hidden ||
    !fullMapEl.hidden;

  const scene = createScene(
    $<HTMLCanvasElement>('gl'),
    zone,
    { wardens, npcs, people, standing: () => standingNear, bumpAt: (x, y) => bumps.rise(x, y), terrain },
    { detail: quality, trees: quality.trees, reducedMotion },
    rand,
  );
  sceneRef = scene;
  const minimap = createMinimap($<HTMLCanvasElement>('minimap'), $('north'), zone, islands, {
    size: tiles.size,
    roads: (k) => roadTiles.roads.get(k) ?? [],
    area: (c, r) => streamer.area(c, r),
  });
  minimapRef = minimap;
  // NAV-5 and CORE-4: where passengers wait, where the rider is going, and Baba's places still to find.
  const liveMarks = (): MapMark[] => {
    const marks: MapMark[] = ride.offers.map((o) => {
      const s = spots[o.spot]!;
      return { kind: 'pax', x: s.kerbX, y: s.kerbY, label: `${o.pax.name} at ${s.name}` };
    });
    const t = ride.trip;
    if (t && ride.guided) {
      const s = spots[t.toSpot]!;
      marks.push({ kind: 'drop', x: s.stopX, y: s.stopY, label: s.name });
    }
    notebook.forEach((n, i) => {
      if (n.stage <= ride.state.stage && !ride.state.pages[i])
        marks.push({ kind: 'notebook', x: n.x, y: n.y, label: n.name });
    });
    // Oga Lati's, held on the minimap's rim once the keke needs him (DMG-4).
    // TIME-1: challenge boards, until a run starts.
    if (!ride.run)
      for (const c of ride.challenges)
        marks.push({ kind: 'challenge', x: c.start.kerbX, y: c.start.kerbY, label: `${c.from} to ${c.to}` });
    const nearest = nearestWorkshop(workshops, player.x, player.y);
    for (const w of workshops)
      marks.push({
        kind: 'repair',
        x: w.kerbX,
        y: w.kerbY,
        label: WORKSHOP_NAME,
        rim: w === nearest && ride.state.damage > 50,
      });
    return marks;
  };
  const fullMap = createFullMap(fullMapEl, {
    zone,
    islands,
    areas: () => streamer.loadedAreas(),
    want: (x0, y0, x1, y1) => {
      const s = tiles.size;
      for (let c = Math.floor(x0 / s); c <= Math.floor(x1 / s); c++)
        for (let r = Math.floor(y0 / s); r <= Math.floor(y1 / s); r++) void streamer.request(c, r);
    },
    player: () => player,
    marks: () => [
      ...zone.spots.map((s): MapMark => ({ kind: 'place', x: s.x, y: s.y, label: s.name })),
      ...liveMarks(),
    ],
    route: () => ride.route?.pts ?? null,
  });
  fullMapRef = fullMap;
  // The tiles around the start are built now, behind the title screen; the others follow a few steps a frame.
  streamer.update(player.x, player.y);
  for (const [c, r] of tilesNear(player.x, player.y, tiles.size, tiles.size)) buildTile(tileKey(c, r));
  scene.setTrees(furnishedTrees());
  scene.setStalls(stalls());
  scene.setStreet(poles(), bumps.within(furnished.keys(), tiles.size));
  treesChanged = false;
  scene.setPotholes(potholes.list);
  potholesChanged = false;
  window.addEventListener('resize', () => scene.resize());
  const markers = createMarkers(scene.three, scene.keke, terrain);
  const flashEl = $('flash');
  markers.setWorkshops(workshops);

  // M5: Baba and Mama in 3D, for the opening. Loaded behind the title screen; whoever can't be is not in the scene,
  // and without Baba it plays as cards only.
  const loaded: { baba: PersonView | null; mama: PersonView | null } = { baba: null, mama: null };
  /** ... and while it plays: Baba, then Mama. */
  let inScene: (PersonView | null)[] = [];
  let fetching: Promise<void> | null = null;
  const fetchPeople = () =>
    (fetching ??= Promise.allSettled([
      import('./render/baba').then(async (m) => (loaded.baba ??= await m.loadBaba())),
      import('./render/mama').then(async (m) => (loaded.mama ??= await m.loadMama())),
    ]).then((all) => {
      // Whoever did not come is asked again for a new game.
      if (all.some((r) => r.status === 'rejected')) fetching = null;
    }));
  const opening: RideDeps['opening'] = () => {
    const { baba, mama } = loaded;
    const near = [...people, ...standingAround(start.x, start.y), ...npcs, ...wardens];
    const findPlace = (together: boolean) =>
      openingPlace(
        start,
        roads.segments[roads.nearest(start.x, start.y).seg]!.hw,
        (x, y, r) => !collide(x, y, r).hit && near.every((o) => Math.hypot(o.x - x, o.y - y) > r + 0.6),
        (x, y, r) => !solid.collide(x, y, r).hit,
        window.innerWidth > window.innerHeight ? VIEW_M.wide : VIEW_M.upright,
        together,
      );
    const place = baba && ((mama && findPlace(true)) || findPlace(false));
    if (!baba || !place) return { said: () => {}, end: () => {} };
    inScene = [baba, place.mama && mama];
    [place.baba, place.mama].forEach((at, i) => {
      const who = inScene[i];
      if (!who || !at) return;
      who.object.position.set(at.x, terrain.heightAt(at.x, at.y), -at.y);
      // They are sculpted facing the camera's side (+z), which is `h` = -90 degrees on the map.
      who.object.rotation.y = at.h + Math.PI / 2;
      scene.three.add(who.object);
    });
    const overlay = $('dialog');
    overlay.classList.add('scene');
    $('hud').hidden = true;
    let shot: Shot = 'both';
    scene.closeUp({
      keke: place.keke,
      view: () => ({
        at: aimAt(place, shot),
        frame: frameBeside(
          overlay.querySelector('.card')?.getBoundingClientRect() ?? null,
          window.innerWidth,
          window.innerHeight,
          shot === 'both' && !!place.mama,
        ),
      }),
    });
    /** Both are in the picture until Mama first speaks; then the camera is on whoever does. */
    const said = (line: Line) => {
      const speaks = line.who === CAST.mama ? 'mama' : 'baba';
      if (speaks === 'mama' || shot !== 'both') shot = place.mama ? speaks : 'baba';
      const mood = line.mood ?? 'calm';
      inScene.forEach((who, i) => {
        if ((i === 1) === (speaks === 'mama')) {
          who?.speak(mood);
          who?.look(0);
        } else {
          who?.feel(listening(mood));
          // Towards the other: Mama is on Baba's left.
          if (place.mama) who?.look(i ? -LISTENER_TURN : LISTENER_TURN);
        }
      });
    };
    const end = () => {
      for (const who of inScene) if (who) scene.three.remove(who.object);
      baba.dispose();
      mama?.dispose();
      loaded.baba = loaded.mama = fetching = null;
      inScene = [];
      overlay.classList.remove('scene');
      $('hud').hidden = false;
      scene.closeUp(null);
    };
    return { said, end };
  };

  const notebook = notebookPlaces(zone);
  const ride = createRideLoop({
    zone,
    player,
    notebook,
    home: start,
    hub: hubStart(zone, spots),
    arrive: (then) => {
      level.update(player.x, player.y);
      if (groundReady()) return then();
      arriving = then;
      $('hud').hidden = true;
      $('loading').hidden = false;
    },
    opening,
    roads,
    spots,
    saves: createSaveStore(store, notebook.length),
    dialogs,
    markers,
    sound,
    wardens,
    rand,
    workshops,
    challenges,
    level: () => level.level,
    flash: () => {
      sound.shutter();
      // A paper-coloured flash; softer and shorter with reduced motion (DESIGN A-7).
      flashEl.animate([{ opacity: reducedMotion() ? 0.4 : 0.9 }, { opacity: 0 }], {
        duration: reducedMotion() ? 250 : 600,
        easing: 'ease-out',
      });
    },
  });

  const input = createInput($('app'), {
    horn: () => {
      if (!paused()) ride.honk(player);
    },
    firstGesture: () => sound.unlock(),
  });

  // Controls (ACC-3): swipe, buttons or both. The hint shows on touch screens until the first real drag.
  const hudEl = $('hud');
  const hintEl = $('swipeHint');
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const applySettings = () => {
    hudEl.dataset.controls = settings.controls;
    hintEl.hidden = !touch || settings.controls === 'buttons' || settings.swipeHintDone;
    sound.muted = !settings.sound;
    // ACC-2 text size and reduced motion, as attributes the stylesheet reads.
    document.documentElement.dataset.textSize = settings.textSize;
    document.documentElement.toggleAttribute('data-reduce-motion', reducedMotion());
  };
  applySettings();
  const swipe = createSwipe($('gl'), $('swipeRing'), input, {
    enabled: () => settings.controls !== 'buttons' && !paused(),
    gain: () => STEER_GAIN[settings.steer],
    onDrive: () => {
      if (settings.swipeHintDone) return;
      settings.swipeHintDone = true;
      saveSettings(store, settings);
      applySettings();
    },
  });
  const settingsPanel = createSettingsPanel(settingsEl, {
    settings,
    changed: () => {
      saveSettings(store, settings);
      applySettings();
    },
    game: () => ride.state,
    reducedMotion,
    restart: () => location.reload(),
    pageCount: notebook.length,
    pages: (state) => pagesSoFar(state, notebook),
    load: (state) => {
      ride.load(state);
      showProgress();
    },
  });

  /** The title card says how far the story has got. */
  const showProgress = () => {
    const { name, area, about } = STAGES[ride.state.stage]!;
    $('titleStage').textContent = `${name} · ${area}, Ilorin`;
    $('titleAbout').textContent = about;
    if (!ride.state.introDone) return;
    $('startBtn').textContent = 'Continue';
    $('newBtn').hidden = false;
  };

  // Buildings, kiosks and islands first, then the other vehicles.
  const env = {
    roadDist: (x: number, y: number) => roads.nearest(x, y, level.level).dist,
    collide: (x: number, y: number, r: number) => {
      const c = drive(x, y, r);
      const pos = { x: c.x, y: c.y };
      if (pushOutOfTraffic(pos, r, Math.abs(player.v), npcs, level.level) > 0) {
        const d = Math.hypot(pos.x - c.x, pos.y - c.y) || 1;
        return { x: pos.x, y: pos.y, hit: true, nx: (pos.x - c.x) / d, ny: (pos.y - c.y) / d };
      }
      return c;
    },
    bounds: zone.bounds,
    grade: (x: number, y: number, h: number) => terrain.grade(x, y, h, level.level),
  };

  const setPaused = (on: boolean) => {
    if (!started || dialogs.open) return;
    pauseEl.hidden = !on;
    if (on) {
      swipe.cancel();
      input.gas = input.brake = input.left = input.right = 0;
      const st = ride.state;
      const stage = STAGES[st.stage]!;
      $('pauseName').textContent = `${stage.name} · ${stage.area}`;
      $('restartBtn').textContent = `Restart ${stage.name.toLowerCase()}`;
      $('travelBtn').hidden = !ride.travel;
      $('travelBtn').textContent = ride.travel === 'stage' ? 'Go to Stage 1' : 'Drive from another place';
      const { found, total } = pagesSoFar(st, notebook);
      $('pauseSummary').textContent =
        `${st.rides} rides · ${found} of ${total} notebook places · Respect ${st.respect}`;
      $('resumeBtn').focus({ preventScroll: true });
    }
  };
  $('pauseBtn').addEventListener('click', () => setPaused(true));
  $('resumeBtn').addEventListener('click', () => setPaused(false));
  $('settingsBtn').addEventListener('click', () => {
    pauseEl.hidden = true;
    settingsPanel.show(() => {
      pauseEl.hidden = false;
      $('resumeBtn').focus({ preventScroll: true });
    });
  });
  $('titleSettings').addEventListener('click', () => settingsPanel.show());
  const credits = createCredits($('credits'), __APP_VERSION__);
  $('titleCredits').addEventListener('click', () => credits.show());
  const openMap = () => {
    if (!started || paused()) return;
    swipe.cancel();
    input.gas = input.brake = input.left = input.right = 0;
    fullMap.show();
  };
  $('mapBtn').addEventListener('click', openMap);
  $('fullMapBtn').addEventListener('click', () => {
    pauseEl.hidden = true;
    fullMap.show(() => {
      pauseEl.hidden = false;
      $('resumeBtn').focus({ preventScroll: true });
    });
  });
  $('restartBtn').addEventListener('click', () => {
    pauseEl.hidden = true;
    ride.restart();
  });
  $('travelBtn').addEventListener('click', () => {
    pauseEl.hidden = true;
    ride.openTravel();
  });
  $('photoBtn').addEventListener('click', () => ride.takePhoto());
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && settingsPanel.open) return settingsPanel.close();
    if (fullMap.open) {
      if (e.code === 'KeyM') fullMap.close();
      return;
    }
    if (!started) return;
    if (e.code === 'KeyM' && !e.repeat) return openMap();
    if (e.code === 'Escape') setPaused(pauseEl.hidden === true);
    else if (e.code === 'KeyP' && !e.repeat && !paused()) ride.takePhoto();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setPaused(true);
  });

  let starting = false;
  const begin = async (fresh: boolean) => {
    if (starting) return;
    starting = true;
    sound.unlock();
    // Baba and Mama are usually here by now; a slow network gets a moment more, and then the opening goes on without.
    if (fresh || !ride.state.introDone)
      await Promise.race([fetchPeople(), new Promise((r) => setTimeout(r, PEOPLE_WAIT_MS))]);
    titleEl.hidden = true;
    $('hud').hidden = false;
    started = true;
    scene.resize();
    ride.begin(fresh);
  };
  showProgress();
  if (!ride.state.introDone) void fetchPeople();
  $('startBtn').addEventListener('click', () => void begin(false));
  $('newBtn').addEventListener('click', () => void begin(true));

  const speedEl = $('speed');
  const streetEl = $('street');
  const roadBoard = createRoadBoard($('roadBoard'));
  const wardenEl = $('warden');
  const wardenName = $('wardenName');
  const wardenSig = $('wardenSig');
  const photoBtn = $('photoBtn');
  // ACC-2: at larger text sizes, later elements move down clear of Today's page.
  const hudStack = [$('tracker'), $('mapBtn'), wardenEl, streetEl, $('roadBoard'), $('toasts')];
  let last = performance.now();
  let hudTimer = 0;
  let lastBump = 0;
  let time = 0;
  let wasOnRoad = true;
  const dmgEl = $('dmg');
  const dmgFill = $('dmgFill');
  const dmgPct = $('dmgPct');
  /** A broken-down keke, or one held for a challenge countdown, won't go whatever the controls say. */
  const stalled = { gas: 0, brake: 0, left: 0, right: 0 };

  const frame = (now: number) => {
    // The simulation step is capped so a slow frame can't tunnel through walls; the HUD uses real time.
    const realDt = (now - last) / 1000;
    const dt = Math.min(0.05, realDt);
    last = now;
    time += dt;
    // Map C1: tiles near the keke load in, far ones go; their meshes are built a few steps a frame (C3b).
    streamer.update(player.x, player.y);
    buildSome();
    if (treesChanged) {
      treesChanged = false;
      scene.setTrees(furnishedTrees());
      scene.setStalls(stalls());
      scene.setStreet(poles(), bumps.within(furnished.keys(), tiles.size));
    }
    if (potholesChanged) {
      potholesChanged = false;
      scene.setPotholes(potholes.list);
    }
    if (arriving && groundReady()) {
      const then = arriving;
      arriving = null;
      $('loading').hidden = true;
      $('hud').hidden = false;
      then();
    }
    // Until the ground under the keke has loaded, the world waits (after a teleport, or a very slow network).
    if (!paused() && groundReady()) {
      const before = { x: player.x, y: player.y };
      const step = stepVehicle(player, ride.held ? stalled : input, dt, env, ride.wear);
      const up = level.update(player.x, player.y);
      if (step.impact > 2.2 && time - lastBump > 0.45) {
        lastBump = time;
        sound.thud();
        scene.bump(step.impact);
        ride.bump(step.impact);
      }
      if (wasOnRoad && !step.onRoad) ride.kerb(Math.abs(player.v));
      // The potholes and wardens are on the ground: up on a flyover the keke passes over them.
      const speed = Math.abs(player.v);
      const over = up ? null : bumps.crossed(before.x, before.y, player.x, player.y);
      const hole = up ? null : (potholes.step(player.x, player.y, speed) ?? (over && bumpHit(speed)));
      if (hole) {
        player.v *= hole.slow;
        sound.thud();
        scene.bump(hole.jolt * 0.6);
        ride.pothole(hole);
      }
      wasOnRoad = step.onRoad;
      const changed = stepWardens(wardens, dt);
      for (const w of changed) {
        const d = Math.hypot(player.x - w.x, player.y - w.y);
        if (w.phase === 'stop' && d < 90) sound.whistle(0.07 * Math.max(0.2, 1 - d / 90));
      }
      ride.wardenEvents(wardenRules(up ? [] : wardens, changed, player, Math.abs(player.v), dt));
      stepTraffic(
        npcs,
        roads,
        zone.nodes,
        { x: player.x, y: player.y, level: up },
        wardens,
        dt,
        rand,
        people.filter(isCrossing),
        bumps,
      );
      if (ring) keepTrafficNear(npcs, ring, roads, zone.nodes, player, rand);
      const keke = { x: player.x, y: player.y, h: player.h, v: player.v, level: up };
      stepHawkers(hawkers, peopleRand);
      standingNear = standingAround(player.x, player.y);
      stepPeople(standingNear, pavement, keke, npcs, dt, peopleRand);
      stepPeople(people, pavement, keke, npcs, dt, peopleRand);
      keepPeopleNear(people, pavement, peopleRing, keke, peopleRand);
      ride.update(dt, player, step.onRoad);
    }
    const still = paused();
    sound.engine(still ? 0 : Math.abs(player.v), still ? 0 : input.gas - input.brake);
    markers.update(player, time, level.level);
    for (const who of inScene) who?.update(dt, reducedMotion());
    scene.render(player, dt, level.level);
    minimap.draw(player, wardens, dt, liveMarks(), ride.route?.pts);
    hudTimer -= realDt;
    if (hudTimer <= 0) {
      hudTimer = 0.2;
      speedEl.textContent = `${Math.round(Math.abs(player.v) * 3.6)}`;
      const dmg = Math.round(ride.state.damage);
      dmgPct.textContent = `${dmg}%`;
      dmgFill.style.transform = `scaleX(${dmg / 100})`;
      dmgEl.classList.toggle('hi', dmg > 50);
      dmgEl.setAttribute('aria-valuenow', `${dmg}`);
      const name = roads.roadNameAt(player.x, player.y, level.level);
      streetEl.textContent = name;
      const board = level.level ? null : boardAhead(boards, player.x, player.y, player.h);
      roadBoard(board);
      streetEl.hidden = name === '' || board !== null;
      window.__ona.road = name;
      const near = nearestWarden(wardens, player.x, player.y);
      wardenEl.hidden = !near || near.dist > 95;
      if (near && near.dist <= 95) {
        wardenName.textContent = near.warden.name;
        wardenSig.textContent = `${near.warden.phase === 'stop' ? 'STOP' : 'GO'} ${secondsLeft(near.warden)}`;
        wardenSig.className = `signal ${near.warden.phase}`;
      }
      window.__ona.wardens = wardens.map((w) => ({ name: w.name, phase: w.phase }));
      if (started) tracker.update(ride.tracker(player));
      foldPage($('tracker'));
      stackHud(hudStack);
      giveWay(hintEl, hudStack);
      photoBtn.hidden = ride.photoTarget === null || still;
    }
    requestAnimationFrame(frame);
  };

  $('loading').hidden = true;
  titleEl.hidden = false;
  if (!window.matchMedia('(pointer: coarse)').matches) $('startBtn').focus({ preventScroll: true });
  // Map C1: how many tiles have data, are furnished and wait for meshes, for tests.
  Object.defineProperty(window.__ona, 'tiles', {
    configurable: true,
    get: () => ({ loaded: streamer.loadedCount, furnished: streamer.furnishedCount, queued: meshQueue.size }),
  });
  Object.defineProperty(window.__ona, 'cars', {
    configurable: true,
    get: () => npcs.map((n): [number, number] => [n.x, n.y]),
  });
  // REAL-2: where the people on foot are, and whether each is crossing the road, for tests.
  Object.defineProperty(window.__ona, 'people', {
    configurable: true,
    get: () => people.map((p) => ({ x: p.x, y: p.y, crossing: isCrossing(p) })),
  });
  (['baba', 'mama'] as const).forEach((name, i) => {
    Object.defineProperty(window.__ona, name, {
      configurable: true,
      get: () => {
        const at = inScene[i]?.object.position;
        return at ? { x: at.x, y: -at.z } : null;
      },
    });
  });
  // M5d: the speed bumps, for tests.
  Object.defineProperty(window.__ona, 'bumps', { configurable: true, get: () => bumps.list });
  // ... and the sellers, people waiting and hawkers near enough to be seen.
  Object.defineProperty(window.__ona, 'standing', {
    configurable: true,
    get: () => standingNear.map((p) => ({ x: p.x, y: p.y, load: p.load === true })),
  });
  // R3b: the keke's level (1 up on a flyover's deck), for tests.
  Object.defineProperty(window.__ona, 'level', { configurable: true, get: () => level.level });
  // Map C2a: the potholes of the tiles with data, and the junctions of the furnished tiles, for tests.
  Object.defineProperty(window.__ona, 'potholes', { configurable: true, get: () => potholes.list });
  Object.defineProperty(window.__ona, 'junctions', {
    configurable: true,
    get: () => [...furnished.values()].flatMap((f) => f.area.junctions),
  });
  // How far above the ground each ring, board and beam is drawn, for tests.
  Object.defineProperty(window.__ona, 'marks', {
    configurable: true,
    get: () => markers.heights().map(({ x, y, h }) => ({ x, y, up: h - terrain.heightAt(x, y) })),
  });
  // The posts of the tiles furnished now (Object.assign would copy a getter's value once).
  Object.defineProperty(window.__ona, 'signs', {
    configurable: true,
    get: () =>
      signPosts().map((p) => ({
        x: p.x,
        y: p.y,
        plates: p.plates.map((pl) => pl.name),
        blades: p.blades.map((b) => b.to),
      })),
  });
  Object.assign(window.__ona, {
    ready: true,
    player,
    road: '',
    stats: scene.stats,
    traffic: npcs.length,
    groundAt: (x: number, y: number) => terrain.heightAt(x, y),
    game: {
      get money() {
        return ride.state.money;
      },
      get respect() {
        return ride.state.respect;
      },
      get pages() {
        return [...ride.state.pages];
      },
      get story() {
        const { stage, signRides, stars } = ride.state;
        return { stage, signRides, stars, guided: ride.guided };
      },
      get damage() {
        return ride.state.damage;
      },
      workshops: workshops.map((w) => ({ stopX: w.stopX, stopY: w.stopY })),
      challenges: challenges.map((c) => ({
        id: c.id,
        startX: c.start.stopX,
        startY: c.start.stopY,
        finishX: c.finish.stopX,
        finishY: c.finish.stopY,
      })),
      get run() {
        return ride.run;
      },
      get best() {
        return { ...ride.state.best };
      },
      setDamage(n: number) {
        ride.state.damage = Math.min(100, Math.max(0, n));
      },
      get trip() {
        const t = ride.trip;
        if (!t) return null;
        const s = spots[t.toSpot]!;
        return { pax: t.pax.name, to: s.name, toX: s.stopX, toY: s.stopY };
      },
      get offers() {
        return ride.offers.map((o) => {
          const s = spots[o.spot]!;
          return { pax: o.pax.name, stopX: s.stopX, stopY: s.stopY, kerbX: s.kerbX, kerbY: s.kerbY };
        });
      },
      get route() {
        const r = ride.route;
        return r && { len: r.len, pts: r.pts.map(([x, y]): [number, number] => [x, y]) };
      },
      get started() {
        return started;
      },
      get paused() {
        return paused();
      },
      teleport(x: number, y: number, h?: number) {
        Object.assign(player, { x, y, v: 0, ...(h === undefined ? {} : { h }) });
        level.update(x, y);
      },
    },
  });
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
}

/** Crash reports start only if the player opted in and config.json allows it (PRIV-1, PRIV-11). */
async function startDiagnostics(): Promise<void> {
  const store = browserStore();
  const config = await loadConfig(CONFIG_URL, store, (url, init) => fetch(url, init));
  const on =
    crashReportsAllowed(loadConsent(store), config) &&
    (await startCrashReporting(`ona-ile@${__APP_VERSION__}`, PLATFORM));
  window.__ona.crashReporting = on ? 'on' : 'off';
}

const diagnostics = startDiagnostics().catch(() => {
  window.__ona.crashReporting = 'off';
});

boot().catch((err: unknown) => {
  $('loading').hidden = true;
  const card = $('error');
  card.hidden = false;
  $('errorText').textContent = "Couldn't load the map. Check your connection.";
  console.error(err);
  // Boot errors are caught here, so global handlers never see them. Report once diagnostics have decided.
  void diagnostics.then(() => reportError(err));
  $('retry').addEventListener('click', () => window.location.reload());
});
