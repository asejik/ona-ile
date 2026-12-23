/**
 * The story's fixed places on the kerbs: pickup stops (CORE-5), Oga Lati's workshop (DMG-4) and the challenge
 * boards (TIME-1). C3b: in the city, finding them takes seconds on a phone and needs the tiles around every one
 * of them, so tools/bake_places.mjs runs this same code at build time and the zone file carries the answer
 * (`Zone.places`). A zone without it (zone 1) finds them at start-up.
 */
import { placeChallenges, type ChallengeDef, type ChallengePlace } from './challenges';
import { Obstacles, areaPolygons } from './collision';
import { Flyovers } from './flyovers';
import { furnishTile } from './furnish';
import { roundaboutIslands } from './props';
import { findBridges, riverObstacles, Channels } from './rivers';
import { RoadNetwork } from './roads';
import { growingTree } from './routing';
import { buildSpots, type Spot } from './spots';
import { startPose } from './start';
import { Terrain } from './terrain';
import { TileStreamer } from './tiles';
import { placeWorkshop } from './workshop';
import type { Zone, ZoneArea } from './zone';

/** Map C1: tiles within this of a story place are furnished, so the workshop and boards find clear kerbs. */
export const STORY_REACH = 170;
/** Room a workshop or board needs around it. */
const SIGN_CLEAR = 1.2;

export interface Places {
  spots: Spot[];
  workshop: Spot | null;
  challenges: ChallengePlace[];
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
  // TIME-1: challenge boards on kerbs clear of the pickup stops and the workshop.
  const avoid = [...spots, ...(workshop ? [workshop] : [])];
  return { spots, workshop, challenges: placeChallenges(zone, roads, defs, avoid, clear) };
}

/** The places a zone file carries, ready for the game. */
export function readPlaces(saved: ZonePlaces, roads: RoadNetwork): Places {
  return {
    ...saved,
    challenges: saved.challenges.map((c) => ({ ...c, tree: growingTree(roads, c.finish.node) })),
  };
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
  const solid = new Obstacles(zone, [
    ...riverObstacles(zone, bridges, kekeRadius),
    ...new Flyovers(zone).ground,
  ]);
  const props = new Obstacles({ roundabouts: [] });
  const streamer: TileStreamer<void> = new TileStreamer(
    tiles,
    { furnish: 0, drop: 0, data: 0, keep: 0 },
    {
      fetch: (c, r) => Promise.resolve(read(c, r)),
      loaded: (k, area) => solid.addGroup(k, areaPolygons(area)),
      furnish: (k, area, c, r) => {
        const ctx = {
          zone,
          roads,
          islands,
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
  const { challenges, ...rest } = findPlaces(zone, roads, defs, (x, y, r) => {
    const a = solid.collide(x, y, r);
    return a.hit || props.collide(a.x, a.y, r).hit;
  });
  return {
    ...rest,
    challenges: challenges.map((c) => ({
      id: c.id,
      from: c.from,
      to: c.to,
      start: c.start,
      finish: c.finish,
      d: c.d,
    })),
  };
}
