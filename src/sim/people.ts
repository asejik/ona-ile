/**
 * People on foot (REAL-2, M5c). Pure logic: no Three.js. They walk the verges of real roads, always hugging the
 * same side, so they turn corners without stepping into the road, and now and then one crosses: they wait for a
 * gap, and traffic stops for them. They keep out of the keke's way and are never hit.
 */
import type { Edge, RoadNetwork } from '../world/roads';
import type { Vec2 } from '../world/zone';
import type { Npc, TrafficRing } from './traffic';

export interface Person {
  /** From 0 to 1, chosen at the start: the renderer decides the clothes from it. */
  readonly look: number;
  /** Walking speed, m/s. */
  readonly pace: number;
  /** Walks this much further out than the next person, in metres, so they don't share one line. */
  readonly drift: number;
  /** Walking from node a to node b, on the right (1) or left (-1) of the road, `off` metres from its middle. */
  a: number;
  b: number;
  side: 1 | -1;
  off: number;
  x: number;
  y: number;
  h: number;
  /** Speed now, and metres walked, for the stride. */
  v: number;
  walked: number;
  /** The points still to walk to, and the one last left. */
  path: Vec2[];
  from: Vec2;
  /** Seconds since they came in; they are drawn growing in over the first one, far off in the haze. */
  age: number;
  /** Crossing the road: where to, and seconds spent waiting for a gap (-1 once on the way). */
  cross: { to: Vec2; edge: Step; wait: number } | null;
  /** Somebody who stays by one place (standing.ts): where, and which way they face there. */
  post?: { x: number; y: number; h: number };
  /** Carries a tray of goods on the head. */
  load?: boolean;
}

/** A road to walk along: from node a to node b on one side, `off` metres from the middle. */
interface Step {
  a: number;
  b: number;
  side: 1 | -1;
  off: number;
}

export interface PeopleWorld {
  roads: RoadNetwork;
  nodes: Vec2[];
  /** Is there a wall, kiosk, pole or river here? */
  blocked(x: number, y: number): boolean;
}

/** The keke, as the people see it; `level` 1 is up on a flyover's deck, out of their way. */
export interface Walkable {
  x: number;
  y: number;
  h: number;
  v: number;
  level?: number;
}

/** Out in the road, on the way over (not still waiting at its edge). */
export const isCrossing = (p: Person): boolean => p.cross !== null && p.cross.wait < 0;

/** People are kept this far from the keke's middle: its body plus theirs. */
export const PERSON_CLEAR = 1.45;
/** Metres out from the road's edge to walk: the first that is clear, or just inside the edge. */
const VERGE = [1.3, 0.8, -0.4];
/** Behind the keke and further than this, a person can come back ahead. */
const BEHIND = 60;
/** How often someone thinks of crossing, per second, and how long they wait for a gap. */
const CROSS_RATE = 1 / 45;
/** Metres from the road's edge (negative is inside it) at which the walked line counts as in the road. */
const IN_ROAD = -0.6;
/** Sine of the turn below which a road counts as carrying straight on. */
const NEARLY_ON = 0.35;
/** Metres of open verge a road that starts or ends inside another must have to be worth walking along. */
const CLEAR_MIN = 6;
const CROSS_WAIT = 10;
const CROSS_PACE = 1.25;
/** Halves of a dual road are less than this apart, so a person crosses both. */
const MEDIAN_MAX = 7;
const CROSS_MAX = 36;

const angDiff = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Along a one-way road only the outer side is walked: the other is a dual road's median. */
const sideOk = (e: Edge, side: 1 | -1) => e.ok === e.okBack || (side === 1) === e.ok;

function edgeTo(w: PeopleWorld, a: number, b: number): Edge | undefined {
  return w.roads.adjacency[a]!.find((e) => e.to === b);
}

/** Unit direction from node a to node b. */
function dir(w: PeopleWorld, a: number, b: number): Vec2 {
  const [ax, ay] = w.nodes[a]!;
  const [bx, by] = w.nodes[b]!;
  const l = Math.hypot(bx - ax, by - ay) || 1;
  return [(bx - ax) / l, (by - ay) / l];
}

/**
 * How far from the road's middle one can walk along this side of it, or 0 when it is built up to the road or lies in
 * another one (a dual road's other half, or a link too short to have a verge of its own).
 */
