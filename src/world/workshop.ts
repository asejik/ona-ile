/**
 * Oga Lati's roadside workshop (DMG-4): a stop on a main road near the Post Office Terminus, where the
 * keke pulls over for repairs and where a broken-down keke is towed. GERI-1: he has another at each place the map
 * names itself (Zone.hubs), so a tow is never a long way back. The business is invented.
 */
import type { RoadNetwork } from './roads';
import { kerbNear, type Spot } from './spots';
import type { Zone, ZoneHub } from './zone';

export const WORKSHOP_NAME = "Oga Lati's Workshop";
/** How far from the first spot (the Post Office Terminus) the workshop should be. */
const AIM = 110;
/** Kept this far from every pickup and drop-off stop, so the two never share a kerb. */
const CLEAR = 45;

/** `blocked(x, y)` says whether the workshop sign would stand inside a building or kiosk. */
export function placeWorkshop(
  zone: Zone,
  roads: RoadNetwork,
  spots: Spot[],
  blocked: (x: number, y: number) => boolean = () => false,
): Spot | null {
  const home = zone.spots[0];
  if (!home) return null;
  return kerbNear(zone, roads, WORKSHOP_NAME, home, AIM, spots, CLEAR, blocked);
}

/** The workshop at a place the map names itself, beside the point the map gives. */
export function placeHubWorkshop(
  zone: Zone,
  roads: RoadNetwork,
  hub: ZoneHub,
  avoid: Spot[],
  blocked: (x: number, y: number) => boolean,
): Spot {
  const [x, y] = hub.workshop;
  const at = kerbNear(zone, roads, WORKSHOP_NAME, { x, y }, 0, avoid, CLEAR, blocked);
  if (!at) throw new Error(`No room for the workshop at ${hub.name}`);
  return at;
}

/** The workshop nearest to (x, y) in a straight line, or null if there is none. */
export function nearestWorkshop(workshops: readonly Spot[], x: number, y: number): Spot | null {
  let best: Spot | null = null;
  const dist = (s: Spot) => Math.hypot(s.stopX - x, s.stopY - y);
  for (const w of workshops) if (!best || dist(w) < dist(best)) best = w;
  return best;
}
