import type { RoadNetwork } from './roads';
import type { Spot } from './spots';
import type { Zone } from './zone';

export interface Pose {
  x: number;
  y: number;
  h: number;
}

/** How far before its first stop the keke starts at a place people know by name (Stage 1): the road is straight. */
const BEFORE_STOP = 110;

/** Where the keke starts at Geri-Alimi: on the way to its first stop, with the roundabout beyond. Null without it. */
export function hubStart(zone: Pick<Zone, 'hubs'>, spots: readonly Spot[]): Pose | null {
  const s = spots.find((q) => q.hub !== undefined && q.hub === zone.hubs[0]?.name);
  if (!s) return null;
  const h = s.heading;
  return { x: s.stopX - Math.cos(h) * BEFORE_STOP, y: s.stopY - Math.sin(h) * BEFORE_STOP, h };
}

/** Where the player starts: on the road nearest the first spot, facing along it. */
export function startPose(zone: Zone, roads: RoadNetwork): Pose {
  const spot = zone.spots[0] ?? { x: 0, y: 0 };
  let best = Infinity;
  let pose = { x: spot.x, y: spot.y, h: 0 };
  for (const s of roads.segments) {
    const ex = s.bx - s.ax;
    const ey = s.by - s.ay;
    const t = Math.min(1, Math.max(0, ((spot.x - s.ax) * ex + (spot.y - s.ay) * ey) / (ex * ex + ey * ey)));
    const px = s.ax + t * ex;
    const py = s.ay + t * ey;
    const d = Math.hypot(spot.x - px, spot.y - py);
    if (d < best && s.hw >= 3) {
      best = d;
      pose = { x: px, y: py, h: Math.atan2(ey, ex) };
    }
  }
  return pose;
}