function clearOff(w: PeopleWorld, a: number, e: Edge, side: 1 | -1, drift: number): number {
  const [ax, ay] = w.nodes[a]!;
  const [ux, uy] = dir(w, a, e.to);
  for (const verge of VERGE) {
    const off = e.w / 2 + verge + (verge > 1 ? drift : 0);
    // The ends may lie in the junctions' roads: the corner is turned there.
    const margin = Math.min(e.len / 2, off);
    let ok = true;
    let clear = 0;
    let steps = 0;
    for (let d = 0; ok && d <= e.len; d += 1) {
      const x = ax + ux * d + uy * off * side;
      const y = ay + uy * d - ux * off * side;
      const open = w.roads.nearest(x, y, 0).dist > IN_ROAD;
      steps++;
      if (open) clear++;
      ok = !w.blocked(x, y) && (open || d < margin || d > e.len - margin + 0.01);
    }
    if (ok && (clear === steps || clear >= CLEAR_MIN)) return off;
  }
  return 0;
}

/** The road to walk on from node b, coming from a: the first one on this side, or back the way they came. */
function nextStep(w: PeopleWorld, p: Person): Step {
  const { a, b, side } = p;
  const [ux, uy] = dir(w, a, b);
  const h = Math.atan2(uy, ux);
  let best: Edge | null = null;
  let bestTurn = Infinity;
  for (const e of w.roads.adjacency[b]!) {
    if (e.to === a || e.lift) continue;
    const [vx, vy] = dir(w, b, e.to);
    const turn = angDiff(h, Math.atan2(vy, vx)) * side;
    if (turn < bestTurn) {
      bestTurn = turn;
      best = e;
    }
  }
  if (best && sideOk(best, side)) {
    const off = clearOff(w, b, best, side, p.drift);
    if (off) return { a: b, b: best.to, side, off };
  }
  // A dead end, or nowhere to walk: turn round on the same verge.
  return { a: b, b: a, side: side === 1 ? -1 : 1, off: p.off };
}

/** Sets the person off along `s`, turning the corner at its first node. */
function take(w: PeopleWorld, p: Person, s: Step): void {
  const node = w.nodes[s.a]!;
  const [ux, uy] = dir(w, p.a, p.b);
  const [vx, vy] = dir(w, s.a, s.b);
  const from: Vec2 = [node[0] + uy * p.off * p.side, node[1] - ux * p.off * p.side];
  const to: Vec2 = [node[0] + vy * s.off * s.side, node[1] - vx * s.off * s.side];
  const cross = ux * vy - uy * vx;
  const back = s.b === p.a;
  if (back) {
    // They turn round where the verge ends, not out in the mouth of the road that ends it.
    const len = Math.hypot(w.nodes[p.a]![0] - node[0], w.nodes[p.a]![1] - node[1]);
    let d = 0;
    const shut = (x: number, y: number) => w.blocked(x, y) || w.roads.nearest(x, y, 0).dist <= IN_ROAD;
    while (d < len / 2 && shut(from[0] - ux * d, from[1] - uy * d)) d += 0.5;
    p.path.push([from[0] - ux * d, from[1] - uy * d]);
  } else if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.6) p.path.push(from);
  else {
    // Where the two verges meet; for a road that carries nearly straight on, one after the other.
    const t =
      Math.abs(cross) < NEARLY_ON ? Infinity : ((to[0] - from[0]) * vy - (to[1] - from[1]) * vx) / cross;
    if (Math.abs(t) < 3 * Math.max(p.off, s.off)) p.path.push([from[0] + ux * t, from[1] + uy * t]);
    else p.path.push(from, to);
  }
  Object.assign(p, s);
}

/** Puts a person on the verge of a road at node `a`, or returns false when there is no room there. */
function placeAt(w: PeopleWorld, p: Person, a: number, rand: () => number): boolean {
  const ways = w.roads.adjacency[a]!.filter((e) => !e.lift && e.len > 4);
  const e = ways[Math.floor(rand() * ways.length)];
  if (!e) return false;
  const side: 1 | -1 = e.ok === e.okBack ? (rand() < 0.5 ? 1 : -1) : e.ok ? 1 : -1;
  const off = clearOff(w, a, e, side, p.drift);
  if (!off) return false;
  const [ax, ay] = w.nodes[a]!;
  const [ux, uy] = dir(w, a, e.to);
  const d = e.len * (0.2 + 0.6 * rand());
  const x = ax + ux * d + uy * off * side;
  const y = ay + uy * d - ux * off * side;
  if (w.blocked(x, y)) return false;
  Object.assign(p, { a, b: e.to, side, off, x, y, h: Math.atan2(uy, ux), v: 0, from: [x, y], age: 0 });
  p.path = [];
  p.cross = null;
  take(w, p, nextStep(w, p));
  return true;
}

