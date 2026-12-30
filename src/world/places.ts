/**
 * The story's fixed places on the kerbs: pickup stops (CORE-5), Oga Lati's workshop (DMG-4) and the challenge
 * boards (TIME-1). C3b: in the city, finding them takes seconds on a phone and needs the tiles around every one
 * of them, so tools/bake_places.mjs runs this same code at build time and the zone file carries the answer
 * (`Zone.places`). A zone without it (zone 1) finds them at start-up.
 */
import { approachBoards, type ApproachBoard } from './approach';
import { placeChallenges, type ChallengeDef, type ChallengePlace } from './challenges';
import { Obstacles, areaPolygons } from './collision';
import { Flyovers } from './flyovers';
import { furnishTile } from './furnish';
import { roundaboutIslands } from './props';
import { findBridges, riverObstacles, Channels } from './rivers';
import { RoadNetwork } from './roads';
import { growingTree, routeTree, type RouteTree } from './routing';
import { buildSpots, placeAtKerb, type Spot } from './spots';
import { startPose } from './start';
import { Terrain } from './terrain';
import { TileStreamer } from './tiles';
import { placeHubWorkshop, placeWorkshop } from './workshop';
import type { Zone, ZoneArea, ZoneJunction } from './zone';

/** Map C1: tiles within this of a story place are furnished, so the workshop and boards find clear kerbs. */
export const STORY_REACH = 170;
/** Room a workshop or board needs around it. */
const SIGN_CLEAR = 1.2;
/** Map C3c: junction stops are at least this far from every other stop, so they spread over the city. */
export const STOP_GAP = 400;
/** ... and at most this far from the nearest one, so no trip has to be a very long one. */
export const STOP_REACH = 2500;
/** The stops at one place people know by name, one on each side, are at least this far apart. */
export const HUB_GAP = 100;
/** A junction's stop is on a main road point this close to its centre. */
const AT_JUNCTION = 40;
/** Junction stops keep this far from the workshop and the challenge boards. */
const BOARD_CLEAR = 45;
/** Room a waiting passenger needs on the kerb. */
const PAX_CLEAR = 0.5;

export interface Places {
  spots: Spot[];
  /** Oga Lati's workshops: the one near the Post Office first. */
  workshops: Spot[];
  challenges: ChallengePlace[];
  /** The big direction boards on the roads into Geri-Alimi. */
  boards: ApproachBoard[];
}

/** The places as the zone file holds them: without the challenges' routes, which are worked out when needed. */
export interface ZonePlaces extends Omit<Places, 'challenges'> {
  challenges: Omit<ChallengePlace, 'tree'>[];
}

/** Finds the places. `blocked(x, y, r)` says whether something solid is within `r` of (x, y). */
export function findPlaces(
  zone: Zone,
  roads: RoadNetwork,
  defs: readonly ChallengeDef[],
  blocked: (x: number, y: number, r: number) => boolean,
): Places {
  const clear = (x: number, y: number) => blocked(x, y, SIGN_CLEAR);
  const spots = buildSpots(zone, roads);
  const workshop = placeWorkshop(zone, roads, spots, clear);
  const workshops = workshop ? [workshop] : [];
  // TIME-1: challenge boards on kerbs clear of the pickup stops and the workshop.
  const avoid = [...spots, ...workshops];
  return { spots, workshops, challenges: placeChallenges(zone, roads, defs, avoid, clear), boards: [] };
}

/** The places a zone file carries, ready for the game. */
export function readPlaces(saved: ZonePlaces, roads: RoadNetwork): Places {
  return {
    ...saved,
    challenges: saved.challenges.map((c) => ({ ...c, tree: growingTree(roads, c.finish.node) })),
  };
}

/**
 * Map C3c: pickup stops across the city, at junctions where two named roads meet, the ones nearest the centre
 * first, after the ones the map names itself (Zone.hubs). The story's own places stay as they are; these keep
 * clear of them. Only stops that legal roads both reach and leave are kept, so every trip between two stops can be
 * driven.
 */
