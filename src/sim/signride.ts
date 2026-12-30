/**
 * A ride found by the road signs (Stage 1), as pure logic. The passenger names a road out of a roundabout, and
 * nothing shows the way until the keke is on it. Going away from the roundabout along another road brings a hint,
 * and doing it again brings the green line, after which the ride no longer counts.
 */
export interface SignRide {
  /** The roundabout, and the direction (radians) in which the right road leaves it. */
  readonly x: number;
  readonly y: number;
  readonly out: number;
  /** The nearest the keke has been to the roundabout since it set off, or since it came back after the hint. */
  least: number;
  hints: 0 | 1 | 2;
  /** On the right road: the guidance comes back for the last stretch. */
  found: boolean;
}

/** Metres driven away from the roundabout on a wrong road before the passenger speaks up. */
export const WRONG_M = 250;
/** After the hint the keke may go on this far from the roundabout: it can be 750 m to the next gap to turn in. */
export const LOST_M = 1200;
/** The keke has taken the right road once it is this far along it. */
export const FOUND_M = 100;
/** ... and the road lies within this angle of it (they leave about 90° apart). */
const ALONG = (40 * Math.PI) / 180;

export function startSignRide(hub: { x: number; y: number }, to: { x: number; y: number }): SignRide {
  return {
    x: hub.x,
    y: hub.y,
    out: Math.atan2(to.y - hub.y, to.x - hub.x),
    least: Infinity,
    hints: 0,
    found: false,
  };
}

/** Shows the way (arrow, green line, map pin)? */
export const guided = (r: SignRide): boolean => r.found || r.hints === 2;
/** Did the player find the road by the signs, with one hint at most? */
export const bySigns = (r: SignRide): boolean => r.hints < 2;

export function stepSignRide(r: SignRide, x: number, y: number): 'found' | 'hint' | 'line' | null {
  if (guided(r)) return null;
  const d = Math.hypot(x - r.x, y - r.y);
  const turn = Math.atan2(y - r.y, x - r.x) - r.out;
  if (d > FOUND_M && Math.cos(turn) > Math.cos(ALONG)) {
    r.found = true;
    return 'found';
  }
  // After the hint, a wrong road is only counted again once the keke has been back at the roundabout.
  if (d < FOUND_M || (r.hints === 0 && r.least === Infinity)) r.least = Math.min(r.least, d);
  if (d - r.least <= WRONG_M && d < LOST_M) return null;
  r.least = Infinity;
  r.hints++;
  return r.hints === 1 ? 'hint' : 'line';
}
