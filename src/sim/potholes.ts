/**
 * Potholes (REAL-5) as pure logic. Driving into one cuts the speed and jolts the passenger; a deep one
 * also adds a little wear to the damage meter. They are visible from far off, so they can be steered round.
 */
import type { ZonePothole } from '../world/zone';

/** A wheel this close to a pothole's edge drops into it (half the keke's track). */
const WHEEL = 0.55;
/** Slower than this (m/s) the keke just rolls through. */
export const POTHOLE_MIN_SPEED = 2.5;
/** Damage (percent) a deep pothole adds at speed. */
export const DEEP_WEAR = 0.3;
const CELL = 20;

export interface PotholeHit {
  /** Speed multiplier. */
  slow: number;
  /** Jolt passed to the passenger's comfort, in the same units as a collision's impact speed. */
  jolt: number;
  /** Damage to add (percent). */
  wear: number;
  deep: boolean;
  /** It was a speed bump, not a hole (bumps.ts). */
  bump?: true;
}

/** What hitting a pothole does at `speed` m/s. */
export function potholeHit(deep: boolean, speed: number): PotholeHit {
  if (speed < POTHOLE_MIN_SPEED) return { slow: 1, jolt: 0, wear: 0, deep };
  return {
    slow: deep ? 0.55 : 0.75,
    jolt: speed * (deep ? 0.35 : 0.22),
    wear: deep && speed > 4 ? DEEP_WEAR : 0,
    deep,
  };
}

export class Potholes {
  private readonly groups = new Map<string, ZonePothole[]>();
  private readonly grid = new Map<string, ZonePothole[]>();
  private all: ZonePothole[] | null = null;
  /** The pothole the keke is in now, so each one counts once until the keke leaves it. */
  private inside: ZonePothole | null = null;

  /**
   * Leaves out potholes within `clear` metres of any of `keep` (pickup stops, the workshop). Map C2a: tiles'
   * potholes come and go with `add` and `remove`; `list` starts as a group of its own.
   */
  constructor(
    list: ZonePothole[] = [],
    private readonly keep: { x: number; y: number }[] = [],
    private readonly clear = 8,
  ) {
    if (list.length) this.add('', list);
  }

  /** Every pothole loaded now. */
  get list(): ZonePothole[] {
    this.all ??= [...this.groups.values()].flat();
    return this.all;
  }

  add(key: string, list: ZonePothole[]): void {
    this.remove(key);
    const kept = list.filter(([x, y]) => !this.keep.some((k) => Math.hypot(k.x - x, k.y - y) < this.clear));
    this.groups.set(key, kept);
    for (const p of kept) {
      const cell = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
      const list = this.grid.get(cell);
      if (list) list.push(p);
      else this.grid.set(cell, [p]);
    }
    this.all = null;
  }

  remove(key: string): void {
    const old = this.groups.get(key);
    if (!old) return;
    this.groups.delete(key);
    for (const p of old) {
      const cell = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
      const list = this.grid.get(cell)!.filter((q) => q !== p);
      if (list.length) this.grid.set(cell, list);
      else this.grid.delete(cell);
    }
    this.all = null;
  }

  /** The pothole under the keke at (x, y), or null. */
  at(x: number, y: number): ZonePothole | null {
    const gx = Math.floor(x / CELL);
    const gy = Math.floor(y / CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const p of this.grid.get(`${gx + dx},${gy + dy}`) ?? []) {
          if (Math.hypot(p[0] - x, p[1] - y) < p[2] + WHEEL) return p;
        }
      }
    }
    return null;
  }

  /** The hit when the keke has just driven into a pothole this step, or null. */
  step(x: number, y: number, speed: number): PotholeHit | null {
    const p = this.at(x, y);
    const entered = p !== null && p !== this.inside;
    this.inside = p;
    if (!entered) return null;
    const hit = potholeHit(p[3] === 1, speed);
    return hit.jolt > 0 ? hit : null;
  }
}