export function junctionStops(
  zone: Zone,
  roads: RoadNetwork,
  junctions: ZoneJunction[],
  story: Pick<Places, 'spots' | 'workshops'> & { challenges: Pick<ChallengePlace, 'start' | 'finish'>[] },
  blocked: (x: number, y: number, r: number) => boolean,
): Spot[] {
  const out: Spot[] = [];
  const names = new Set(story.spots.map((s) => s.name));
  /** How wide each named road gets: a junction is called after the smaller of its two main roads. */
  const widths = new Map<string, number>();
  for (const r of zone.roads) if (r.n) widths.set(r.n, Math.max(widths.get(r.n) ?? 0, r.w));
  const boards = [...story.workshops, ...story.challenges.flatMap((c) => [c.start, c.finish])];
  const home = story.spots[0];
  if (!home) return out;
  const toHome = routeTree(roads, home.node);
  /** Is there a route from the node that never goes the wrong way? (A wrong-way stretch costs more than its length.) */
  const legal = (tree: RouteTree, node: number) =>
    Number.isFinite(tree.dist[node]!) && tree.cost[node]! - tree.dist[node]! < 1;
  /**
   * A stop on the main road nearest (x, y), at least `gap` from the others, or null when none has room there or a
   * legal way there and back. `reachable`: only within STOP_REACH of a stop there is already.
   */
  const place = (x: number, y: number, gap: number, reachable = true): Omit<Spot, 'name'> | null => {
    const reach = (i: number) => Math.hypot(zone.nodes[i]![0] - x, zone.nodes[i]![1] - y);
    const at = roads.mainNodes.filter((i) => reach(i) <= AT_JUNCTION).sort((a, b) => reach(a) - reach(b));
    for (const node of at) {
      if (!legal(toHome, node)) continue;
      const placed = placeAtKerb(zone, roads, node, true);
      if (!placed || blocked(placed.kerbX, placed.kerbY, PAX_CLEAR)) continue;
      const others = [...story.spots, ...out];
      if (near(others, placed, gap) || (reachable && !near(others, placed, STOP_REACH))) continue;
      if (near(boards, placed, BOARD_CLEAR)) continue;
      const back = growingTree(roads, node);
      back.reach(home.node);
      if (legal(back, home.node)) return { node, ...placed };
    }
    return null;
  };
  const near = (list: Spot[], s: { stopX: number; stopY: number }, gap: number) =>
    list.some((o) => Math.hypot(o.stopX - s.stopX, o.stopY - s.stopY) < gap);
  // GERI-1: the stops at the places people know by name come first, so the others keep their distance from them.
  for (const hub of zone.hubs)
    for (const [name, x, y] of hub.stops) {
      const stop = place(x, y, HUB_GAP, false);
      if (!stop) throw new Error(`No room for the stop "${name}"`);
      names.add(name);
      out.push({ name, hub: hub.name, ...stop });
    }
  for (const hub of zone.hubs)
    for (const [name, x, y] of hub.roadStops) {
      const stop = place(x, y, STOP_GAP);
      if (!stop) throw new Error(`No room for the stop "${name}"`);
      names.add(name);
      out.push({ name, ...stop });
    }
  for (const j of nameJunctions(junctions)) {
    if (story.spots.some((s) => Math.hypot(s.stopX - j.x, s.stopY - j.y) < STOP_GAP - 2 * AT_JUNCTION))
      continue;
    const [main, side] = [...j.plates]
      .sort((a, b) => (widths.get(b) ?? 0) - (widths.get(a) ?? 0))
      // The map data writes some names "Church street".
      .map((n) => n.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase()));
    const short = `${side} Junction`;
    const name = names.has(short) ? `${main} by ${side}` : short;
    if (names.has(name)) continue;
    const stop = place(j.x, j.y, STOP_GAP);
    if (!stop) continue;
    names.add(name);
    out.push({ name, ...stop });
  }
  return out;
}

/**
 * The junctions where two or more named roads meet, the ones nearest the centre first. A few names in the map
 * data start with a house number ("2 Baba Abubakar street"), so they aren't a road's name.
 */
