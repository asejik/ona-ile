/**
 * Electricity poles (REAL-2, M5d) along the roads from 8 m wide, with wires between them. OSM has none for Ilorin,
 * so their places are made up: every 36 m along a road's right-hand side, which on a dual road is its outer side.
 * They come from the roads alone, so kiosks, stalls and signs can keep clear of them whichever tile loads first.
 */
import { hashRandom } from './props';
import { alongRoad, type RoadNetwork } from './roads';
import type { Zone } from './zone';

export interface Pole {
  x: number;
  y: number;
  /** The way the road runs, and so the wires. */
  h: number;
  /** The next pole along the road, unless a junction or a bend comes between. */
  next: Pole | null;
}

/** The poles keep to roads this wide (m). */
const POLE_ROAD_W = 8;
const EVERY = 36;
/** Metres from the road's edge: people walk between the two. */
export const POLE_OFF = 2.3;
export const POLE_R = 0.16;
/** Keeps clear of a junction's corner by this much more than half the road there. */
const JUNCTION_CLEAR = 7;
/** Wires turn no more than this at a pole (cosine). */
const STRAIGHT = 0.8;

/** Every place on the map a pole may stand, by tile key "col,row". What is really built is decided by `standing`. */
export function planPoles(zone: Zone, roads: RoadNetwork, size: number): Map<string, Pole[]> {
  const out = new Map<string, Pole[]>();
  zone.roads.forEach((r, i) => {
    if (r.w < POLE_ROAD_W || r.rise || r.rb) return;
    let last: { pole: Pole; k: number; ux: number; uy: number } | null = null;
    for (const q of alongRoad(zone, roads, i, 6 + hashRandom(i, 0, 0x91) * 12, EVERY)) {
      const off = r.w / 2 + POLE_OFF;
      const [x, y] = [q.x + q.uy * off, q.y - q.ux * off];
      if (q.junction < JUNCTION_CLEAR || roads.nearest(x, y).dist < POLE_OFF - 0.5) continue;
      const pole: Pole = { x, y, h: Math.atan2(q.uy, q.ux), next: null };
      if (last && last.k === q.k - 1 && last.ux * q.ux + last.uy * q.uy > STRAIGHT) last.pole.next = pole;
      last = { pole, k: q.k, ux: q.ux, uy: q.uy };
      const key = `${Math.floor(x / size)},${Math.floor(y / size)}`;
      const list = out.get(key);
      if (list) list.push(pole);
      else out.set(key, [pole]);
    }
  });
  return out;
}
