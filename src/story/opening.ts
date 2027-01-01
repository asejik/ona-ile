/**
 * Where the opening scene plays (M5): the keke parked at the kerb near the start, Baba and Mama on the pavement
 * beside her, and the camera where Ayo stands, looking at them.
 */
import type { Pose } from '../world/start';
import type { Mood } from './looks';

export interface OpeningPlace {
  /** Where the keke is drawn. She really stands in the lane, and is back there when the scene ends. */
  keke: Pose;
  /** Baba, facing Ayo. */
  baba: Pose;
  /** Mama, on his other side from the keke. Null when he is alone. */
  mama: Pose | null;
}

/** How far the keke's middle is from the kerb, and Baba from it on the other side, in metres. */
const PARKED = 1.15;
const PAVEMENT = 0.95;
/** Mama stands this far from Baba, and turns this much towards him, in radians. */
export const APART = 0.76;
const TOWARDS = 0.16;
/** Baba is this far back along the road from the keke's middle, so she stands beside and behind him. */
const BACK = 1.5;
/** Ayo stands on the pavement and looks this far across the road, so the keke is in view behind Baba. */
const ASIDE = 0.35;
/** The way from Ayo to Baba is clear for this far: where the camera starts, further back on an upright screen. */
export const VIEW_M = { wide: 5.5, upright: 8 };
/** The street behind Baba counts as open up to this far past him. */
export const BEYOND_M = 14;
/** The furthest from the start the scene plays, along the road. */
const NEAR_M = 20;

/**
 * The clear place along the road near `start` with the most open pavement behind Baba, so that the street shows and
 * not a wall; the nearest of those as good. Null if none is clear. `half` is the road's half width there;
 * `clear(x, y, r)` says whether nothing and nobody is within `r` metres of (x, y), and `unbuilt` the same of buildings.
 * `together`: Mama is there too, and needs the same room.
 */
export function openingPlace(
  start: Pose,
  half: number,
  clear: (x: number, y: number, r: number) => boolean,
  unbuilt: (x: number, y: number, r: number) => boolean,
  view: number = VIEW_M.upright,
  together = false,
): OpeningPlace | null {
  const [fx, fy] = [Math.cos(start.h), Math.sin(start.h)];
  /** `ahead` metres along the road and `right` metres to its right. */
  const at = (ahead: number, right: number) => ({
    x: start.x + fx * ahead + fy * right,
    y: start.y + fy * ahead - fx * right,
  });
  let best: OpeningPlace | null = null;
  let most = -1;
  for (let i = 0; i <= NEAR_M; i++) {
    const ahead = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2;
    const keke = at(ahead + BACK, half - PARKED);
    const baba = { ...at(ahead, half + PAVEMENT), h: start.h + Math.PI + ASIDE };
    const [cx, cy] = [Math.cos(baba.h), Math.sin(baba.h)];
    // To the right as Ayo sees them, away from the road.
    const mama = together ? { x: baba.x - cy * APART, y: baba.y + cx * APART, h: baba.h - TOWARDS } : null;
    let free = clear(keke.x, keke.y, 1.4);
    for (const who of mama ? [baba, mama] : [baba]) {
      free &&= clear(who.x, who.y, 0.7);
      for (let m = 1; free && m <= view; m += 0.5) free = clear(who.x + cx * m, who.y + cy * m, 0.45);
    }
    if (!free) continue;
    let open = 1;
    for (; open < BEYOND_M; open++) {
      const past = at(ahead + open, half + 3);
      if (!unbuilt(past.x, past.y, 1.5)) break;
    }
    if (open <= most) continue;
    most = open;
    best = { keke: { ...keke, h: start.h }, baba, mama };
  }
  return best;
}

/** Who the camera is on: one of them, or both. */
export type Shot = 'baba' | 'mama' | 'both';

/** How far the one who listens turns to the one who speaks, in radians, and the mood they listen in. */
export const LISTENER_TURN = 0.3;
export const listening = (said: Mood): Mood => (said === 'sad' ? 'sad' : 'calm');

/** What the camera looks at. With both of them there, the one who is not speaking stays at the edge of the picture. */
export function aimAt({ baba, mama }: Pick<OpeningPlace, 'baba' | 'mama'>, shot: Shot): Pose {
  if (!mama) return baba;
  const t = { baba: 0.12, both: 0.4, mama: 0.88 }[shot];
  return { x: baba.x + (mama.x - baba.x) * t, y: baba.y + (mama.y - baba.y) * t, h: baba.h };
}

/** The part of the screen a dialogue card leaves free: above it or to its left, whichever shows them larger. */
export interface Frame {
  /** The middle of it, in pixels. */
  x: number;
  y: number;
  /** Pixels to a metre at which who is in the scene fits in it. */
  scale: number;
}

/** What has to fit: from Baba's waist to above his cap, and his waving arm, and Mama beside him. */
const TALL = 1.2;
const WIDE = { one: 1.4, both: 1.9 };

export function frameBeside(
  card: { left: number; top: number } | null,
  width: number,
  height: number,
  both = false,
): Frame {
  const wide = both ? WIDE.both : WIDE.one;
  const fit = (w: number, h: number): Frame => ({ x: w / 2, y: h / 2, scale: Math.min(w / wide, h / TALL) });
  if (!card) return fit(width, height);
  const above = fit(width, card.top);
  const left = fit(card.left, height);
  return above.scale >= left.scale ? above : left;
}