/** `count` people around (x, y), out to the ring's far edge. */
export function createPeople(
  w: PeopleWorld,
  ring: TrafficRing,
  at: { x: number; y: number },
  count: number,
  rand: () => number,
): Person[] {
  const out: Person[] = [];
  for (let i = 0; i < count; i++) {
    const p: Person = {
      look: rand(),
      pace: 1.05 + rand() * 0.55,
      drift: rand() * 0.35,
      a: 0,
      b: 0,
      side: 1,
      off: 0,
      x: 0,
      y: 0,
      h: 0,
      v: 0,
      walked: rand() * 2,
      path: [],
      from: [0, 0],
      age: 0,
      cross: null,
    };
    for (let tries = 0; tries < 12; tries++) {
      const a = ring.pick(at.x, at.y, rand, 12);
      if (a >= 0 && placeAt(w, p, a, rand)) {
        p.age = 1;
        out.push(p);
        break;
      }
    }
  }
  return out;
}

/** People far away, or well behind a keke on the move, come back on a road ahead of it. */
export function keepPeopleNear(
  people: Person[],
  w: PeopleWorld,
  ring: TrafficRing,
  keke: Walkable,
  rand: () => number,
): void {
  const h = keke.v > 3 ? keke.h : undefined;
  for (const p of people) {
    const dx = p.x - keke.x;
    const dy = p.y - keke.y;
    const behind = h !== undefined && dx * Math.cos(h) + dy * Math.sin(h) < -BEHIND;
    if (!behind && Math.hypot(dx, dy) <= ring.far) continue;
    const a = ring.pick(keke.x, keke.y, rand, ring.near, h);
    if (a >= 0) placeAt(w, p, a, rand);
  }
}

/** The way straight over the road from where a person stands, or null when there isn't one. */
function findCrossing(w: PeopleWorld, p: Person, rand: () => number): Person['cross'] {
  const [ux, uy] = dir(w, p.a, p.b);
  // Towards the road: the opposite of the side they are on.
  const nx = -uy * p.side;
  const ny = ux * p.side;
  let onRoad = false;
  let exit = 0;
  for (let d = 0.5; d <= CROSS_MAX; d += 0.5) {
    const x = p.x + nx * d;
    const y = p.y + ny * d;
    const { dist } = w.roads.nearest(x, y, 0);
    if (dist < 0) {
      onRoad = true;
      exit = 0;
    } else if (onRoad && !exit && dist >= 1) exit = d;
    if (exit && d >= exit + MEDIAN_MAX) break;
    // Nothing in the way, up to where they step off.
    if (!exit && w.blocked(x, y)) return null;
  }
  if (!exit) return null;
  const to: Vec2 = [p.x + nx * exit, p.y + ny * exit];
  if (w.blocked(to[0], to[1])) return null;
  const { seg } = w.roads.nearest(to[0], to[1], 0);
  // No road close by to walk along on the far side.
  if (seg < 0) return null;
  const s = w.roads.segments[seg]!;
  const [a, b] = rand() < 0.5 ? [s.a, s.b] : [s.b, s.a];
  const [vx, vy] = dir(w, a, b);
  const [ax, ay] = w.nodes[a]!;
  const side: 1 | -1 = (to[0] - ax) * vy - (to[1] - ay) * vx > 0 ? 1 : -1;
  const e = edgeTo(w, a, b)!;
  // The far side of a dual road is its outer side; anything else isn't a road to walk along.
  if (!sideOk(e, side)) return null;
  const off = clearOff(w, a, e, side, p.drift);
  if (!off) return null;
  return { to, edge: { a, b, side, off }, wait: 0 };
}

/** Is there time to cross in front of everything coming? */
function gap(p: Person, to: Vec2, keke: Walkable, npcs: Npc[]): boolean {
  const mx = (p.x + to[0]) / 2;
  const my = (p.y + to[1]) / 2;
  const half = Math.hypot(to[0] - p.x, to[1] - p.y) / 2;
  const clear = (x: number, y: number, h: number, v: number) => {
    const fx = Math.cos(h);
    const fy = Math.sin(h);
    const ahead = (mx - x) * fx + (my - y) * fy;
    const aside = Math.abs((mx - x) * -fy + (my - y) * fx);
    return aside > half + 2 || ahead < -4 || ahead > 6 + Math.abs(v) * 2.5;
  };
  if ((keke.level ?? 0) === 0 && !clear(keke.x, keke.y, keke.h, keke.v)) return false;
  return npcs.every((n) => n.level !== 0 || clear(n.x, n.y, n.h, n.v));
}

/** Is a vehicle's body right in front of someone on the way over? */
function beside(p: Person, to: Vec2, npcs: Npc[]): boolean {
  const l = Math.hypot(to[0] - p.x, to[1] - p.y) || 1;
  const x = p.x + ((to[0] - p.x) / l) * 0.8;
  const y = p.y + ((to[1] - p.y) / l) * 0.8;
  return npcs.some((n) => {
    if (n.level !== 0) return false;
    const fx = Math.cos(n.h);
    const fy = Math.sin(n.h);
    const along = (x - n.x) * fx + (y - n.y) * fy;
    return Math.abs(along) < n.reach + n.r && Math.abs(-(x - n.x) * fy + (y - n.y) * fx) < n.r + 0.2;
  });
}