function nameJunctions(junctions: ZoneJunction[]): ZoneJunction[] {
  return junctions
    .map((j) => ({ ...j, plates: [...new Set(j.plates)].filter((n) => !/^\d/.test(n)) }))
    .filter((j) => j.plates.length >= 2)
    .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
}

/** The places for the zone file, found the way the game finds them: with every tile near a place furnished. */
export async function bakePlaces(
  zone: Zone,
  defs: readonly ChallengeDef[],
  kekeRadius: number,
  read: (col: number, row: number) => ZoneArea,
): Promise<ZonePlaces> {
  const { tiles } = zone;
  if (!tiles) throw new Error('Zone file has no tiles');
  const roads = new RoadNetwork(zone);
  const islands = roundaboutIslands(zone);
  const terrain = new Terrain(zone.terrain ?? zone.terrainGrid, tiles.size, new Channels(zone.rivers));
  const bridges = findBridges(zone, (x, y) => terrain.cutAt(x, y));
  const fly = new Flyovers(zone);
  const solid = new Obstacles(zone, [...riverObstacles(zone, bridges, kekeRadius), ...fly.ground]);
  const props = new Obstacles({ roundabouts: [] });
  const streamer: TileStreamer<void> = new TileStreamer(
    tiles,
    { furnish: 0, drop: 0, data: 0, keep: 0 },
    {
      fetch: (c, r) => Promise.resolve(read(c, r)),
      loaded: (k, area) => solid.addGroup(k, areaPolygons(area)),
      furnish: (k, area, c, r) => {
        const ctx = {
          // Without the places it may hold already, so they never depend on themselves.
          zone: { ...zone, places: null },
          roads,
          islands,
          fly,
          solid,
          size: tiles.size,
          area: (cc: number, rr: number) => streamer.area(cc, rr),
        };
        props.addGroup(k, furnishTile(ctx, area, c, r).solid);
      },
      unfurnish: () => undefined,
      failed: (k, e) => {
        throw new Error(`Couldn't read tile ${k}`, { cause: e });
      },
    },
  );
  await streamer.ensure([startPose(zone, roads), ...zone.spots], STORY_REACH);
  const blocked = (x: number, y: number, r: number) => {
    const a = solid.collide(x, y, r);
    return a.hit || props.collide(a.x, a.y, r).hit;
  };
  const { challenges, ...rest } = findPlaces(zone, roads, defs, blocked);
  // Map C3c: then the stops across the city, with the tiles around their junctions furnished too.
  const junctions = tiles.keys.flatMap(([c, r]) => read(c, r).junctions);
  const hubPoints = zone.hubs.flatMap((h) => [
    ...h.roadStops.map(([, x, y]) => ({ x, y })),
    { x: h.workshop[0], y: h.workshop[1] },
  ]);
  await streamer.ensure([...nameJunctions(junctions), ...hubPoints], AT_JUNCTION * 2);
  const spots = [...rest.spots, ...junctionStops(zone, roads, junctions, { ...rest, challenges }, blocked)];
  const taken = [...spots, ...challenges.flatMap((c) => [c.start, c.finish])];
  const clear = (x: number, y: number) => blocked(x, y, SIGN_CLEAR);
  const workshops = [
    ...rest.workshops,
    ...zone.hubs.map((h) => placeHubWorkshop(zone, roads, h, taken, clear)),
  ];
  // Then the challenges between those stops (Stage 1's parcel), clear of all of them.
  const stops = { ...zone, spots: spots.map((s) => ({ name: s.name, x: s.stopX, y: s.stopY })) };
  const later = placeChallenges(
    stops,
    roads,
    defs.filter((c) => !challenges.some((p) => p.id === c.id)),
    [...taken, ...workshops],
    clear,
  );
  return {
    spots,
    workshops,
    boards: approachBoards(zone, roads, spots, clear),
    challenges: [...challenges, ...later].map((c) => ({
      id: c.id,
      from: c.from,
      to: c.to,
      start: c.start,
      finish: c.finish,
      d: c.d,
    })),
  };
}