export function stepPeople(
  people: Person[],
  w: PeopleWorld,
  keke: Walkable,
  npcs: Npc[],
  dt: number,
  rand: () => number,
): void {
  for (const p of people) {
    p.age += dt;
    let goal: Vec2;
    let pace = p.pace;
    const c = p.cross;
    if (p.post) {
      goal = [p.post.x, p.post.y];
      if (Math.hypot(goal[0] - p.x, goal[1] - p.y) < 0.15) pace = 0;
    } else if (c && c.wait >= 0) {
      // At the kerb, facing the road, until there is a gap.
      c.wait += dt;
      if (gap(p, c.to, keke, npcs)) c.wait = -1;
      else if (c.wait > CROSS_WAIT) p.cross = null;
      pace = 0;
      goal = c.to;
    } else if (c) {
      goal = c.to;
      // Someone who meets the side of a vehicle lets it by.
      pace = beside(p, c.to, npcs) ? 0 : pace * CROSS_PACE;
      if (Math.hypot(goal[0] - p.x, goal[1] - p.y) < 0.3) {
        Object.assign(p, c.edge);
        p.cross = null;
        p.from = [p.x, p.y];
        p.path = [];
        take(w, p, nextStep(w, p));
        goal = p.path[0]!;
      }
    } else {
      while (p.path.length && Math.hypot(p.path[0]![0] - p.x, p.path[0]![1] - p.y) < 0.4) {
        p.from = p.path.shift()!;
        if (!p.path.length) take(w, p, nextStep(w, p));
      }
      // A few steps on along the verge, so someone who stepped aside comes back to it.
      const [gx, gy] = p.path[0]!;
      const lx = gx - p.from[0];
      const ly = gy - p.from[1];
      const l = Math.hypot(lx, ly) || 1;
      const t = Math.min(l, Math.max(0, ((p.x - p.from[0]) * lx + (p.y - p.from[1]) * ly) / l) + 2.5);
      goal = [p.from[0] + (lx / l) * t, p.from[1] + (ly / l) * t];
      if (rand() < CROSS_RATE * dt && t > 8 && l - t > 6) p.cross = findCrossing(w, p, rand);
    }

    const h = Math.atan2(goal[1] - p.y, goal[0] - p.x);
    const look = p.post && pace === 0 ? p.post.h : h;
    p.h += angDiff(p.h, look) * (1 - Math.exp(-7 * dt));
    p.v += (pace - p.v) * (1 - Math.exp(-6 * dt));
    const step = Math.min(p.v * dt, Math.hypot(goal[0] - p.x, goal[1] - p.y));
    p.x += Math.cos(h) * step;
    p.y += Math.sin(h) * step;
    p.walked += step;
    if ((keke.level ?? 0) === 0) stepAside(p, w, keke, dt);
  }
}

/** Out of the keke's way: to the side as it comes, and never closer than PERSON_CLEAR. */
function stepAside(p: Person, w: PeopleWorld, keke: Walkable, dt: number): void {
  const dx = p.x - keke.x;
  const dy = p.y - keke.y;
  const speed = Math.abs(keke.v);
  if (Math.abs(dx) + Math.abs(dy) > 8 + speed * 1.6) return;
  const way = keke.v < 0 ? -1 : 1;
  const fx = Math.cos(keke.h) * way;
  const fy = Math.sin(keke.h) * way;
  const ahead = dx * fx + dy * fy;
  const aside = -dx * fy + dy * fx;
  const wide = PERSON_CLEAR + 0.35;
  if (speed > 1 && ahead > -1 && ahead < 2.5 + speed * 1.1 && Math.abs(aside) < wide) {
    let to = aside >= 0 ? 1 : -1;
    // Not into a wall: the other way if that one is open.
    const spot = (k: number) => w.blocked(p.x - fy * k * wide, p.y + fx * k * wide);
    if (spot(to) && !spot(-to)) to = -to;
    const run = (2.5 + speed * 0.3) * dt;
    p.x -= fy * to * run;
    p.y += fx * to * run;
    p.walked += run;
  }
  const ex = p.x - keke.x;
  const ey = p.y - keke.y;
  const d = Math.hypot(ex, ey);
  if (d >= PERSON_CLEAR) return;
  const k = d > 1e-3 ? PERSON_CLEAR / d : 0;
  p.x = keke.x + (k ? ex * k : -fy * PERSON_CLEAR);
  p.y = keke.y + (k ? ey * k : fx * PERSON_CLEAR);
}
